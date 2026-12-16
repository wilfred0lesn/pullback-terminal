// Forskning efter den forhåndsregistrerede protokol (research/protocol.json).
//   npx tsx scripts/research.ts train     træningsdata (de 10 kendte par) — hold-out røres ikke
//   npx tsx scripts/research.ts holdout   åbner hold-out (de 10 nye par) og logger åbningen
// Scriptet afbryder, hvis protokollen er ændret efter forseglingen.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, HOLDOUT_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar, type Trade } from "../src/lib/quant/engine";
import { simulateChallenge } from "../src/lib/quant/montecarlo";
import { deflatedSharpe, holm, moments, tradeStats, zFromP, type TradeStats } from "../src/lib/research/inference";
import { simulatePortfolio, type PortfolioConfig, type PortfolioResult } from "../src/lib/research/portfolio";
import { buildSnapshot } from "../src/lib/snapshot";

const ROOT = join(import.meta.dirname, "..");
const MODE = process.argv[2] === "holdout" ? "holdout" : "train";

// ── Protokol og integritet ─────────────────────────────────────────────────
const protoRaw = readFileSync(join(ROOT, "research", "protocol.json"));
const protoHash = createHash("sha256").update(protoRaw).digest("hex");
const sealed = readFileSync(join(ROOT, "research", "protocol.sha256"), "utf8").trim().split(/\s+/)[0];
if (protoHash !== sealed) throw new Error("research/protocol.json er ændret efter forseglingen — afbryder.");
type Cand = { name: string; zIn: number; stopAtr: number; exitLen: number; regimeThr: number; meanLen: number; atrLen: number; maxBars: number };
const PROTO = JSON.parse(protoRaw.toString()) as {
  candidates: { C0: Cand; C1: Cand };
  costs: { spreadCommissionPipsPerSide: Record<string, number>; swapPipsPerNight: number; stopSlippagePips: number };
};
const C0 = PROTO.candidates.C0;
const C1 = PROTO.candidates.C1;

// ── Data ───────────────────────────────────────────────────────────────────
function loadBars(file: string): Record<string, Bar[]> {
  const p = join(ROOT, ".data", file);
  if (!existsSync(p)) throw new Error(`mangler .data/${file}`);
  const raw = JSON.parse(readFileSync(p, "utf8")) as Record<string, { d: string; o: number; h: number; l: number; c: number }[]>;
  const out: Record<string, Bar[]> = {};
  for (const [s, rows] of Object.entries(raw)) out[s] = rows.map((r) => ({ d: r.d, o: r.o, h: r.h, l: r.l, c: r.c }));
  return out;
}
const TRAIN = loadBars("bars.json");

interface Opt {
  cost: "pair" | number;
  swap: number;
  slip: number;
}
const FULL: Opt = { cost: "pair", swap: PROTO.costs.swapPipsPerNight, slip: PROTO.costs.stopSlippagePips };

function paramsFor(c: Partial<Cand>, sym: string, o: Opt): EngineParams {
  return {
    ...DEFAULT_PARAMS,
    ...(c.zIn !== undefined ? { zIn: c.zIn } : {}),
    ...(c.stopAtr !== undefined ? { stopAtr: c.stopAtr } : {}),
    ...(c.exitLen !== undefined ? { exitLen: c.exitLen } : {}),
    ...(c.regimeThr !== undefined ? { regimeThr: c.regimeThr } : {}),
    ...(c.meanLen !== undefined ? { meanLen: c.meanLen } : {}),
    ...(c.atrLen !== undefined ? { atrLen: c.atrLen } : {}),
    ...(c.maxBars !== undefined ? { maxBars: c.maxBars } : {}),
    costPips: o.cost === "pair" ? PROTO.costs.spreadCommissionPipsPerSide[sym] : o.cost,
    swapPipsPerNight: o.swap,
    stopSlipPips: o.slip,
    btStart: "2000-01-01",
  };
}

function run(bars: Record<string, Bar[]>, specs: SymbolSpec[], c: Partial<Cand>, o: Opt): Trade[] {
  const out: Trade[] = [];
  for (const s of specs) {
    const b = bars[s.sym];
    if (!b?.length) continue;
    for (const t of runEngine(s.sym, b, s.pip, paramsFor(c, s.sym, o)).trades) if (t.counted) out.push(t);
  }
  return out.sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : 0));
}

// USD pr. enhed quote-valuta pr. dag (fremførte closes fra træningsparrene)
function makeUsd(all: Record<string, Bar[]>, specs: SymbolSpec[]) {
  const series = (sym: string) => {
    const b = all[sym] ?? [];
    const ds = b.map((x) => x.d);
    const cs = b.map((x) => x.c);
    return (d: string): number | undefined => {
      let lo = 0;
      let hi = ds.length - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (ds[mid] <= d) {
          ans = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return ans >= 0 ? cs[ans] : cs.length ? cs[0] : undefined;
    };
  };
  const ref = Object.fromEntries(["USDJPY", "USDCHF", "USDCAD", "GBPUSD", "EURUSD", "AUDUSD", "NZDUSD"].map((s) => [s, series(s)]));
  const nzdStart = all.NZDUSD?.[0]?.d ?? "9999";
  const quote = Object.fromEntries(specs.map((s) => [s.sym, s.quote]));
  return (sym: string, d: string): number => {
    switch (quote[sym]) {
      case "USD":
        return 1;
      case "JPY":
        return 1 / ref.USDJPY(d)!;
      case "CHF":
        return 1 / ref.USDCHF(d)!;
      case "CAD":
        return 1 / ref.USDCAD(d)!;
      case "GBP":
        return ref.GBPUSD(d)!;
      case "EUR":
        return ref.EURUSD(d)!;
      case "AUD":
        return ref.AUDUSD(d)!;
      case "NZD":
        return d >= nzdStart ? ref.NZDUSD(d)! : ref.AUDUSD(d)! * 0.93;
      default:
        return NaN;
    }
  };
}

const pairsOf = (specs: SymbolSpec[]) => Object.fromEntries(specs.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
const BASE_CFG: PortfolioConfig = {
  acctSize: 100000,
  kCush: 0.5,
  capPct: 0.02,
  safetyPct: 0.0015,
  maxOpen: 2,
  currencyRule: false,
  lotUnits: 100000,
  lotStep: 0.01,
  maxLossPct: 10,
  dayLossPct: 5,
  phases: [10, 5],
};

function portfolioSummary(r: PortfolioResult) {
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
  const fails = r.challenges.filter((c) => c.result !== "pass");
  return {
    challenges: r.challenges.length,
    phase1: r.challenges.filter((c) => c.phase === 1).length,
    funded: r.funded,
    breaches: r.breaches,
    breachDaily: r.challenges.filter((c) => c.result === "fail-daily").length,
    breachMax: r.challenges.filter((c) => c.result === "fail-maxloss").length,
    dead: r.dead,
    worstDayPct: r.worstDayPct,
    worstDrawdownPct: r.worstDrawdownPct,
    medianYearsToFunded: med(r.daysToFunded) / 365.25,
    taken: r.taken,
    skipped: r.skipped,
    failList: fails.map((c) => `${c.end}:${c.result}`),
  };
}

const f = (x: number, d = 3) => (Number.isFinite(x) ? (x >= 0 ? "+" : "") + x.toFixed(d) : "–");
const brief = (s: TradeStats) => ({ n: s.n, m: s.m, t: s.t, p: s.p, pf: s.pf, win: s.win, sumR: s.sumR, maxDD: s.maxDD, yearsPositive: s.yearsPositive, tpy: s.tpy, maxPairShare: s.maxPairShare, maxYearShare: s.maxYearShare, byYear: s.byYear, byPair: s.byPair });

// ── Træning ────────────────────────────────────────────────────────────────
function trainAnalysis() {
  const realismLadder: { name: string; o: Opt }[] = [
    { name: "Gammel antagelse: 0,6 pips, ingen swap/slippage", o: { cost: 0.6, swap: 0, slip: 0 } },
    { name: "Omkostning pr. par", o: { cost: "pair", swap: 0, slip: 0 } },
    { name: "+ stop-slippage 0,5 pip", o: { cost: "pair", swap: 0, slip: PROTO.costs.stopSlippagePips } },
    { name: "+ swap 0,5 pip/nat (protokol)", o: FULL },
    { name: "Stress: swap 1,0 pip/nat", o: { ...FULL, swap: 1.0 } },
  ];
  const realism = realismLadder.map((r) => ({
    name: r.name,
    C0: brief(tradeStats(run(TRAIN, SYMBOLS, C0, r.o))),
    C1: brief(tradeStats(run(TRAIN, SYMBOLS, C1, r.o))),
  }));

  const t0 = run(TRAIN, SYMBOLS, C0, FULL);
  const t1 = run(TRAIN, SYMBOLS, C1, FULL);

  // Gap-statistik: hvor meget værre end stoppet blev stop-outs fyldt (i R)
  const gaps = [...t0, ...t1]
    .filter((t) => t.reason === "stop")
    .map((t) => ((t.stop - t.exitPx) * t.side) / t.dist)
    .sort((a, b) => a - b);
  const pct = (q: number) => gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))];
  const gap = { n: gaps.length, mean: gaps.reduce((a, x) => a + x, 0) / gaps.length, p95: pct(0.95), p99: pct(0.99), max: gaps[gaps.length - 1] };

  // Deflated Sharpe for C1 med de 108 varianter (fulde omkostninger)
  const trialSR: number[] = [];
  for (const zIn of [0.75, 1.0, 1.25, 1.5])
    for (const stopAtr of [2.0, 2.5, 3.0])
      for (const exitLen of [3, 5, 7])
        for (const regimeThr of [0.2, 0.3, 0.4]) {
          const r = run(TRAIN, SYMBOLS, { zIn, stopAtr, exitLen, regimeThr }, FULL).map((t) => t.r);
          const mo = moments(r);
          trialSR.push(mo.mean / mo.sd);
        }
  const dsr = deflatedSharpe(
    t1.map((t) => t.r),
    trialSR,
  );

  // Walk-forward på træningsparrene: vælg C0/C1 ud fra årene før, handl næste år
  const wf: Trade[] = [];
  const wfPicks: { y: number; pick: string }[] = [];
  for (let y = 2015; y <= 2026; y++) {
    const cut = `${y}-01-01`;
    const m0 = moments(t0.filter((t) => t.exitDate < cut).map((t) => t.r)).mean;
    const m1 = moments(t1.filter((t) => t.exitDate < cut).map((t) => t.r)).mean;
    const pick = m1 > m0 ? "C1" : "C0";
    wfPicks.push({ y, pick });
    wf.push(...(pick === "C1" ? t1 : t0).filter((t) => t.exitDate >= cut && t.exitDate < `${y + 1}-01-01`));
  }

  // Porteføljesimulering 2013–2026 på de 10 par (100k, rullende challenges)
  const usd = makeUsd(TRAIN, SYMBOLS);
  const pairs = pairsOf(SYMBOLS);
  const sims: Record<string, unknown> = {};
  const variants: [string, Partial<PortfolioConfig>][] = [
    ["Din regel: 2 %, maks 2", {}],
    ["+ valutaregel", { currencyRule: true }],
    ["+ valutaregel, gap-stress = værste historiske gap", { currencyRule: true, gapStressR: gap.max }],
    ["+ valutaregel, ekstrem gap-stress (+1R pr. stop)", { currencyRule: true, gapStressR: 1.0 }],
    ["1,5 %, maks 2, valutaregel", { capPct: 0.015, currencyRule: true }],
    ["1,5 %, maks 2, valutaregel, ekstrem gap-stress", { capPct: 0.015, currencyRule: true, gapStressR: 1.0 }],
    ["1 %, maks 3, valutaregel", { capPct: 0.01, maxOpen: 3, currencyRule: true }],
  ];
  for (const [cname, trades] of [
    ["C0", t0],
    ["C1", t1],
  ] as const) {
    for (const [vname, v] of variants) {
      sims[`${cname} · ${vname}`] = portfolioSummary(simulatePortfolio(trades, TRAIN, pairs, usd, { ...BASE_CFG, ...v }));
    }
  }

  return {
    realism,
    C0: brief(tradeStats(t0)),
    C1: brief(tradeStats(t1)),
    gap,
    dsr,
    walkForward: { stats: brief(tradeStats(wf)), picks: wfPicks },
    portfolio: sims,
  };
}

// ── Hold-out (åbnes én gang) ───────────────────────────────────────────────
function holdoutAnalysis(train: ReturnType<typeof trainAnalysis>) {
  const HOLD = loadBars("bars-holdout.json");
  const logP = join(ROOT, "research", "holdout-opened.json");
  const barsHash = createHash("sha256").update(readFileSync(join(ROOT, ".data", "bars-holdout.json"))).digest("hex");
  if (existsSync(logP)) {
    type Log = { openedUtc: string; barsHash: string; protocolHash: string; corrections?: { utc: string; barsHash: string; reason: string }[] };
    const prev = JSON.parse(readFileSync(logP, "utf8")) as Log;
    if (prev.protocolHash !== protoHash) throw new Error("Hold-out blev åbnet med en anden protokol — afbryder.");
    const known = [prev.barsHash, ...(prev.corrections ?? []).map((c) => c.barsHash)];
    if (!known.includes(barsHash)) {
      // Datarettelser efter åbning er kun tilladt, når de dokumenteres (kandidater og parametre er uændrede)
      const reason = process.env.HOLDOUT_CORRECTION;
      if (!reason) throw new Error("Hold-out-data er ændret siden åbningen. Dokumentér rettelsen med HOLDOUT_CORRECTION='…' — afbryder.");
      prev.corrections = [...(prev.corrections ?? []), { utc: new Date().toISOString(), barsHash, reason }];
      writeFileSync(logP, JSON.stringify(prev, null, 2));
      console.log(`(datarettelse logget: ${reason})`);
    }
    console.log(`(hold-out blev åbnet ${prev.openedUtc}; data-hash ${barsHash.slice(0, 12)}…)`);
  } else {
    writeFileSync(logP, JSON.stringify({ openedUtc: new Date().toISOString(), protocolHash: protoHash, barsHash }, null, 2));
  }

  const h0 = run(HOLD, HOLDOUT_SYMBOLS, C0, FULL);
  const h1 = run(HOLD, HOLDOUT_SYMBOLS, C1, FULL);
  const s0 = tradeStats(h0);
  const s1 = tradeStats(h1);
  const [p0, p1] = holm([s0.p, s1.p]);

  // Nabovarianter af C1 (én parameter ad gangen)
  const nb: { name: string; m: number; n: number }[] = [];
  const add = (name: string, c: Partial<Cand>) => {
    const s = tradeStats(run(HOLD, HOLDOUT_SYMBOLS, { ...C1, ...c }, FULL));
    nb.push({ name, m: s.m, n: s.n });
  };
  add("z 1,25", { zIn: 1.25 });
  add("z 1,75", { zIn: 1.75 });
  add("stop 1,5 ATR", { stopAtr: 1.5 });
  add("stop 2,5 ATR", { stopAtr: 2.5 });
  add("exit SMA5", { exitLen: 5 });
  add("exit SMA9", { exitLen: 9 });
  add("tærskel 0,2", { regimeThr: 0.2 });
  add("tærskel 0,4", { regimeThr: 0.4 });

  // Walk-forward: vælg ud fra træningsparrene til og med året før, handl hold-out-parrene
  const t0 = run(TRAIN, SYMBOLS, C0, FULL);
  const t1 = run(TRAIN, SYMBOLS, C1, FULL);
  const wf: Trade[] = [];
  const picks: { y: number; pick: string }[] = [];
  for (let y = 2014; y <= 2026; y++) {
    const cut = `${y}-01-01`;
    const m0 = moments(t0.filter((t) => t.exitDate < cut).map((t) => t.r)).mean;
    const m1 = moments(t1.filter((t) => t.exitDate < cut).map((t) => t.r)).mean;
    const pick = m1 > m0 ? "C1" : "C0";
    picks.push({ y, pick });
    wf.push(...(pick === "C1" ? h1 : h0).filter((t) => t.exitDate >= cut && t.exitDate < `${y + 1}-01-01`));
  }

  // FTMO: P(funded) for ny 100k under hold-out-estimeret edge
  const snap = buildSnapshot({ series: TRAIN, forming: {}, nowMs: Date.now(), source: "research" });
  const rplNow = new Map(snap.syms.map((s) => [s.sym, s.stopDistNext * s.usdPerUnit * 100000]));
  const funded = (trainTrades: Trade[], cand: Cand, holdMean: number, capPct: number) => {
    const trainMean = moments(trainTrades.map((t) => t.r)).mean;
    const samples = trainTrades.map((t) => ({ r: t.r - trainMean + holdMean, rpl: (rplNow.get(t.sym) ?? 1500) * (cand.stopAtr / DEFAULT_PARAMS.stopAtr) }));
    const tpy = tradeStats(trainTrades).tpy;
    const base = { acctSize: 100000, balance: 100000, maxLossPct: 10, safetyUsd: 150, kCush: 0.5, capPct, lotStep: 0.01, samples, tradesPerYear: tpy, horizon: Math.round(6 * tpy), paths: 4000, block: 8, keep: 0 };
    const a = simulateChallenge({ ...base, targetPct: 10, seed: 31 });
    const b = simulateChallenge({ ...base, targetPct: 5, seed: 32 });
    return { p1: a.pPass, p2: b.pPass, funded: a.pPass * b.pPass, years: (a.medTradesToPass + b.medTradesToPass) / tpy, edge: holdMean };
  };

  // Portefølje på hold-out-parrene (risikoregler uden for stikprøven)
  const usdH = makeUsd({ ...TRAIN, ...HOLD }, [...SYMBOLS, ...HOLDOUT_SYMBOLS]);
  const pairsH = pairsOf(HOLDOUT_SYMBOLS);
  const simH = (trades: Trade[], v: Partial<PortfolioConfig>) => portfolioSummary(simulatePortfolio(trades, HOLD, pairsH, usdH, { ...BASE_CFG, ...v }));

  const curve = (t: Trade[]) => {
    let c = 0;
    return t.map((x) => [x.exitDate, +(c += x.r).toFixed(3)] as [string, number]);
  };
  return {
    barsHash,
    curves: { C0: curve(h0), C1: curve(h1) },
    range: { from: [...h0, ...h1].reduce((m, t) => (t.entryDate < m ? t.entryDate : m), "9999"), to: [...h0, ...h1].reduce((m, t) => (t.exitDate > m ? t.exitDate : m), "0000") },
    C0: { ...brief(s0), pHolm: p0, tHolm: zFromP(p0) },
    C1: { ...brief(s1), pHolm: p1, tHolm: zFromP(p1) },
    neighbours: nb,
    neighboursPositive: nb.filter((x) => x.m > 0).length / nb.length,
    walkForward: { stats: brief(tradeStats(wf)), picks },
    ftmo: {
      C1_cap2: funded(t1, C1, s1.m, 0.02),
      C1_cap15: funded(t1, C1, s1.m, 0.015),
      C0_cap2: funded(t0, C0, s0.m, 0.02),
    },
    portfolioHoldout: {
      "C1 · 2 %, maks 2, valutaregel": simH(h1, { currencyRule: true }),
      "C1 · 1,5 %, maks 2, valutaregel": simH(h1, { capPct: 0.015, currencyRule: true }),
      "C0 · 2 %, maks 2, valutaregel": simH(h0, { currencyRule: true }),
    },
    trainMeans: { C0: train.C0.m, C1: train.C1.m },
  };
}

// ── Kør ────────────────────────────────────────────────────────────────────
const tr = trainAnalysis();
console.log(`PROTOKOL ${protoHash.slice(0, 12)}… (forseglet)  ·  tilstand: ${MODE}\n`);
console.log("REALISME (træning, E[R] pr. handel):");
for (const r of tr.realism) console.log(`  ${r.name.padEnd(48)} C0 ${f(r.C0.m)} (t ${r.C0.t.toFixed(2)})   C1 ${f(r.C1.m)} (t ${r.C1.t.toFixed(2)})`);
console.log(`GAPS ved stop-outs (R ud over stoppet): n=${tr.gap.n} gns ${f(tr.gap.mean)} p95 ${f(tr.gap.p95)} p99 ${f(tr.gap.p99)} maks ${f(tr.gap.max)}`);
console.log(`DSR C1 (træning, N=${tr.dsr.trials}): SR ${tr.dsr.sr.toFixed(3)} vs SR0 ${tr.dsr.sr0.toFixed(3)} → DSR ${tr.dsr.dsr.toFixed(3)}`);
console.log(`WALK-FORWARD (træning): ${f(tr.walkForward.stats.m)} n=${tr.walkForward.stats.n} t=${tr.walkForward.stats.t.toFixed(2)} · valg ${tr.walkForward.picks.map((p) => `${String(p.y).slice(2)}:${p.pick}`).join(" ")}`);
console.log("PORTEFØLJE 100k, rullende challenges 2013–2026 (10 par):");
for (const [k, v] of Object.entries(tr.portfolio) as [string, ReturnType<typeof portfolioSummary>][]) {
  console.log(`  ${k.padEnd(62)} funded ${String(v.funded).padStart(2)} · brud ${v.breaches} (dagl. ${v.breachDaily}, maks ${v.breachMax}) · død ${v.dead} · værste dag ${v.worstDayPct.toFixed(1)} % · median ${v.medianYearsToFunded.toFixed(1)} år · tagne ${v.taken}`);
}

const out: Record<string, unknown> = { protocolHash: protoHash, generated: new Date().toISOString(), train: tr };
if (MODE === "holdout") {
  const ho = holdoutAnalysis(tr);
  out.holdout = ho;
  console.log("\n════════ HOLD-OUT (10 nye par, fulde omkostninger) ════════");
  for (const [k, s] of [
    ["C0", ho.C0],
    ["C1", ho.C1],
  ] as const) {
    console.log(`  ${k}: n=${s.n} E[R] ${f(s.m)} PF ${s.pf.toFixed(2)} t ${s.t.toFixed(2)} → Holm-t ${s.tHolm.toFixed(2)} (p ${s.pHolm.toFixed(3)}) · år positive ${(s.yearsPositive * 100).toFixed(0)} % · maks pars andel ${(s.maxPairShare * 100).toFixed(0)} % · maks års andel ${(s.maxYearShare * 100).toFixed(0)} %`);
  }
  console.log(`  Naboer til C1 positive: ${(ho.neighboursPositive * 100).toFixed(0)} % · ${ho.neighbours.map((x) => `${x.name} ${f(x.m)}`).join(" · ")}`);
  console.log(`  Walk-forward på hold-out: ${f(ho.walkForward.stats.m)} n=${ho.walkForward.stats.n} t=${ho.walkForward.stats.t.toFixed(2)}`);
  console.log(`  FTMO (MC, hold-out-edge): ${Object.entries(ho.ftmo).map(([k, v]) => `${k}: funded ${(v.funded * 100).toFixed(0)} % (${v.years.toFixed(1)} år, edge ${f(v.edge)})`).join(" · ")}`);
  for (const [k, v] of Object.entries(ho.portfolioHoldout)) console.log(`  Portefølje hold-out ${k}: funded ${v.funded} · brud ${v.breaches} · død ${v.dead} · værste dag ${v.worstDayPct.toFixed(1)} %`);
}
writeFileSync(join(ROOT, "research", MODE === "holdout" ? "results-holdout.json" : "results-train.json"), JSON.stringify(out, null, 1));
console.log(`\nskrev research/${MODE === "holdout" ? "results-holdout.json" : "results-train.json"}`);

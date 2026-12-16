// Round 4 · in-sample run per research/protocol-round4.json (sealed). Builds the 23 streams, applies the gates,
// freezes ≤ 3 candidates + C1 sizing in research/round4-frozen.json (+ .sha256) and the LAB registry.
// Run: npx tsx scripts/round4-insample.ts "<one-line purpose>" [--freeze]
// Without --freeze: everything is computed and written as drafts (results-round4-insample.json, round4-frozen.preview.json);
// code fixes are allowed between runs (protocol selection.runLog). With --freeze: writes and seals round4-frozen.json.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIVE_SYMBOLS } from "../src/lib/config";
import { simulateChallenge } from "../src/lib/quant/montecarlo";
import { c1AsToday, c1Lagged, engineFor, type C1Trade } from "../src/lib/quant/round4/c1";
import { basketReturns, buildAll, c1Trades, costPips, F6B_POOL, FAMILIES, IDS, LIVE20, loadRates, PAIRS28 } from "./round4-common";
import type { CostModel } from "../src/lib/quant/round4/costs";
import { cleanTd, commonCalendar, finalize, residualSeries, splice, type DBar, type Panel } from "../src/lib/quant/round4/data";
import { bootstrapPaths, ftmoBootstrap, ftmoRolling, normalize, SIZING_GRID, type FtmoMetrics, type NormStream, type Sizing } from "../src/lib/quant/round4/ftmo";
import { clusterByCorr, corr, cpcvPaths, cpcvSplits, effectiveN, mean, nwSe, pboCscv, pFromT, rng, romanoWolf, sharpe, sd } from "../src/lib/quant/round4/stats";
import { calIndex, ccyPanel, combine, currencyStream, equalRiskWeights, moreiraMuirWeights, type Schedule, type Stream } from "../src/lib/quant/round4/stream";
import { holm, moments, normInv } from "../src/lib/research/inference";
import { LIVE_CFG, rolling, tradesFor, universe } from "./round3-lib";

const ROOT = join(import.meta.dirname, "..");
const R = (f: string) => join(ROOT, f);
const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

// ── 0) Seal + run log ────────────────────────────────────────────────────────
const sealLine = readFileSync(R("research/protocol-round4.sha256"), "utf8").trim().split(/\s+/)[0];
if (sha(R("research/protocol-round4.json")) !== sealLine) throw new Error("protocol-round4.json does not match its seal");
if (existsSync(R("research/round4-frozen.json"))) throw new Error("round4-frozen.json already exists — in-sample is frozen");
const LIB = ["data", "rates", "costs", "c1", "stream", "strategies", "stats", "ftmo"].map((m) => `src/lib/quant/round4/${m}.ts`);
const scriptHashes = Object.fromEntries(["scripts/round4-insample.ts", "scripts/round4-common.ts", ...LIB].map((f) => [f, sha(R(f))]));
const dataHashes = Object.fromEntries(["/.data/td-daily/insample/manifest.json", "/.data/bars.json", "/.data/bars-holdout.json", "/.data/bars-fresh.json", "/.data/rates/manifest.json"].map((f) => [f.slice(1), sha(R(f.slice(1)))]));
const runlogPath = R("research/round4-runlog.json");
const runlog = existsSync(runlogPath) ? JSON.parse(readFileSync(runlogPath, "utf8")) : { runs: [] as unknown[] };
const FREEZE = process.argv.includes("--freeze");
runlog.runs.push({ utc: new Date().toISOString(), purpose: process.argv[2] ?? "(no purpose given)", freeze: FREEZE, scripts: scriptHashes, data: dataHashes });
writeFileSync(runlogPath, JSON.stringify(runlog, null, 2) + "\n");

// ── 1) Data ──────────────────────────────────────────────────────────────────
const COST_PIPS = costPips();
const rates = loadRates();
const rawTd: Panel = {};
for (const s of PAIRS28) rawTd[s] = JSON.parse(readFileSync(R(`.data/td-daily/insample/${s}.json`), "utf8")).bars;
const nyAll: Panel = { ...JSON.parse(readFileSync(R(".data/bars.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-holdout.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-fresh.json"), "utf8")) };
const td = cleanTd(rawTd);
const sp = splice(td.panel, nyAll);
const fin = finalize(sp.panel);
const panel = fin.panel;
const cal = commonCalendar(panel);
const E0 = cal.findIndex((d) => d >= "2014-01-02");
const E1 = cal.length - 1;
const evalIdx = Array.from({ length: E1 - E0 + 1 }, (_, k) => E0 + k);
// TD-only (unspliced) for the data-quality level L_p and the boundary test
const tdOnly = finalize(Object.fromEntries(Object.entries(td.panel).map(([s, b]) => [s, b.filter((x) => x.d <= "2020-01-29")]))).panel;
const levels: Record<string, number> = {};
for (const s of PAIRS28) {
  const r = residualSeries(tdOnly, s).sort((a, b) => a - b);
  levels[s] = r[r.length >> 1];
}
log("data", cal.length, "days; eval", cal[E0], "→", cal[E1]);

const cmBase = (over: Partial<CostModel> = {}): CostModel => ({ costPips: COST_PIPS, stopSlipPips: 0.5, markup: 1.5, rates, signalLag: 2, ...over });

// ── 2) Streams ───────────────────────────────────────────────────────────────
const evalSharpe = (s: Stream) => sharpe(s.ret.subarray(E0, E1 + 1));

const cm = cmBase();
const B = buildAll(panel, cal, cm, { e0: E0, e1: E1 });
const S = B.streams;
log("streams built; F6b partner =", B.f6bPick);

// ── 3) Statistics on the evaluation window ───────────────────────────────────
const ev = (s: Stream) => Array.from(s.ret.subarray(E0, E1 + 1));
const evr = Object.fromEntries([...IDS, "CTRL", "B2", "B3", "B4"].map((id) => [id, ev(S[id])]));
const srDaily = (x: number[]) => mean(x) / sd(x);
function dsr(x: number[], varSR: number, N: number) {
  const m = moments(x);
  const sr = m.mean / m.sd;
  const g = 0.5772156649;
  const sr0 = Math.sqrt(varSR) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
  const z = ((sr - sr0) * Math.sqrt(m.n - 1)) / Math.sqrt(1 - m.skew * sr + ((m.kurt - 1) / 4) * sr * sr);
  return { sr, sr0, dsr: 0.5 * (1 + erf(z / Math.SQRT2)) };
}
function erf(x: number) {
  // Abramowitz-Stegun 7.1.26
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
const trialSR = IDS.map((id) => srDaily(evr[id]));
const varSR = trialSR.reduce((a, x) => a + (x - mean(trialSR)) ** 2, 0) / (trialSR.length - 1);
const clusters = clusterByCorr(IDS.map((id) => evr[id]), 0.5);
const clusterAgg = clusters.map((c) => {
  const T = evr.T01.length;
  const out = new Array(T).fill(0);
  for (const j of c) {
    const x = evr[IDS[j]];
    const s = sd(x) || 1;
    for (let t = 0; t < T; t++) out[t] += x[t] / s / c.length;
  }
  return out;
});
const clusterSR = clusterAgg.map(srDaily);
const varSRk = clusterSR.length > 1 ? clusterSR.reduce((a, x) => a + (x - mean(clusterSR)) ** 2, 0) / (clusterSR.length - 1) : varSR;
const K = clusters.length;
const rw = romanoWolf(IDS.map((id) => evr[id]), 5000, 21, 20261117);
const pbo = pboCscv(IDS.map((id) => evr[id]), 16);
const neff = effectiveN(IDS.map((id) => evr[id]));
log("RW/PBO done; K =", K, "PBO =", pbo.pbo.toFixed(3));

const famBest = Object.fromEntries(Object.entries(FAMILIES).map(([f, ids]) => [f, ids.reduce((a, b) => (srDaily(evr[b]) > srDaily(evr[a]) ? b : a))]));
const famP = Object.values(famBest).map((id) => pFromT(mean(evr[id]) / nwSe(evr[id])));
const famHolm = holm(famP);

// ── 4) FTMO (bootstrap, CRN) ─────────────────────────────────────────────────
const NS: Record<string, NormStream> = Object.fromEntries([...IDS, "CTRL", "B2", "B3", "B4"].map((id) => [id, normalize(S[id])]));
const PATHS = bootstrapPaths(evalIdx, 504, 10000, 20261117, 21);
const ftmo: Record<string, { sizing: Sizing; m: FtmoMetrics }[]> = {};
for (const id of [...IDS, "CTRL", "B2", "B3", "B4"]) ftmo[id] = SIZING_GRID.map((sz) => ({ sizing: sz, m: ftmoBootstrap(NS[id], PATHS, sz) }));
const bestSizing = (id: string) =>
  [...ftmo[id]].sort((a, b) => b.m.M4 - a.m.M4 || a.sizing.sigmaCap - b.sizing.sigmaCap || b.sizing.kappa - a.sizing.kappa)[0];
log("FTMO bootstrap done");

// ── 5) Gates + mechanical selection ──────────────────────────────────────────
const c1Bar = Math.max(bestSizing("T01").m.M4, bestSizing("CTRL").m.M4);
const rows = IDS.map((id, j) => {
  const x = evr[id];
  const d23 = dsr(x, varSR, 23);
  const d47 = dsr(x, varSR, 47);
  const dK = dsr(x, varSRk, K);
  const bs = bestSizing(id);
  const s = S[id];
  const years = (E1 - E0 + 1) / 252;
  const nEval = s.rTrades ? s.rTrades.filter((t) => t.d >= cal[E0]).length : NaN;
  const rT = s.rTrades ? s.rTrades.filter((t) => t.d >= cal[E0]).map((t) => t.r) : [];
  // maxDD of the stream at 10 % vol (normalised)
  let cum = 0;
  let pk = 0;
  let dd = 0;
  for (let t = E0; t <= E1; t++) {
    cum += NS[id].ret[t];
    pk = Math.max(pk, cum);
    dd = Math.max(dd, pk - cum);
  }
  const eligible = id !== "T01" && rw.p[j] < 0.05 && d23.dsr >= 0.95 && pbo.pbo < 0.2 && bs.m.M4 > c1Bar;
  return {
    id,
    sharpe: sharpe(x),
    meanDaily: mean(x),
    tNW: mean(x) / nwSe(x),
    rwP: rw.p[j],
    dsr23: d23.dsr,
    dsr47: d47.dsr,
    dsrK: dK.dsr,
    best: bs.sizing,
    M: bs.m,
    trades: s.rTrades ? nEval : s.nTrades,
    tradesPerYear: (s.rTrades ? nEval : s.nTrades) / years,
    expR: rT.length ? mean(rT) : NaN,
    seR: rT.length > 1 ? sd(rT) / Math.sqrt(rT.length) : NaN,
    monthlyMeanPctAt10: (mean(Array.from(NS[id].ret.subarray(E0, E1 + 1))) * 21 * 100),
    maxDDat10: dd,
    eligible,
  };
});
const frozen = rows.filter((r) => r.eligible).sort((a, b) => b.M.M4 - a.M.M4).slice(0, 3);
log("eligible:", rows.filter((r) => r.eligible).map((r) => r.id).join(",") || "none");

// ── 6) CPCV of the procedure ─────────────────────────────────────────────────
const T = E1 - E0 + 1;
const splits = cpcvSplits(T, 10, 2, 21, 21);
const paths = cpcvPaths(10, 2);
const pool = F6B_POOL;
const f6bAlt: Record<string, NormStream> = Object.fromEntries(pool.map((p) => [p, normalize(combine(`F6b-${p}`, [S.T01, S[p]], equalRiskWeights([S.T01, S[p]])))]));
function trainSharpe(x: number[], mask: Uint8Array) {
  const v = x.filter((_, t) => mask[t]);
  return srDaily(v);
}
type Choice = { stream: NormStream; sizing: Sizing; id: string };
function chooseSizing(ns: NormStream, mask: Uint8Array): Sizing {
  const trainDays = evalIdx.filter((_, t) => mask[t]);
  const tp = bootstrapPaths(trainDays, 504, 1000, 7, 21);
  return SIZING_GRID.map((sz) => ({ sz, m4: ftmoBootstrap(ns, tp, sz).M4 })).sort((a, b) => b.m4 - a.m4 || a.sz.sigmaCap - b.sz.sigmaCap || b.sz.kappa - a.sz.kappa)[0].sz;
}
const procedures: Record<string, (mask: Uint8Array) => Choice> = {
  best: (mask) => {
    const cand = IDS.map((id) => {
      if (id !== "T21") return { id, ns: NS[id], sr: trainSharpe(evr[id], mask) };
      const p = pool.reduce((a, b) => (trainSharpe(evr[b], mask) > trainSharpe(evr[a], mask) ? b : a));
      const ns = f6bAlt[p];
      return { id: `T21(${p})`, ns, sr: trainSharpe(Array.from(ns.ret.subarray(E0, E1 + 1)), mask) };
    });
    const w = cand.reduce((a, b) => (b.sr > a.sr ? b : a));
    return { stream: w.ns, sizing: chooseSizing(w.ns, mask), id: w.id };
  },
  alwaysC1: (mask) => ({ stream: NS.T01, sizing: chooseSizing(NS.T01, mask), id: "T01" }),
  alwaysF6a: (mask) => ({ stream: NS.T20, sizing: chooseSizing(NS.T20, mask), id: "T20" }),
};
const cpcv: Record<string, { picks: string[]; pathSharpe: number[]; pathM2: number[]; pathM4: number[] }> = {};
for (const [name, proc] of Object.entries(procedures)) {
  const choices = splits.map((s) => proc(s.train));
  const pathSharpe: number[] = [];
  const pathM2: number[] = [];
  const pathM4: number[] = [];
  for (const p of paths) {
    // assemble a path NormStream over the evaluation days, taking each group's days from its split's choice
    const base = NS.T01;
    const n = base.dates.length;
    const asm: NormStream = { ...base, id: `cpcv-${name}`, ok: new Uint8Array(n), ret: new Float64Array(n), worst: new Float64Array(n), gross: new Float64Array(n), closeCost: new Float64Array(n), contRet: new Float64Array(n), contClose: new Float64Array(n), tradeFloat: new Float64Array(n), active: new Uint8Array(n), stress: new Float64Array(n) };
    const szAt = new Map<number, Sizing>();
    for (const { split, group } of p) {
      const ch = choices[split];
      for (let t = 0; t < T; t++) {
        if (splits[split].groupOf[t] !== group) continue;
        const i = E0 + t;
        asm.ok[i] = ch.stream.ok[i];
        asm.ret[i] = ch.stream.ret[i];
        asm.worst[i] = ch.stream.worst[i];
        asm.gross[i] = ch.stream.gross[i];
        asm.closeCost[i] = ch.stream.closeCost[i];
        asm.contRet[i] = ch.stream.contRet[i];
        asm.contClose[i] = ch.stream.contClose[i];
        asm.tradeFloat[i] = ch.stream.tradeFloat[i];
        asm.active[i] = ch.stream.active[i];
        asm.stress[i] = ch.stream.stress[i];
        szAt.set(i, ch.sizing);
      }
    }
    pathSharpe.push(sharpe(Array.from(asm.ret.subarray(E0, E1 + 1))));
    const pp = bootstrapPaths(evalIdx, 504, 2000, 11, 21);
    const m = ftmoBootstrap(asm, pp, (t) => szAt.get(t) ?? SIZING_GRID[0]);
    pathM2.push(m.M2_12);
    pathM4.push(m.M4);
  }
  cpcv[name] = { picks: choices.map((c) => `${c.id}@${c.sizing.sigmaCap}/${c.sizing.kappa}`), pathSharpe, pathM2, pathM4 };
}
log("CPCV done");

// ── 7) Random benchmarks (B5) ────────────────────────────────────────────────
const randomPct: Record<string, { median: number; p05: number; p95: number; percentile: number; p: number }> = {};
{
  const cp = ccyPanel(cal, panel);
  for (const id of ["T04", "T06", "T09", "T12", "T23"]) {
    const base = B.sched[id];
    const srs: number[] = [];
    for (let seed = 1; seed <= 1000; seed++) {
      const u = rng(seed);
      const sc: Schedule = base.map((x) => ({ exec: x.exec, w: Object.fromEntries(Object.entries(x.w).map(([c, v]) => [c, (u() < 0.5 ? -1 : 1) * Math.abs(v as number)])) }));
      srs.push(sharpe(currencyStream("rnd", cp, sc, cm).ret.subarray(E0, E1 + 1)));
    }
    const obs = sharpe(evr[id]);
    const s = [...srs].sort((a, b) => a - b);
    randomPct[id] = { median: s[500], p05: s[50], p95: s[950], percentile: srs.filter((v) => v < obs).length / 1000, p: (1 + srs.filter((v) => v >= obs).length) / 1001 };
  }
  for (const [id, pairs] of [["T01", LIVE20], ["T22", PAIRS28]] as const) {
    const pre = Object.fromEntries(pairs.map((s) => [s, engineFor(s, panel[s], cm)]));
    const q: Record<string, number> = {};
    for (const s of pairs) {
      const st = { flat: 0 };
      const n = c1Lagged(s, panel[s], cm, undefined, undefined, st, pre[s]).length;
      q[s] = st.flat ? n / st.flat : 0;
    }
    const means: number[] = [];
    for (let seed = 1; seed <= 1000; seed++) {
      const u = rng(seed);
      const tr = pairs.flatMap((s) => c1Lagged(s, panel[s], cm, undefined, () => (u() < q[s] ? (u() < 0.5 ? 1 : -1) : 0), undefined, pre[s]));
      const rr = tr.filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => t.r);
      means.push(mean(rr));
    }
    const obsR = mean((id === "T01" ? B.c1.lag20 : B.c1.lag28).filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => t.r));
    const s = [...means].sort((a, b) => a - b);
    randomPct[id] = { median: s[500], p05: s[50], p95: s[950], percentile: means.filter((v) => v < obsR).length / 1000, p: (1 + means.filter((v) => v >= obsR).length) / 1001 };
  }
}
log("random benchmarks done");

// ── 8) "Beats X" (paired, stationary bootstrap of daily differences; Holm over {C1, CTRL, B1–B4}) ─────────
function bootP(diff: number[]): number {
  const n = diff.length;
  const m = mean(diff);
  const u = rng(99);
  let ge = 0;
  const Bn = 2000;
  for (let b = 0; b < Bn; b++) {
    let s = 0;
    let i = Math.floor(u() * n);
    for (let t = 0; t < n; t++) {
      if (t > 0) i = u() < 1 / 21 ? Math.floor(u() * n) : (i + 1) % n;
      s += diff[i] - m;
    }
    if (s / n >= m) ge++;
  }
  return (ge + 1) / (Bn + 1);
}
const normEv = (id: string) => Array.from(NS[id].ret.subarray(E0, E1 + 1));
const beats: Record<string, Record<string, { p: number; holm: number }>> = {};
for (const r of [...frozen, ...rows.filter((x) => !x.eligible).sort((a, b) => b.M.M4 - a.M.M4).slice(0, 3)]) {
  const others = ["T01", "CTRL", "T06", "B2", "B3", "B4"].filter((o) => o !== r.id);
  const ps = others.map((o) => bootP(normEv(r.id).map((v, t) => v - normEv(o)[t])));
  const hh = holm(ps);
  beats[r.id] = Object.fromEntries(others.map((o, k) => [o, { p: ps[k], holm: hh[k] }]));
}

// ── 9) Sensitivities (outside N), C1 bonus OOS, boundary test, continuity ───
const sens: Record<string, Record<string, { sharpe: number; mean: number }>> = {};
for (const [name, over] of [["markup0.75", { markup: 0.75 }], ["markup2.5", { markup: 2.5 }], ["lagM-1", { signalLag: 1 }]] as const) {
  const b2 = buildAll(panel, cal, cmBase(over), { f6bPartner: B.f6bPick, e0: E0, e1: E1 });
  sens[name] = Object.fromEntries([...IDS, "CTRL"].map((id) => [id, { sharpe: evalSharpe(b2.streams[id]), mean: mean(Array.from(b2.streams[id].ret.subarray(E0, E1 + 1))) }]));
}
{
  const sym = cmBase({ symmetricSwapPips: 0.5 });
  const lag = c1Trades(sym, LIVE20, true, panel).filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => t.r);
  const tod = c1Trades(sym, LIVE20, false, panel).filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => t.r);
  sens.c1SymmetricSwap = { T01: { sharpe: NaN, mean: mean(lag) }, CTRL: { sharpe: NaN, mean: mean(tod) } };
}
log("sensitivities done");
const BONUS = ["EURAUD", "EURCAD", "GBPCHF", "GBPAUD", "AUDNZD", "CADJPY", "CHFJPY", "NZDJPY", "EURNZD", "GBPCAD", "GBPNZD", "AUDCAD", "AUDCHF", "NZDCAD", "NZDCHF", "CADCHF", "NZDUSD"];
const stat = (r: number[]) => ({ n: r.length, expR: mean(r), se: sd(r) / Math.sqrt(r.length), t: mean(r) / (sd(r) / Math.sqrt(r.length)), p: pFromT(mean(r) / (sd(r) / Math.sqrt(r.length))) });
const inWin = (t: C1Trade, a: string, b: string) => panel[t.sym][t.entryIdx].d >= a && panel[t.sym][t.entryIdx].d <= b;
const bonus = {
  lagged: stat(c1Trades(cm, BONUS, true, panel).filter((t) => inWin(t, "2014-01-02", "2019-12-31")).map((t) => t.r)),
  asToday: stat(c1Trades(cm, BONUS, false, panel).filter((t) => inWin(t, "2014-01-02", "2019-12-31")).map((t) => t.r)),
};
// boundary: TD-only vs NY over 2012-11-16 → 2020-01-29 on the 11 GitHub pairs
const GH = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "EURJPY", "GBPJPY", "EURGBP", "EURCHF", "AUDJPY"];
const nyWin: Panel = Object.fromEntries(GH.map((s) => [s, (nyAll[s] as DBar[]).filter((b) => b.d >= "2012-11-16" && b.d <= "2020-01-29").map((b) => ({ d: b.d, o: b.o, h: b.h, l: b.l, c: b.c }))]));
const tdWin: Panel = Object.fromEntries(GH.map((s) => [s, tdOnly[s].filter((b) => b.d >= "2012-11-16" && b.d <= "2020-01-29")]));
function boundary(lag: boolean) {
  const out: Record<string, unknown> = {};
  for (const [era, a, b] of [["NY16", "2012-11-16", "2014-11-30"], ["NY17", "2014-12-01", "2020-01-29"]] as const) {
    const f = (bars: Panel) => GH.flatMap((s) => (lag ? c1Lagged(s, bars[s], cm) : c1AsToday(s, bars[s], cm)).map((t) => ({ d: bars[s][t.entryIdx].d, r: t.r }))).filter((t) => t.d >= a && t.d <= b);
    const x = f(tdWin);
    const y = f(nyWin);
    const months = [...new Set([...x, ...y].map((t) => t.d.slice(0, 7)))].sort();
    const mx = months.map((m) => x.filter((t) => t.d.startsWith(m)).reduce((s, t) => s + t.r, 0));
    const my = months.map((m) => y.filter((t) => t.d.startsWith(m)).reduce((s, t) => s + t.r, 0));
    const dE = mean(x.map((t) => t.r)) - mean(y.map((t) => t.r));
    const c = corr(mx, my);
    out[era] = { nTD: x.length, nNY: y.length, expR_TD: mean(x.map((t) => t.r)), expR_NY: mean(y.map((t) => t.r)), dExpR: dE, monthlyCorr: c, withinTolerance: Math.abs(dE) <= 0.05 && c >= 0.6 };
  }
  return out;
}
const boundaryC1 = { T01: boundary(true), CTRL: boundary(false) };
log("bonus OOS + boundary done");
// continuity: simulateChallenge (trade-level, CRN) and round-3 rolling with LIVE_CFG on NY bars
const mcFor = (r: number[]) => simulateChallenge({ balance: 100000, acctSize: 100000, targetPct: 10, maxLossPct: 10, safetyUsd: 150, kCush: 0.25, capPct: 0.022, lotStep: 0.01, samples: r.map((x) => ({ r: x, rpl: 1000 })), tradesPerYear: 30, horizon: 200, paths: 5000, block: 5, seed: 20261117, keep: 0 }).pPass;
const evalR = (tr: C1Trade[]) => tr.filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => t.r);
const continuity: Record<string, unknown> = { simulateChallenge: { T01: mcFor(evalR(B.c1.lag20)), CTRL: mcFor(evalR(B.c1.today20)) } };
{
  const specs = LIVE_SYMBOLS;
  const nyBars = Object.fromEntries(specs.map((s) => [s.sym, (nyAll[s.sym] as DBar[]).map((b) => ({ d: b.d, o: b.o, h: b.h, l: b.l, c: b.c }))]));
  const u = universe("live20-NY", specs, nyBars, "2020-03", "2026-11");
  const trades = specs.flatMap((s) => tradesFor(s, nyBars[s.sym], COST_PIPS, {}));
  continuity.rollingLiveCfgNY = rolling(u, trades, LIVE_CFG, false);
  const tdBars = Object.fromEntries(specs.map((s) => [s.sym, panel[s.sym]]));
  const u2 = universe("live20-TD", specs, tdBars, "2014-01", "2026-11");
  const trades2 = specs.flatMap((s) => tradesFor(s, tdBars[s.sym], COST_PIPS, {}));
  continuity.rollingLiveCfgSpliced = rolling(u2, trades2, LIVE_CFG, false);
}
log("continuity done");

// ── 10) Freeze + LAB registry + results ──────────────────────────────────────
const atomic = (f: string, body: string) => {
  writeFileSync(`${f}.tmp`, body);
  renameSync(`${f}.tmp`, f);
};
const rolled = Object.fromEntries([...frozen.map((r) => r.id), "T01", "CTRL"].map((id) => [id, ftmoRolling(NS[id], E0, E1, bestSizing(id).sizing)]));
const frozenDoc = {
  protocolSha256: sealLine,
  frozenUtc: new Date().toISOString(),
  scripts: scriptHashes,
  data: dataHashes,
  trials: { signal: 23, sizing: 6 * (frozen.length + 2), N: 23 + 6 * (frozen.length + 2), K, effectiveN_participation: neff, clusters: clusters.map((c) => c.map((j) => IDS[j])), PBO: pbo.pbo, PBOslope: pbo.slope, PBOpOosNeg: pbo.pOosNeg },
  c1Bar: { T01: { sizing: bestSizing("T01").sizing, M4: bestSizing("T01").m.M4, M2_12: bestSizing("T01").m.M2_12 }, CTRL: { sizing: bestSizing("CTRL").sizing, M4: bestSizing("CTRL").m.M4, M2_12: bestSizing("CTRL").m.M2_12 }, bar: c1Bar },
  frozen: frozen.map((r) => ({ id: r.id, sizing: r.best, M4: r.M.M4, M2_12: r.M.M2_12 })),
  f6bPartner: B.f6bPick,
  dqLevels: levels,
  gates: rows.map((r) => ({ id: r.id, rwP: r.rwP, dsr23: r.dsr23, pbo: pbo.pbo, M4best: r.M.M4, eligible: r.eligible })),
};
if (FREEZE) {
  atomic(R("research/round4-frozen.json"), JSON.stringify(frozenDoc, null, 2) + "\n");
  writeFileSync(R("research/round4-frozen.sha256"), `${sha(R("research/round4-frozen.json"))}  research/round4-frozen.json\n`);
} else atomic(R("research/round4-frozen.preview.json"), JSON.stringify(frozenDoc, null, 2) + "\n");

// LAB registry (protocol adoption.lab): frozen candidates not adopted + the 3 highest non-frozen by M4 with in-sample Sharpe > 0
function labRegistry(sealedUtc: string, sealHash: string) {
  const frozenIds = new Set(frozen.map((r) => r.id));
  const chosen = [...frozen.map((r) => r.id), ...rows.filter((r) => !frozenIds.has(r.id) && r.id !== "T01" && r.sharpe > 0).sort((a, b) => b.M.M4 - a.M.M4).slice(0, 3).map((r) => r.id)];
  const monthly = (id: string) => {
    const x = Array.from(NS[id].ret.subarray(E0, E1 + 1));
    const out: number[] = [];
    for (let k = 0; k + 21 <= x.length; k += 21) out.push(x.slice(k, k + 21).reduce((a, b) => a + b, 0) * 100);
    return out;
  };
  const change: Record<string, string> = {
    T15: "C1 med Moreira-Muir-vægt pr. handel (ω = min(2, σ̄²/RV), månedlig) — samme entries som C1.",
    T21: `Lige-risiko 50/50 af C1 (med lag) og ${B.f6bPick} (in-sample-bedste partner).`,
    T22: "C1 uændret på alle 28 par (8 ekstra par: EURNZD, GBPCAD, GBPNZD, AUDCAD, AUDCHF, NZDCAD, NZDCHF, CADCHF).",
  };
  return chosen.map((id) => {
    const r = rows.find((x) => x.id === id)!;
    const base = { id: `R4-${id}`, change: change[id] ?? id, sealedUtc, sealHash, status: "skygge" as const, progress: { n: 0, looksUsed: 0, nextLookAt: 1, llr: 0, lastLookN: null as number | null }, est: { mean: 0, se: 0, t: 0 } };
    const origin = `Runde 4 in-sample 2014–2026: Sharpe ${r.sharpe.toFixed(2)}, Romano-Wolf p ${r.rwP.toFixed(2)}, DSR ${r.dsr23.toFixed(2)}; ikke adopterbar (gates ikke bestået).`;
    if (id === "T15") {
      // paired: d = (ω − 1)·R on C1's (lagged) trades, ω at entry
      const w = moreiraMuirWeights(cal, basketReturns(panel, cal, LIVE20));
      const d = B.c1.lag20.filter((t) => panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => (w[Math.min(cal.length - 1, calIndex(cal, panel[t.sym][t.entryIdx].d))] - 1) * t.r);
      const m = mean(d);
      const se = sd(d) / Math.sqrt(d.length);
      return { ...base, origin: `${origin} Parret in-sample: mean(d) ${m.toFixed(3)}R, t ${(m / se).toFixed(2)}, n ${d.length}.`, metric: "paired" as const, unit: "R" as const, rule: { minPairs: 60, threshold: 1.645, maxLooks: 5 }, progress: { ...base.progress, nextLookAt: 60, perYear: r.tradesPerYear }, reason: "Forseglet ved runde 4-frysning; ingen forward-data endnu." };
    }
    if (id === "T22") {
      const extra = new Set(["EURNZD", "GBPCAD", "GBPNZD", "AUDCAD", "AUDCHF", "NZDCAD", "NZDCHF", "CADCHF"]);
      const xr = B.c1.lag28.filter((t) => extra.has(t.sym) && panel[t.sym][t.entryIdx].d >= cal[E0]).map((t) => Math.max(-3, Math.min(5, t.r)));
      const m = mean(xr);
      const s2 = sd(xr);
      const perYear = xr.length / (T / 252);
      const ok = m > 0;
      return { ...base, origin: `${origin} De 8 ekstra par in-sample: E[R] ${m.toFixed(3)}, n ${xr.length}.`, metric: "standalone" as const, unit: "R" as const, rule: { threshold: 1.645, maxLooks: 1000, ...(ok ? { sprt: { mu0: 0, mu1: 0.5 * m, sigma: s2, alpha: 0.1, beta: 0.1 } } : {}) }, progress: { ...base.progress, perYear }, status: ok ? ("skygge" as const) : ("afvist" as const), reason: ok ? "Forseglet ved runde 4-frysning; ingen forward-data endnu." : "Afvist ved registrering: in-sample E[R] på de 8 ekstra par ≤ 0, så en SPRT mod en positiv kant kan ikke defineres." };
    }
    const mo = monthly(id);
    const m = mean(mo);
    const s2 = sd(mo);
    const ok = m > 0;
    return { ...base, origin: `${origin} Måned (10 % vol): ${m.toFixed(2)} pp ± ${(s2 / Math.sqrt(mo.length)).toFixed(2)}.`, metric: "standalone" as const, unit: "pct_month" as const, rule: { threshold: 1.645, maxLooks: 1000, ...(ok ? { sprt: { mu0: 0, mu1: 0.5 * m, sigma: s2, alpha: 0.1, beta: 0.1 } } : {}) }, progress: { ...base.progress, perYear: 12 }, status: ok ? ("skygge" as const) : ("afvist" as const), reason: ok ? "Forseglet ved runde 4-frysning; ingen forward-data endnu." : "Afvist ved registrering: in-sample-middel ≤ 0." };
  });
}
if (FREEZE) {
  const sealedUtc = new Date().toISOString();
  const lab = { title: "Runde 4 · LAB-register (forseglet ved frysning)", sealedUtc, frozenSha256: sha(R("research/round4-frozen.json")), schema: "src/lib/lab/types.ts (LabCandidate); pct_month i procentpoint ved 10 % vol", candidates: labRegistry(sealedUtc, sha(R("research/round4-frozen.json"))) };
  atomic(R("research/round4-candidates.json"), JSON.stringify(lab, null, 2) + "\n");
  writeFileSync(R("research/round4-candidates.sha256"), `${sha(R("research/round4-candidates.json"))}  research/round4-candidates.json\n`);
}

const results = {
  protocolSha256: sealLine,
  frozenSha256: FREEZE ? sha(R("research/round4-frozen.json")) : "(preview — not frozen)",
  calendar: { first: cal[0], evalFrom: cal[E0], evalTo: cal[E1], days: T },
  cleaning: { td: td.counts, final: fin.counts, junction: sp.junction, levels },
  streams: rows,
  controlC1: { sharpe: sharpe(evr.CTRL), M: bestSizing("CTRL").m, sizing: bestSizing("CTRL").sizing },
  benchmarks: Object.fromEntries(["B2", "B3", "B4"].map((id) => [id, { sharpe: sharpe(evr[id]), M: bestSizing(id).m, sizing: bestSizing(id).sizing }])),
  ftmoAllSizings: ftmo,
  rolling: rolled,
  romanoWolf: Object.fromEntries(IDS.map((id, j) => [id, { t: rw.t[j], p: rw.p[j] }])),
  holmFamilies: Object.fromEntries(Object.keys(FAMILIES).map((f, k) => [f, { best: famBest[f], p: famP[k], holm: famHolm[k] }])),
  dsr: { N23: { varSR }, K: { K, varSRk }, N47: true },
  pbo: { pbo: pbo.pbo, slope: pbo.slope, pOosNeg: pbo.pOosNeg, splits: pbo.splits },
  cpcv,
  randomBenchmarks: randomPct,
  beats,
  sensitivities: sens,
  c1BonusOos: bonus,
  boundaryC1,
  continuity,
};
atomic(R("research/results-round4-insample.json"), JSON.stringify(results, null, 1) + "\n");
log("written: round4-frozen.json", frozenDoc.frozen.map((f) => f.id).join(",") || "(no frozen candidates)");
const f = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : "–");
for (const r of rows) console.log(`${r.id} SR ${f(r.sharpe, 2)} t ${f(r.tNW, 2)} RWp ${f(r.rwP)} DSR ${f(r.dsr23)} M2_12 ${f(r.M.M2_12)} M4 ${f(r.M.M4, 4)} best ${r.best.sigmaCap}/${r.best.kappa} trades/yr ${f(r.tradesPerYear, 1)} ${r.eligible ? "ELIGIBLE" : ""}`);
console.log("CTRL", f(sharpe(evr.CTRL), 2), "M4", f(bestSizing("CTRL").m.M4, 4), "| C1 bar", f(c1Bar, 4), "| K", K, "PBO", f(pbo.pbo), "| F6b partner", B.f6bPick);

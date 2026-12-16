// Benchmark-sammenligning af C1 efter research/benchmark-comparison.json (forseglet før kørsel).
// Kun måling — intet ændres i C1. Kør: npx tsx scripts/benchmark-compare.ts
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, FRESH_SYMBOLS, HOLDOUT_SYMBOLS, SYMBOLS, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar } from "../src/lib/quant/engine";
import { atr, sma } from "../src/lib/quant/indicators";
import { simulateChallenge } from "../src/lib/quant/montecarlo";
import { rStatsCI } from "../src/lib/quant/riskref";
import { normCdf } from "../src/lib/research/inference";
import { loadBars, PROTO, ROOT, tradesFor } from "./round3-lib";

const PRE = join(ROOT, "research", "benchmark-comparison.json");
const sealed = readFileSync(join(ROOT, "research", "benchmark-comparison.sha256"), "utf8").trim().split(/\s+/)[0];
const actual = createHash("sha256").update(readFileSync(PRE)).digest("hex");
if (sealed !== actual) throw new Error(`forhåndsregistreringen er ændret: ${actual} ≠ ${sealed}`);

const P3 = JSON.parse(readFileSync(join(ROOT, "research", "protocol-round3.json"), "utf8"));
const COSTS: Record<string, number> = { ...PROTO.costs.spreadCommissionPipsPerSide, ...P3.costs.spreadCommissionPipsPerSide };
const SWAP = PROTO.costs.swapPipsPerNight as number;
const SLIP = PROTO.costs.stopSlippagePips as number;
const WARM = 200;

interface T {
  sym: string;
  side: number;
  exitDate: string;
  r: number;
  reason: "stop" | "exit";
  hold: number;
}

/** Entry ved lukning på bar i: 1 / −1 / 0. */
type EntryFn = (i: number) => number;
/** Exit-signal ved lukning på bar i for åben position (side, fyldt på bar fill). */
type ExitFn = (i: number, side: number, fill: number) => boolean;

/**
 * Generisk dagsbar-simulator med engine.ts' trinrækkefølge: (1) ventende exit fyldes på åbning,
 * (2) ventende entry fyldes på åbning, (3) stop intradag ellers exit-signal ved lukning, (4) nyt signal ved lukning.
 * reenter = true tillader ny entry på samme lukning som et exit-signal (vendesystemer).
 */
function simulate(spec: SymbolSpec, bars: Bar[], entry: EntryFn, exit: ExitFn, countFrom: number, reenter = false): T[] {
  const n = bars.length;
  const pip = spec.pip;
  const cost = COSTS[spec.sym] * pip;
  const swapPx = SWAP * pip;
  const slipPx = SLIP * pip;
  const a = atr(Float64Array.from(bars, (b) => b.h), Float64Array.from(bars, (b) => b.l), Float64Array.from(bars, (b) => b.c), DEFAULT_PARAMS.atrLen);
  const dow = bars.map((b) => {
    const [y, m, d] = b.d.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  });
  const nights = (from: number, to: number) => {
    let k = 0;
    for (let j = from; j < to; j++) k += dow[j] === 3 ? 3 : 1;
    return k;
  };
  interface Pos {
    side: number;
    fill: number;
    stop: number;
    dist: number;
    px: number;
  }
  const out: T[] = [];
  let pos: Pos | null = null;
  let pend: Pos | null = null;
  const book = (p: Pos, i: number, px: number, reason: "stop" | "exit") => {
    if (p.fill < countFrom) return;
    const r = ((px - p.px) * p.side - 2 * cost - swapPx * nights(p.fill, i)) / p.dist;
    out.push({ sym: spec.sym, side: p.side, exitDate: bars[i].d, r, reason, hold: i - p.fill });
  };
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (pend) {
      book(pend, i, b.o, "exit");
      pend = null;
    }
    if (pos && i === pos.fill) pos.px = b.o;
    let exited = false;
    if (pos && i >= pos.fill) {
      const hit = pos.side > 0 ? b.l <= pos.stop : b.h >= pos.stop;
      if (hit) {
        const px = pos.side > 0 ? Math.min(b.o, pos.stop) - slipPx : Math.max(b.o, pos.stop) + slipPx;
        book(pos, i, px, "stop");
        pos = null;
      } else if (exit(i, pos.side, pos.fill)) {
        pend = pos;
        pos = null;
        exited = true;
      }
    }
    if (!pos && (!exited || reenter)) {
      const s = entry(i);
      if (s !== 0 && Number.isFinite(a[i])) {
        const dist: number = DEFAULT_PARAMS.stopAtr * a[i];
        pos = { side: s, fill: i + 1, stop: b.c - s * dist, dist, px: NaN };
      }
    }
  }
  return out;
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const closes = (bars: Bar[]) => Float64Array.from(bars, (b) => b.c);
const sortT = (x: T[]) => [...x].sort((p, q) => (p.exitDate < q.exitDate ? -1 : p.exitDate > q.exitDate ? 1 : p.sym < q.sym ? -1 : p.sym > q.sym ? 1 : 0));
const meanOf = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;

function c1Rules(spec: SymbolSpec, bars: Bar[]) {
  const res = runEngine(spec.sym, bars, spec.pip, { ...DEFAULT_PARAMS, costPips: COSTS[spec.sym] });
  const p = DEFAULT_PARAMS;
  const entry: EntryFn = (i) => {
    const reg = res.regime[i];
    const z = res.z[i];
    if (Number.isNaN(reg) || Number.isNaN(z)) return 0;
    if (reg > p.regimeThr && z < -p.zIn) return 1;
    if (reg < -p.regimeThr && z > p.zIn) return -1;
    return 0;
  };
  const exit: ExitFn = (i, side, fill) => (side > 0 ? bars[i].c > res.exitMa[i] : bars[i].c < res.exitMa[i]) || i - fill >= p.maxBars;
  // Flade bars efter bar 121, hvor C1 kunne have åbnet (til q_pair)
  let flat = 0;
  for (let i = 121; i < bars.length; i++) if ((res.pos[i] === 0 && Math.abs(res.sig[i]) !== 2) || Math.abs(res.sig[i]) === 1) flat++;
  return { entry, exit, flat };
}

function smaCross(bars: Bar[]) {
  const c = closes(bars);
  const f = sma(c, 50);
  const s = sma(c, 200);
  const st = (i: number) => (i < 1 || Number.isNaN(s[i - 1]) ? 0 : f[i] > s[i] && f[i - 1] <= s[i - 1] ? 1 : f[i] < s[i] && f[i - 1] >= s[i - 1] ? -1 : 0);
  return { entry: st, exit: ((i, side) => st(i) === -side) as ExitFn };
}

function donchian(bars: Bar[]) {
  const hh = (i: number, k: number) => {
    let m = -Infinity;
    for (let j = i - k; j < i; j++) m = Math.max(m, bars[j].h);
    return m;
  };
  const ll = (i: number, k: number) => {
    let m = Infinity;
    for (let j = i - k; j < i; j++) m = Math.min(m, bars[j].l);
    return m;
  };
  const entry: EntryFn = (i) => (i < 20 ? 0 : bars[i].c > hh(i, 20) ? 1 : bars[i].c < ll(i, 20) ? -1 : 0);
  const exit: ExitFn = (i, side) => (i < 10 ? false : side > 0 ? bars[i].c < ll(i, 10) : bars[i].c > hh(i, 10));
  return { entry, exit };
}

function maxDD(r: number[]) {
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const x of r) {
    cum += x;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
  }
  return dd;
}

function pPass(r: number[]) {
  const base = {
    balance: 100000,
    acctSize: 100000,
    targetPct: 10,
    maxLossPct: 10,
    safetyUsd: 150,
    kCush: 0.25,
    capPct: 0.022,
    lotStep: 0.01,
    tradesPerYear: 1,
    horizon: 200,
    paths: 5000,
    block: 5,
    seed: 20261117,
    keep: 0,
  };
  const m = meanOf(r);
  const run = (shift: number) => simulateChallenge({ ...base, samples: r.map((x) => ({ r: x - shift, rpl: 1000 })) });
  const a = run(0);
  const z = run(m);
  return { pass: a.pPass, dead: a.pDead, pass0: z.pPass, dead0: z.pDead };
}

function years(specs: SymbolSpec[], all: Record<string, Bar[]>, from: number) {
  // Kalenderår med data, summeret over par (par-år), fra bar `from`
  return specs.reduce((s, sp) => {
    const b = all[sp.sym];
    return s + (Date.parse(b[b.length - 1].d) - Date.parse(b[Math.min(from, b.length - 1)].d)) / 31557600000;
  }, 0);
}

function summarize(name: string, tr: T[], pairYears: number) {
  const r = sortT(tr).map((t) => t.r);
  const s = rStatsCI(r)!;
  return { name, ...s, perPairYear: r.length / pairYears, maxDD: maxDD(r), ...pPass(r) };
}

function welchOneSided(a: number[], b: number[]) {
  const v = (x: number[]) => {
    const m = meanOf(x);
    return x.reduce((s, y) => s + (y - m) ** 2, 0) / (x.length - 1);
  };
  const d = meanOf(a) - meanOf(b);
  const se = Math.sqrt(v(a) / a.length + v(b) / b.length);
  return { d, t: d / se, p: 1 - normCdf(d / se) };
}

function holm(ps: number[]) {
  const idx = ps.map((p, i) => [p, i] as const).sort((x, y) => x[0] - y[0]);
  const adj = new Array(ps.length).fill(0);
  let run = 0;
  idx.forEach(([p, i], k) => {
    run = Math.max(run, Math.min(1, (ps.length - k) * p));
    adj[i] = run;
  });
  return adj;
}

function segment(label: string, specs: SymbolSpec[], all: Record<string, Bar[]>, c1: T[], seeds: number) {
  const pr = specs.map((sp) => ({ sp, bars: all[sp.sym], ...c1Rules(sp, all[sp.sym]) }));
  const nC1 = new Map<string, number>();
  for (const t of c1) nC1.set(t.sym, (nC1.get(t.sym) ?? 0) + 1);

  const B = pr.flatMap(({ sp, bars }) => {
    const x = smaCross(bars);
    return simulate(sp, bars, x.entry, x.exit, WARM, true);
  });
  const C = pr.flatMap(({ sp, bars }) => {
    const x = donchian(bars);
    return simulate(sp, bars, x.entry, x.exit, WARM);
  });

  const randMeans: number[] = [];
  let firstSeed: T[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const u = mulberry32(seed);
    const tr = pr.flatMap(({ sp, bars, exit, flat }) => {
      const q = (nC1.get(sp.sym) ?? 0) / flat;
      return simulate(sp, bars, () => (u() < q ? (u() < 0.5 ? 1 : -1) : 0), exit, WARM);
    });
    if (seed === 1) firstSeed = tr;
    randMeans.push(meanOf(tr.map((t) => t.r)));
  }
  const c1m = meanOf(c1.map((t) => t.r));
  const sortedRand = [...randMeans].sort((a, b) => a - b);
  const q = (f: number) => sortedRand[Math.floor(f * (sortedRand.length - 1))];
  const ge = randMeans.filter((m) => m >= c1m).length;
  const pctile = randMeans.filter((m) => m < c1m).length / randMeans.length;

  for (const [nm, X] of [["C1", c1], ["B", B], ["C", C], ["A1", firstSeed]] as const) {
    const st = X.filter((t) => t.reason === "stop");
    const ex = X.filter((t) => t.reason === "exit");
    const w = X.filter((t) => t.r > 0);
    console.log(`  diag ${label.slice(0, 5)} ${nm}: stop ${st.length} (E ${meanOf(st.map((t) => t.r)).toFixed(3)}) · exit ${ex.length} (E ${meanOf(ex.map((t) => t.r)).toFixed(3)}) · gns. vinder ${meanOf(w.map((t) => t.r)).toFixed(2)}R · gns. hold ${meanOf(X.map((t) => t.hold)).toFixed(1)} bars · long ${X.filter((t) => t.side > 0).length}`);
  }
  const pyC1 = years(specs, all, 121);
  const pyB = years(specs, all, WARM);
  const rows = [
    summarize("C1", c1, pyC1),
    summarize("A tilfældig (seed 1)", firstSeed, pyB),
    summarize("B SMA 50/200", B, pyB),
    summarize("C Donchian 20/10", C, pyB),
  ];
  const c1r = c1.map((t) => t.r);
  const pA = (1 + ge) / (seeds + 1);
  const wB = welchOneSided(c1r, B.map((t) => t.r));
  const wC = welchOneSided(c1r, C.map((t) => t.r));
  const adj = holm([pA, wB.p, wC.p]);
  return {
    label,
    rows,
    random: { seeds, median: q(0.5), p05: q(0.05), p95: q(0.95), meanN: firstSeed.length, c1Percentile: pctile, pEmp: pA },
    tests: {
      A: { p: pA, holm: adj[0] },
      B: { ...wB, holm: adj[1] },
      C: { ...wC, holm: adj[2] },
    },
  };
}

// ── C1-handler og simulator-tjek ────────────────────────────────────────────
const OOS_SPECS = [...HOLDOUT_SYMBOLS, ...FRESH_SYMBOLS];
const OOS_ALL = { ...loadBars("bars-holdout.json"), ...loadBars("bars-fresh.json") };
const TR_ALL = loadBars("bars.json");
const c1Of = (specs: SymbolSpec[], all: Record<string, Bar[]>): T[] =>
  specs.flatMap((s) => tradesFor(s, all[s.sym], COSTS, {}).map((t) => ({ sym: t.sym, side: t.side, exitDate: t.exitDate, r: t.r, reason: (t.reason === "stop" ? "stop" : "exit") as "stop" | "exit", hold: t.bars })));
const c1Oos = c1Of(OOS_SPECS, OOS_ALL);
const c1Tr = c1Of(SYMBOLS, TR_ALL);
const check = OOS_SPECS.flatMap((sp) => {
  const x = c1Rules(sp, OOS_ALL[sp.sym]);
  return simulate(sp, OOS_ALL[sp.sym], x.entry, x.exit, 0);
});
const a1 = sortT(check).map((t) => t.r.toFixed(8)).join();
const a2 = sortT(c1Oos).map((t) => t.r.toFixed(8)).join();
if (a1 !== a2 || c1Oos.length !== 294) throw new Error(`simulatoren genskaber ikke C1: n ${check.length} vs ${c1Oos.length}`);
console.log(`simulator-tjek OK: n ${check.length}, E[R] ${meanOf(check.map((t) => t.r)).toFixed(5)}`);

const SEEDS = 1000;
const oos = segment("OOS (hold-out + friske, 18 par)", OOS_SPECS, OOS_ALL, c1Oos, SEEDS);
const train = segment("Træning (10 par, sekundært)", SYMBOLS, TR_ALL, c1Tr, SEEDS);

const f = (x: number, d = 3) => (x >= 0 ? "+" : "") + x.toFixed(d);
for (const s of [oos, train]) {
  console.log(`\n== ${s.label} ==`);
  console.log("strategi              n    /parår  E[R] ± SE         95%-int            t      win% [95%]       PF [95%]           maxDD   P(pass)  P(pass|E=0)");
  for (const r of s.rows)
    console.log(
      `${r.name.padEnd(20)} ${String(r.n).padStart(5)}  ${r.perPairYear.toFixed(1).padStart(5)}  ${f(r.expR)} ± ${r.expSe.toFixed(3)}  [${f(r.expCI[0])}, ${f(r.expCI[1])}]  ${r.t.toFixed(2).padStart(5)}  ${(r.win * 100).toFixed(1)} [${(r.winCI[0] * 100).toFixed(0)}–${(r.winCI[1] * 100).toFixed(0)}]  ${r.pf.toFixed(2)} [${r.pfCI?.[0].toFixed(2)}–${r.pfCI?.[1].toFixed(2)}]  ${r.maxDD.toFixed(1).padStart(6)}R  ${(r.pass * 100).toFixed(1).padStart(5)}%  ${(r.pass0 * 100).toFixed(1).padStart(5)}%`,
    );
  const R = s.random;
  console.log(`tilfældig entry, ${R.seeds} seeds: median ${f(R.median)}  5–95 % [${f(R.p05)}, ${f(R.p95)}]  ~n ${R.meanN}  C1-percentil ${(R.c1Percentile * 100).toFixed(1)} %  p ${R.pEmp.toFixed(3)}`);
  console.log(`tests (ensidet, C1 > benchmark): A p ${s.tests.A.p.toFixed(3)} (Holm ${s.tests.A.holm.toFixed(3)}) · B d ${f(s.tests.B.d)} t ${s.tests.B.t.toFixed(2)} p ${s.tests.B.p.toFixed(3)} (Holm ${s.tests.B.holm.toFixed(3)}) · C d ${f(s.tests.C.d)} t ${s.tests.C.t.toFixed(2)} p ${s.tests.C.p.toFixed(3)} (Holm ${s.tests.C.holm.toFixed(3)})`);
}

writeFileSync(
  join(ROOT, "research", "results-benchmark.json"),
  JSON.stringify({ preregistrationSha256: sealed, generated: new Date().toISOString(), oos, train }, null, 2),
);

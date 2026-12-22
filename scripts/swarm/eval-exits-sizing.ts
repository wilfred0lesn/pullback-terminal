// Swarm worker 3 · leak-free IS/OOS evaluation of exits, slots and sizing for the C1 signal.
// Run:  npx tsx scripts/swarm/eval-exits-sizing.ts        (writes research/swarm-exits-sizing.json)
//
// Everything below (splits, candidates, selection score, adoption rule) was fixed before the first run.
//  IS      20 live pairs, bars cut at 2020-12-31, entries from 2014-01-01. Only this set may pick a winner.
//  OOS     20 live pairs, entries from 2021-01-01 (earlier bars are used for indicator warm-up only).
//  FRESH   8 pairs that were never used to choose anything, entries from 2021-01-01.
//  ALL28   both together: 28 pairs competing for the same slot(s), entries from 2021-01-01.
import { fork, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { DEFAULT_ACCOUNT, DEFAULT_PARAMS, FRESH_SYMBOLS, HOLDOUT_SYMBOLS, LIVE_SYMBOLS, stressHeatUsd, SYMBOLS, type EngineParams, type SymbolSpec } from "../../src/lib/config";
import { runEngine, type Bar, type Trade } from "../../src/lib/quant/engine";
import { simulatePortfolio } from "../../src/lib/research/portfolio";
import { buildStream, rng, runExits, simulate, type ExitOpts, type PathTrade, type SimCfg, type SimOut, type Stream } from "./exits-lib";

const ROOT = join(import.meta.dirname, "../..");
const json = (f: string) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));
type Bars = Record<string, Bar[]>;
const load = (f: string): Bars => json(`.data/${f}`);
const LIVE = load("bars-20live.json");
const FRESH = load("bars-fresh.json");
const ALLB: Bars = { ...LIVE, ...FRESH };
const COST: Record<string, number> = {
  ...json("research/protocol.json").costs.spreadCommissionPipsPerSide,
  ...json("research/protocol-round3.json").costs.spreadCommissionPipsPerSide,
};
const params = (over: Partial<EngineParams> = {}) => (sym: string): EngineParams => ({
  ...DEFAULT_PARAMS, costPips: COST[sym], swapPipsPerNight: 0.5, stopSlipPips: 0.5, btStart: "2000-01-01", ...over,
});

// ── USD conversion ──────────────────────────────────────────────────────────
const usdCache = new Map<string, number>();
const QUOTE = Object.fromEntries([...LIVE_SYMBOLS, ...FRESH_SYMBOLS].map((s) => [s.sym, s.quote]));
function closeAt(sym: string, d: string): number {
  const b = LIVE[sym];
  let lo = 0, hi = b.length - 1, a = 0;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (b[m].d <= d) { a = m; lo = m + 1; } else hi = m - 1;
  }
  return b[a].c;
}
function usd(sym: string, d: string): number {
  const q = QUOTE[sym];
  if (q === "USD") return 1;
  const key = q + d;
  let v = usdCache.get(key);
  if (v === undefined) {
    v = q === "JPY" || q === "CHF" || q === "CAD" ? 1 / closeAt(`USD${q}`, d) : closeAt(`${q}USD`, d);
    usdCache.set(key, v);
  }
  return v;
}

// ── Candidates ──────────────────────────────────────────────────────────────
interface Cand { id: string; fam: "E0" | "E1" | "E2" | "E3" | "E4"; name: string; over?: Partial<EngineParams>; x?: ExitOpts; cfg?: Partial<SimCfg>; ref?: string }
const HEAT = stressHeatUsd(100000, 5) / 100000; // 2.2045 %
const BASE: SimCfg = { acct: 100000, kCush: DEFAULT_ACCOUNT.kCush, capPct: DEFAULT_ACCOUNT.capPct, maxOpen: DEFAULT_ACCOUNT.maxOpen, ccy: "direction", heat: HEAT, phases: [10, 5] };
const CANDS: Cand[] = [
  { id: "E0", fam: "E0", name: "Baseline: C1, SMA7, 10 bars, 25%/2.2%, 1 slot" },
  ...[5, 7, 8, 12].map((m): Cand => ({ id: `E1-T${m}`, fam: "E1", name: `Time stop ${m} bars`, over: { maxBars: m } })),
  ...[4, 5].map((m): Cand => ({ id: `E2-X${m}`, fam: "E2", name: `Exit SMA${m}`, over: { exitLen: m } })),
  { id: "E2-X9", fam: "E2", name: "Exit SMA9 (round 3's C2)", over: { exitLen: 9 }, ref: "already tested and rejected in round 3" },
  ...[1, 1.5, 2, 2.5].map((r): Cand => ({ id: `E2-TP${r}`, fam: "E2", name: `Take-profit ${r}R`, x: { tpR: r } })),
  { id: "E2-P50BE", fam: "E2", name: "50% at 1R + breakeven", x: { partial: { atR: 1, frac: 0.5, be: true } } },
  { id: "E2-P50", fam: "E2", name: "50% at 1R, stop unchanged", x: { partial: { atR: 1, frac: 0.5, be: false } } },
  ...[1, 2].map((k): Cand => ({ id: `E2-TR${k}`, fam: "E2", name: `Trail ${k} ATR after +1R`, x: { trail: { afterR: 1, atrMult: k } } })),
  { id: "E3-2x1.1", fam: "E3", name: "2 slots x 1.1%, strict ccy, heat 2.2%", cfg: { maxOpen: 2, ccy: "strict", capPct: 0.011 } },
  { id: "E3-2x1.5h", fam: "E3", name: "2 slots, 1.5% then rest, strict, heat 2.2%", cfg: { maxOpen: 2, ccy: "strict", capPct: 0.015 } },
  { id: "E3-3x0.73", fam: "E3", name: "3 slots x 0.73%, strict ccy, heat 2.2%", cfg: { maxOpen: 3, ccy: "strict", capPct: HEAT / 3 } },
  { id: "E3-2x1.1dir", fam: "E3", name: "2 slots x 1.1%, direction rule, heat 2.2%", cfg: { maxOpen: 2, capPct: 0.011 } },
  { id: "E3-2x1.5", fam: "E3", name: "2 slots x 1.5%, strict ccy, heat 3.0%", cfg: { maxOpen: 2, ccy: "strict", capPct: 0.015, heat: 0.03 } },
  { id: "E3-2x2.2", fam: "E3", name: "2 slots x 2.2%, strict ccy, heat 4.4%", cfg: { maxOpen: 2, ccy: "strict", heat: 0.044 } },
  ...[0.2, 1 / 3, 0.4, 0.45, 0.67].map((k): Cand => ({ id: `E4-k${Math.round(k * 100)}`, fam: "E4", name: `${Math.round(k * 100)}% of buffer, cap 2.2%`, cfg: { kCush: k } })),
  ...[0.015, 0.018, 0.02].map((c): Cand => ({ id: `E4-c${(c * 100).toFixed(1)}`, fam: "E4", name: `25% of buffer, cap ${(c * 100).toFixed(1)}%`, cfg: { capPct: c } })),
  { id: "E4-exact", fam: "E4", name: "Exact per-trade gap ceiling, 25% of buffer", cfg: { exactGapCap: true } },
  { id: "E4-exact33", fam: "E4", name: "Exact per-trade gap ceiling, 33% of buffer", cfg: { exactGapCap: true, kCush: 1 / 3 } },
  { id: "E4-exact40", fam: "E4", name: "Exact per-trade gap ceiling, 40% of buffer", cfg: { exactGapCap: true, kCush: 0.4 } },
  { id: "E4-need1", fam: "E4", name: "Risk never above 1.0 x USD to target", cfg: { needMult: 1 } },
  { id: "E4-need0.5", fam: "E4", name: "Risk never above 0.5 x USD to target", cfg: { needMult: 0.5 } },
  { id: "E4-c2.5", fam: "E4", name: "25% of buffer, cap 2.5%, no gap guard", cfg: { capPct: 0.025, heat: undefined } },
  { id: "E4-fast", fam: "E4", name: "App's 'fast' phase rule: 33%, cap 3%, no gap guard", cfg: { capPct: 0.03, kCush: 1 / 3, heat: undefined } },
];

// ── Datasets ────────────────────────────────────────────────────────────────
interface DS { id: string; specs: SymbolSpec[]; bars: Bars; from: string; end: string; lastStart: string; cal: string[]; i0: number }
const HORIZON = 730;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
function dataset(id: string, specs: SymbolSpec[], from: string, end: string): DS {
  const bars = Object.fromEntries(specs.map((s) => [s.sym, ALLB[s.sym].filter((b) => b.d <= end)]));
  const cal = [...new Set(Object.values(bars).flatMap((b) => b.map((x) => x.d)))].sort();
  return { id, specs, bars, from, end, lastStart: addDays(end, -HORIZON), cal, i0: cal.findIndex((d) => d >= from) };
}
const DSETS = [
  dataset("IS", LIVE_SYMBOLS, "2014-01-01", "2020-12-31"),
  dataset("OOS", LIVE_SYMBOLS, "2021-01-01", "2026-12-02"),
  dataset("FRESH", FRESH_SYMBOLS, "2021-01-01", "2026-11-13"),
  dataset("ALL28", [...LIVE_SYMBOLS, ...FRESH_SYMBOLS], "2021-01-01", "2026-11-13"),
];
const streamCache = new Map<string, Stream>();
function stream(ds: DS, c: Cand): Stream {
  const key = JSON.stringify([ds.id, c.over ?? {}, c.x ?? {}]);
  let s = streamCache.get(key);
  if (!s) {
    const P = params(c.over);
    const tr = ds.specs.flatMap((q) => runExits(q.sym, ds.bars[q.sym], q.pip, P(q.sym), c.x)).filter((t) => t.entryDate >= ds.from);
    s = buildStream(ds.cal, ds.specs, ds.bars, tr, usd, P);
    streamCache.set(key, s);
  }
  return s;
}

// ── Statistics ──────────────────────────────────────────────────────────────
const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
const quant = (x: number[], q: number) => { const s = [...x].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const rd = (x: number, d = 4) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
function tradeStats(rs: number[], bars: number[]) {
  const m = mean(rs);
  const sd = Math.sqrt(sum(rs.map((r) => (r - m) ** 2)) / (rs.length - 1));
  return {
    n: rs.length, expR: rd(m), t: rd(m / (sd / Math.sqrt(rs.length)), 2), win: rd(rs.filter((r) => r > 0).length / rs.length, 3),
    pf: rd(sum(rs.filter((r) => r > 0)) / -sum(rs.filter((r) => r <= 0)), 2), avgBars: rd(mean(bars), 2), rPerBarHeld: rd(sum(rs) / sum(bars)), worstR: rd(Math.min(...rs), 2),
  };
}
const yearsOf = (ds: DS) => (Date.parse(ds.end) - Date.parse(ds.from)) / 31557600000;

/** Uninterrupted fixed-size run: what goes through the slot(s), with no targets or resets. */
function flat(ds: DS, c: Cand) {
  const cfg = { ...BASE, ...c.cfg, flat: true, phases: [1e9] };
  return simulate(stream(ds, c), range(ds.i0, ds.cal.length), cfg, undefined, true);
}
interface Attempt { p1Days: number; fundedDays: number; p1Trades: number; end: string; out: SimOut }
function attempt(st: Stream, days: ArrayLike<number>, cfg: SimCfg, dayNo: (step: number) => number, prio?: (p: PathTrade) => number): Attempt {
  const out = simulate(st, days, cfg, prio);
  const [a, b] = out.phases;
  const bad = out.phases.find((p) => p.end !== "pass");
  return {
    p1Days: a.end === "pass" ? dayNo(a.endStep) : Infinity, fundedDays: bad || out.phases.length < cfg.phases.length ? Infinity : dayNo((b ?? a).endStep),
    p1Trades: a.end === "pass" ? a.trades : NaN, end: bad ? bad.end : "pass", out,
  };
}
function summarize(A: Attempt[], cap: number) {
  const n = A.length;
  const share = (f: (a: Attempt) => boolean) => rd(A.filter(f).length / n);
  const med = (x: number[]) => { const v = quant(x, 0.5); return Number.isFinite(v) ? Math.round(v) : null; };
  const passed = A.filter((a) => a.p1Days <= cap);
  return {
    n, p1_1y: share((a) => a.p1Days <= 365), p1: share((a) => a.p1Days <= cap), funded: share((a) => a.fundedDays <= cap),
    /** Median over ALL starts; null = under half passed inside the horizon */
    medDaysP1: med(A.map((a) => a.p1Days)), medDaysFunded: med(A.map((a) => a.fundedDays)),
    medDaysP1IfPassed: med(passed.map((a) => a.p1Days)), medTradesP1IfPassed: med(passed.map((a) => a.p1Trades)),
    /** Mean days to pass phase 1, non-passers counted at the horizon */
    rmstP1: rd(mean(A.map((a) => Math.min(a.p1Days, cap))), 0),
    rmstFunded: rd(mean(A.map((a) => Math.min(a.fundedDays, cap))), 0),
    breachDaily: share((a) => a.end === "daily"), breachTotal: share((a) => a.end === "maxloss"), dead: share((a) => a.end === "dead"),
    bufferThird: share((a) => a.out.minBuffer < 1 / 3),
    maxDayDD: rd(Math.max(...A.map((a) => a.out.maxDayDD)), 2), maxTotalDD: rd(Math.max(...A.map((a) => a.out.maxTotalDD)), 2), maxPeakDD: rd(Math.max(...A.map((a) => a.out.maxPeakDD)), 2),
    gapDay: rd(Math.max(...A.map((a) => a.out.gapDay)), 3), gapBreachDays: sum(A.map((a) => a.out.gapBreachDays)),
    under4EntryDays: share((a) => a.out.phases.some((p) => p.end === "pass" && p.entryDays < 4)),
  };
}
/** A fresh attempt starting every week, two full years of follow-up, real order of events. */
function rolling(ds: DS, c: Cand, extra: Partial<SimCfg> = {}, prio?: (p: PathTrade) => number) {
  const st = stream(ds, c);
  const A: Attempt[] = [];
  let i = ds.i0;
  for (let d = ds.cal[i]; d <= ds.lastStart; d = addDays(d, 7)) {
    while (ds.cal[i] < d) i++;
    let j = i;
    while (j < ds.cal.length && st.dn[j] - st.dn[i] <= HORIZON) j++;
    A.push(attempt(st, range(i, j), { ...BASE, ...c.cfg, ...extra }, (s) => st.dn[i + s] - st.dn[i], prio));
  }
  return summarize(A, HORIZON);
}
// Monte Carlo: resample 60-day blocks of the market calendar. All pairs stay together, open trades run on along
// their own path across a seam, and every candidate sees the same block sequence (common random numbers).
const MC_PATHS = Number(process.env.MC_PATHS ?? 3000);
const MC_DAYS = 1095;
const BLOCK = 60;
const pathCache = new Map<string, Int32Array[]>();
function mcPaths(ds: DS): Int32Array[] {
  let P = pathCache.get(ds.id);
  if (!P) {
    const r = rng(20261222);
    const n = ds.cal.length - ds.i0;
    const L = Math.round((MC_DAYS / 365.25) * (n / yearsOf(ds)));
    P = Array.from({ length: MC_PATHS }, () => {
      const v = new Int32Array(L);
      let src = 0;
      for (let k = 0; k < L; k++) {
        if (k % BLOCK === 0) src = Math.floor(r() * n);
        v[k] = ds.i0 + ((src + (k % BLOCK)) % n);
      }
      return v;
    });
    pathCache.set(ds.id, P);
  }
  return P;
}
function monteCarlo(ds: DS, c: Cand, extra: Partial<SimCfg> = {}) {
  const st = stream(ds, c);
  const perDay = (365.25 * yearsOf(ds)) / (ds.cal.length - ds.i0);
  return summarize(mcPaths(ds).map((p) => attempt(st, p, { ...BASE, ...c.cfg, ...extra }, (s) => Math.round((s + 1) * perDay))), MC_DAYS);
}
/** Paired quarterly block bootstrap of the difference in fixed-size return per year, 95 % CI. */
function velocityCI(ds: DS, a: SimOut, b: SimOut) {
  const q = (d: string) => (Number(d.slice(0, 4)) - 2000) * 4 + Math.floor((Number(d.slice(5, 7)) - 1) / 3);
  const q0 = q(ds.from), Q = q(ds.end) - q0 + 1;
  const diff = new Array(Q).fill(0);
  for (const t of a.taken) diff[q(ds.cal[t.day]) - q0] += t.p.t.r * t.riskPct;
  for (const t of b.taken) diff[q(ds.cal[t.day]) - q0] -= t.p.t.r * t.riskPct;
  const r = rng(11);
  const y = yearsOf(ds);
  const B = Array.from({ length: 5000 }, () => { let s = 0; for (let k = 0; k < Q; k++) s += diff[Math.floor(r() * Q)]; return s / y; });
  return { diffPctPerYear: rd(sum(diff) / y, 2), lo: rd(quant(B, 0.025), 2), hi: rd(quant(B, 0.975), 2), pOneSided: rd(B.filter((x) => x <= 0).length / B.length, 3) };
}

// ── Self-checks: abort rather than report numbers from a simulator that drifted ─────────────────────────────
function selfCheck() {
  const specs = [...LIVE_SYMBOLS, ...FRESH_SYMBOLS];
  let nT = 0;
  for (const over of [{}, { maxBars: 5 }, { exitLen: 4 }])
    for (const s of specs) {
      const p = params(over)(s.sym);
      const a = runEngine(s.sym, ALLB[s.sym], s.pip, p).trades;
      const b = runExits(s.sym, ALLB[s.sym], s.pip, p);
      if (a.length !== b.length) throw new Error(`parity ${s.sym}: ${a.length} vs ${b.length} trades`);
      a.forEach((t, i) => {
        const u = b[i];
        if (t.entryDate !== u.entryDate || t.exitDate !== u.exitDate || t.reason !== u.reason || t.bars !== u.bars || Math.abs(t.r - u.r) > 1e-9) throw new Error(`parity ${s.sym} trade ${i}`);
      });
      nT += a.length;
    }
  // Truncating the data at the IS boundary must not change any trade that was already closed.
  for (const s of LIVE_SYMBOLS) {
    const p = params()(s.sym);
    const cut = runExits(s.sym, ALLB[s.sym].filter((b) => b.d <= "2020-12-31"), s.pip, p);
    const full = runExits(s.sym, ALLB[s.sym], s.pip, p);
    cut.forEach((t, i) => { if (t.r !== full[i].r || t.entryDate !== full[i].entryDate) throw new Error(`look-ahead ${s.sym}`); });
  }
  // The new simulator in legacy mode against simulatePortfolio(), over monthly starts and several risk rules.
  const ds = DSETS[1];
  const P = params();
  const tr = ds.specs.flatMap((q) => runExits(q.sym, ds.bars[q.sym], q.pip, P(q.sym))).filter((t) => t.entryDate >= ds.from);
  const st = buildStream(ds.cal, ds.specs, ds.bars, tr, usd, P, { legacy: true });
  const pairs = Object.fromEntries(ds.specs.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
  const costR = (t: Trade) => (2 * COST[t.sym] * ds.specs.find((s) => s.sym === t.sym)!.pip) / t.dist;
  let nS = 0;
  for (const cfg of [{}, { capPct: 0.05, kCush: 0.9, heat: undefined, gapR: 1 }, { maxOpen: 3, capPct: 0.03, heat: undefined }] as Partial<SimCfg>[])
    for (let m = 0; m < 48; m += 3) {
      const start = `${2021 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
      const i0 = ds.cal.findIndex((d) => d >= start);
      const c = { ...BASE, ...cfg };
      const a = simulate(st, range(i0, ds.cal.length), { ...c, legacy: true });
      const b = simulatePortfolio(tr.filter((t) => t.entryDate >= start) as unknown as Trade[], Object.fromEntries(Object.entries(ds.bars).map(([s, l]) => [s, l.filter((x) => x.d >= start)])), pairs, usd, {
        acctSize: c.acct, kCush: c.kCush, capPct: c.capPct, safetyPct: 0.0015, maxOpen: c.maxOpen, currencyRule: true, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5,
        phases: [10, 5], passTpBufPct: 0.0005, dayLossBase: "balance", gapAwareSizing: true, gapStressR: c.gapR, heatCapPct: c.heat, priority: costR,
      });
      const map = { pass: "pass", daily: "fail-daily", maxloss: "fail-maxloss", dead: "dead", open: "" };
      a.phases.forEach((p, i) => {
        const q = b.challenges[i];
        const mine = p.end === "open" ? undefined : ds.cal[i0 + p.endStep];
        if (mine !== q?.end || (q && map[p.end] !== q.result)) throw new Error(`simulator parity ${start} phase ${i + 1}: ${p.end} ${mine} vs ${q?.result} ${q?.end}`);
      });
      nS++;
    }
  console.log(`self-check ok: ${nT} trades match runEngine, ${nS} starts match simulatePortfolio, IS cut leaks nothing\n`);
  return { engineTradesMatched: nT, simulatorStartsMatched: nS };
}

// ── Run ─────────────────────────────────────────────────────────────────────
// Every number is an independent job, so jobs run in parallel processes; seeds are fixed, so the split cannot change results.
type Fam = "E1" | "E2" | "E3" | "E4";
type Picks = Record<Fam, string>;
type Job = { kind: "row" | "order" | "mc"; id: string; ds: string; extra?: Partial<SimCfg>; picks?: Picks };
const by = (id: string) => CANDS.find((c) => c.id === id)!;
/** Combination of the IS winners, judged OOS */
const makeCombo = (p: Picks): Cand => ({
  id: "COMBO", fam: "E4", name: `IS winners combined: ${Object.values(p).join(" + ")}`,
  over: { ...by(p.E1).over, ...by(p.E2).over }, x: by(p.E2).x, cfg: { ...by(p.E3).cfg, ...by(p.E4).cfg },
});
const ORDERS = 20;
function runJob(j: Job): unknown {
  const c = j.id === "COMBO" ? makeCombo(j.picks!) : by(j.id);
  const ds = DSETS.find((d) => d.id === j.ds)!;
  if (j.kind === "row") return evalOne(ds, c);
  if (j.kind === "mc") return monteCarlo(ds, c, j.extra);
  return range(0, ORDERS).map((k) => rolling(ds, c, {}, (p) => {
    let h = 2166136261 ^ k;
    for (const ch of p.t.sym + p.t.signalDate) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return rng(h)();
  }).rmstP1!);
}
const pool: ChildProcess[] = [];
function runAll(jobs: Job[]): Promise<unknown[]> {
  const res: unknown[] = new Array(jobs.length);
  let next = 0;
  let left = jobs.length;
  return new Promise((ok, fail) => {
    for (const w of pool) {
      const give = () => { if (next < jobs.length) { const i = next++; w.send({ i, job: jobs[i] }); } };
      w.removeAllListeners();
      w.on("message", (m: { i: number; out: unknown }) => { res[m.i] = m.out; if (--left === 0) ok(res); else give(); });
      w.on("exit", (code) => fail(new Error(`worker stopped early (${code})`)));
      give();
    }
  });
}
type Row = ReturnType<typeof evalOne>;
const flats = new Map<string, SimOut>();
function evalOne(ds: DS, c: Cand) {
  const st = stream(ds, c);
  const f = flat(ds, c);
  if (!flats.has(ds.id)) flats.set(ds.id, flat(ds, by("E0")));
  const y = yearsOf(ds);
  const reasons: Record<string, number> = {};
  for (const p of st.all) reasons[p.t.reason] = (reasons[p.t.reason] ?? 0) + 1;
  const sub = (specs: SymbolSpec[]) => { const l = st.all.filter((p) => specs.some((s) => s.sym === p.t.sym)); return tradeStats(l.map((p) => p.t.r), l.map((p) => p.t.bars)); };
  const xR = c.id === "E0" && ds.id === "OOS" ? { core10: sub(SYMBOLS), holdout10: sub(HOLDOUT_SYMBOLS) } : undefined;
  return {
    trades: { ...tradeStats(st.all.map((p) => p.t.r), st.all.map((p) => p.t.bars)), reasons, ...xR },
    slot: {
      ...tradeStats(f.taken.map((t) => t.p.t.r), f.taken.map((t) => t.p.t.bars)), perYear: rd(f.taken.length / y, 1), rPerYear: rd(sum(f.taken.map((t) => t.p.t.r)) / y, 2),
      pctPerYear: rd(sum(f.taken.map((t) => t.p.t.r * t.riskPct)) / y, 2), busy: rd(f.posDays / (ds.cal.length - ds.i0), 3),
    },
    vsBase: velocityCI(ds, f, flats.get(ds.id)!),
    replay: rolling(ds, c), replayGap: rolling(ds, c, { gapR: 1 }),
    mc: monteCarlo(ds, c), mcGap: monteCarlo(ds, c, { gapR: 1 }),
  };
}
const rows: Record<string, Record<string, Row>> = {};

async function main() {
const t0 = Date.now();
const checks = selfCheck();
for (let i = 0; i < Math.max(1, Math.min(6, availableParallelism() - 2)); i++) pool.push(fork(import.meta.filename, ["worker"]));
// The three E4 ids were added after the first look, as a diagnostic only: they do not feed the adoption rule.
const orderIds = CANDS.filter((x) => x.fam !== "E4" || ["E4-exact", "E4-exact33", "E4-fast"].includes(x.id)).map((c) => c.id);
const jobs: Job[] = [...CANDS.flatMap((c) => DSETS.map((d): Job => ({ kind: "row", id: c.id, ds: d.id }))), ...orderIds.map((id): Job => ({ kind: "order", id, ds: "OOS" }))];
const res1 = await runAll(jobs);
const byOrder: Record<string, number[]> = {};
jobs.forEach((j, i) => { if (j.kind === "row") (rows[j.id] ??= {})[j.ds] = res1[i] as Row; else byOrder[j.id] = res1[i] as number[]; });
// Same-day signals compete for one slot; how much do results move if the pick is random? (OOS)
const orderNoise = Object.fromEntries(orderIds.map((id) => [id, {
  rmstP1: rd(mean(byOrder[id]), 0), p10: rd(quant(byOrder[id], 0.1), 0), p90: rd(quant(byOrder[id], 0.9), 0), better: byOrder[id].filter((v, k) => v < byOrder.E0[k]).length / ORDERS,
}]));

// Adoption rule, fixed before the run.
const pick = (fam: Cand["fam"]) => {
  const safeIS = CANDS.filter((c) => (c.fam === fam || c.id === "E0") && !c.ref && safeOn(c.id, "IS"));
  return safeIS.sort((a, b) => rows[a.id].IS.mc.rmstP1! - rows[b.id].IS.mc.rmstP1!)[0].id;
};
const br = (r: { breachDaily: number | null; breachTotal: number | null }) => (r.breachDaily ?? 0) + (r.breachTotal ?? 0);
function safeOn(id: string, ds: string) {
  const r = rows[id][ds];
  return br(r.replay) + br(r.replayGap) === 0 && br(r.mc) + br(r.mcGap) === 0 && r.replay.gapBreachDays + r.mc.gapBreachDays + r.mcGap.gapBreachDays === 0;
}
const verdicts = CANDS.map((c) => {
  const safe = DSETS.every((d) => safeOn(c.id, d.id));
  const d = Object.fromEntries(DSETS.map((q) => [q.id, rows[c.id][q.id].mc.rmstP1! - rows.E0[q.id].mc.rmstP1!]));
  const faster = d.IS < 0 && d.OOS < 0 && d.FRESH < 0;
  const ci = rows[c.id].OOS.vsBase;
  const sizing = c.fam === "E4";
  const verdict = c.id === "E0" ? "BASELINE" : !(d.OOS < 0) ? `REJECT (not faster OOS${safe ? "" : ", unsafe"})` : !safe ? "REJECT (unsafe)" : !faster ? "REJECT (inconsistent)" : sizing ? "FASTER, SAFE (same trades)" : (ci.lo ?? -1) > 0 ? "ADOPT" : "UNPROVEN (CI includes 0)";
  return { id: c.id, name: c.name, safe, unsafeOn: DSETS.filter((q) => !safeOn(c.id, q.id)).map((q) => q.id), deltaRmstP1: d, verdict, note: c.ref };
});
const picks = Object.fromEntries((["E1", "E2", "E3", "E4"] as const).map((f) => [f, pick(f)])) as Picks;
const combo = makeCombo(picks);

// Walk-forward: each year use the candidate with the most fixed-size return on trades CLOSED before that year
const WF = (["exits", "slots"] as const).map((kind) => {
  const cands = CANDS.filter((c) => !c.ref && (c.fam === "E0" || (kind === "exits" ? c.fam === "E1" || c.fam === "E2" : c.fam === "E3")) && safeOn(c.id, "IS"));
  const long = dataset("LONG", LIVE_SYMBOLS, "2014-01-01", "2026-12-02");
  const F = new Map(cands.map((c) => [c.id, flat(long, c).taken]));
  const val = (id: string, ok: (t: SimOut["taken"][number]) => boolean) => sum(F.get(id)!.filter(ok).map((t) => t.p.t.r * t.riskPct));
  const years = range(2017, 2027).map((Y) => {
    const best = [...cands].sort((a, b) => val(b.id, (t) => t.p.t.exitDate < `${Y}-01-01`) - val(a.id, (t) => t.p.t.exitDate < `${Y}-01-01`))[0].id;
    const inY = (t: SimOut["taken"][number]) => t.p.t.entryDate.startsWith(String(Y));
    return { year: Y, chosen: best, pct: rd(val(best, inY), 2)!, basePct: rd(val("E0", inY), 2)! };
  });
  return { kind, years, sumPct: rd(sum(years.map((y) => y.pct)), 2), sumBasePct: rd(sum(years.map((y) => y.basePct)), 2) };
});

// Edge haircut: subtract a constant cost per trade so that OOS expectancy is halved, zero, or as bad as FRESH
const meanSlot = rows.E0.OOS.slot.expR!;
const FINAL = [...new Set(["E0", picks.E4, "E4-k33", "E4-k45", "E4-exact33", "E4-exact40", "E4-k67", "E4-fast", picks.E3, "COMBO"])];
const HC: Record<string, number> = { half: meanSlot / 2, zero: meanSlot, "minus0.05": meanSlot + 0.05 };
// Recovery = the app's default account (10k, balance 9,110.65, phase 2): what does each rule do deep in a drawdown?
const REC: Partial<SimCfg> = { acct: 10000, startBalance: DEFAULT_ACCOUNT.balance, phases: [5] };
type MC = ReturnType<typeof monteCarlo>;
const jobs2: { tab: "row" | "haircut" | "recovery"; key: string; job: Job }[] = [
  ...DSETS.map((d) => ({ tab: "row" as const, key: d.id, job: { kind: "row" as const, id: "COMBO", ds: d.id, picks } })),
  ...FINAL.flatMap((id) => [
    ...Object.entries(HC).map(([key, shiftR]) => ({ tab: "haircut" as const, key, job: { kind: "mc" as const, id, ds: "OOS", picks, extra: { shiftR } } })),
    { tab: "recovery" as const, key: "mc", job: { kind: "mc" as const, id, ds: "OOS", picks, extra: REC } },
    { tab: "recovery" as const, key: "mcGap", job: { kind: "mc" as const, id, ds: "OOS", picks, extra: { ...REC, gapR: 1 } } },
  ]),
];
const res2 = await runAll(jobs2.map((x) => x.job));
const haircut: Record<string, Record<string, MC>> = {};
const recovery: Record<string, Record<string, MC>> = {};
rows.COMBO = {};
jobs2.forEach((x, i) => {
  if (x.tab === "row") rows.COMBO[x.key] = res2[i] as Row;
  else ((x.tab === "haircut" ? haircut : recovery)[x.job.id] ??= {})[x.key] = res2[i] as MC;
});
for (const w of pool) { w.removeAllListeners(); w.disconnect(); }

const reach1R = DSETS.map((ds) => {
  const st = stream(ds, CANDS[0]);
  const mfe = st.all.map((p) => Math.max(...Array.from(p.best)));
  return { ds: ds.id, share1R: rd(mfe.filter((m) => m >= 1).length / mfe.length, 3), share15R: rd(mfe.filter((m) => m >= 1.5).length / mfe.length, 3), maxWorstCostR: rd(Math.max(...st.all.map((p) => p.worstCostR)), 3),
    /** Worst realised loss as a multiple of the risk actually budgeted (gap-aware lots) */
    worstVsBudget: rd(Math.min(...st.all.map((p) => p.t.r / p.gapK)), 3),
    over020: st.all.filter((p) => p.worstCostR > 0.2).length, trades: st.all.length, over020Pairs: [...new Set(st.all.filter((p) => p.worstCostR > 0.2).map((p) => p.t.sym))] };
});

writeFileSync(join(ROOT, "research/swarm-exits-sizing.json"), JSON.stringify({
  generated: new Date().toISOString(), checks,
  setup: { base: BASE, datasets: DSETS.map((d) => ({ id: d.id, pairs: d.specs.length, from: d.from, end: d.end, lastStart: d.lastStart })), horizonDays: HORIZON, mc: { paths: MC_PATHS, blockDays: BLOCK, horizonDays: MC_DAYS }, costs: { perSidePips: COST, swapPipsPerNight: 0.5, stopSlipPips: 0.5 } },
  candidates: [...CANDS, combo], picks, verdicts, results: rows, orderNoise, walkForward: WF, haircut, recovery, reach1R,
}, null, 1) + "\n");

// ── Console ─────────────────────────────────────────────────────────────────
const pc = (x: number | null | undefined) => (x == null ? "-" : `${(100 * x).toFixed(1)}`);
const cell = (x: unknown, w: number) => String(x ?? "-").padStart(w);
for (const ds of DSETS) {
  console.log(`\n== ${ds.id}: ${ds.specs.length} pairs, ${ds.from} -> ${ds.end}, ${rows.E0[ds.id].replay.n} weekly starts, ${MC_PATHS} MC paths`);
  console.log("id".padEnd(12), " n/yr  E[R]  R/yr  %/yr  d%/yr [95% CI]        | replay P1% fund% medP1 rmst brch gap day/tot | MC P1% 1y% fund% medP1 trd rmst d.rmst brch gapbrch <1/3 dayDD totDD gapDay gapBD");
  for (const id of Object.keys(rows)) {
    const r = rows[id][ds.id];
    console.log(id.padEnd(12), cell(r.slot.perYear, 5), cell(r.slot.expR, 7), cell(r.slot.rPerYear, 5), cell(r.slot.pctPerYear, 5), `${cell(r.vsBase.diffPctPerYear, 6)} [${r.vsBase.lo}, ${r.vsBase.hi}]`.padEnd(24), "|",
      cell(pc(r.replay.p1), 5), cell(pc(r.replay.funded), 5), cell(r.replay.medDaysP1, 5), cell(r.replay.rmstP1, 4), cell(pc(br(r.replay)), 4), cell(pc(br(r.replayGap)), 4), `${r.replay.maxDayDD}/${r.replay.maxTotalDD}`.padStart(10), "|",
      cell(pc(r.mc.p1), 5), cell(pc(r.mc.p1_1y), 5), cell(pc(r.mc.funded), 5), cell(r.mc.medDaysP1, 5), cell(r.mc.medTradesP1IfPassed, 3), cell(r.mc.rmstP1, 4), cell(r.mc.rmstP1! - rows.E0[ds.id].mc.rmstP1!, 5), cell(pc(br(r.mc)), 5), cell(pc(br(r.mcGap)), 5), cell(pc(r.mc.bufferThird), 5), cell(r.mc.maxDayDD, 5), cell(r.mc.maxTotalDD, 5), cell(r.mc.gapDay, 6), cell(r.mc.gapBreachDays, 5));
  }
}
console.log("\nIS picks:", picks);
for (const v of verdicts) console.log(v.id.padEnd(12), v.verdict.padEnd(28), JSON.stringify(v.deltaRmstP1), v.note ?? "");
console.log("\norder noise (OOS replay rmst P1):", JSON.stringify(orderNoise));
console.log("\nwalk-forward:", JSON.stringify(WF, null, 0));
console.log("\nreach:", JSON.stringify(reach1R));
for (const [k, v] of Object.entries({ haircut, recovery })) { console.log(`\n${k}`); for (const [id, o] of Object.entries(v)) console.log(id.padEnd(12), Object.entries(o).map(([q, r]) => `${q}: p1 ${pc(r.p1)} fund ${pc(r.funded)} med ${r.medDaysP1 ?? "-"} rmst ${r.rmstP1} brch ${pc(br(r))} dead ${pc(r.dead)} <1/3 ${pc(r.bufferThird)} gapBD ${r.gapBreachDays}`).join(" || ")); }
console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[2] === "worker") process.on("message", (m: { i: number; job: Job }) => process.send!({ i: m.i, out: runJob(m.job) }));
else main().catch((e) => { console.error(e); for (const w of pool) w.kill(); process.exit(1); });

// Swarm worker 4 · independent FTMO simulator for the audit. Written from the FTMO rules, not from exits-lib.ts;
// scripts/swarm/audit-verify.ts cross-checks it against simulatePortfolio() and against worker 3's simulate().
import type { EngineParams, SymbolSpec } from "../../src/lib/config";
import type { Bar, Trade } from "../../src/lib/quant/engine";

export interface Costs { spreadMult: number; swap: number }
export const NOMINAL: Costs = { spreadMult: 1, swap: 0.5 };

/** One trade as R per day. Index 0 = entry day. exitKind: 1 = fills at the open of the last day, 2 = stop during the last day. */
export interface Path {
  t: Trade;
  rank: number;
  /** USD per lot at one signal stop distance, priced the day BEFORE entry */
  rpl: number;
  gapK: number;
  /** Worst cost in R the trader would plan with (nominal costs) and the worst that can really happen (scenario costs) */
  planCost: number;
  realCost: number;
  stopped: boolean;
  /** Stops only: extra loss in R if the stop had filled at the worst price of that day */
  slipMax: number;
  lo: Float64Array;
  hi: Float64Array;
  cl: Float64Array;
}
export interface Market { cal: string[]; dn: Int32Array; at: Map<string, number>; byDay: Path[][]; all: Path[] }

const wed = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 3 ? 3 : 1);
/** Longest possible hold: maxBars + 1 nights, and two extra nights for every Wednesday among them */
const maxNights = (maxBars: number) => maxBars + 1 + 2 * Math.ceil((maxBars + 1) / 5);

export function buildMarket(
  specs: SymbolSpec[], bars: Record<string, Bar[]>, trades: Trade[], usd: (s: string, d: string) => number,
  pips: Record<string, number>, p: EngineParams, real: Costs, costInMarks = true,
): Market {
  const cal = [...new Set(specs.flatMap((s) => bars[s.sym].map((b) => b.d)))].sort();
  const at = new Map(cal.map((d, i) => [d, i]));
  const spec = new Map(specs.map((s, i) => [s.sym, { ...s, i }]));
  const ix = new Map(specs.map((s) => [s.sym, new Map(bars[s.sym].map((b) => [b.d, b]))]));
  const m: Market = { cal, dn: Int32Array.from(cal, (d) => Date.parse(`${d}T00:00:00Z`) / 864e5), at, byDay: cal.map(() => []), all: [] };
  for (const t of trades) {
    const s = spec.get(t.sym)!;
    const e = at.get(t.entryDate)!;
    const n = at.get(t.exitDate)! - e + 1;
    const u0 = usd(t.sym, cal[Math.max(0, e - 1)]);
    const worst = (c: Costs) => ((2 * pips[t.sym] * c.spreadMult + 0.5 * c.spreadMult + c.swap * maxNights(p.maxBars)) * s.pip) / t.dist;
    const q: Path = {
      t, rank: (2 * pips[t.sym] * s.pip) / t.dist, rpl: t.dist * u0 * 1e5, gapK: Math.max(1, ((t.entryPx - t.stop) * t.side) / t.dist),
      planCost: worst(NOMINAL), realCost: worst(real), stopped: t.reason === "stop", slipMax: 0, lo: new Float64Array(n), hi: new Float64Array(n), cl: new Float64Array(n),
    };
    let nights = 0;
    let last = 0;
    for (let k = 0; k < n; k++) {
      const d = cal[e + k];
      const b = ix.get(t.sym)!.get(d);
      if (!b) { q.lo[k] = q.hi[k] = q.cl[k] = costInMarks ? last : 0; continue; }
      const c = costInMarks ? ((2 * pips[t.sym] * real.spreadMult + real.swap * nights) * s.pip) / t.dist : 0;
      const f = usd(t.sym, d) / u0;
      const r = (px: number) => (((px - t.entryPx) * t.side) / t.dist) * f - c;
      q.lo[k] = r(t.side > 0 ? b.l : b.h);
      q.hi[k] = r(t.side > 0 ? b.h : b.l);
      last = q.cl[k] = r(b.c);
      nights += wed(d);
      if (q.stopped && k === n - 1) q.slipMax = Math.max(0, ((t.exitPx - (t.side > 0 ? b.l : b.h)) * t.side) / t.dist);
    }
    m.byDay[e].push(q);
    m.all.push(q);
  }
  for (const l of m.byDay) l.sort((a, b) => a.rank - b.rank || spec.get(a.t.sym)!.i - spec.get(b.t.sym)!.i);
  return m;
}

export interface Rule {
  id: string;
  name: string;
  /** Share of the buffer per trade; lowK replaces it while under a third of the buffer is left (the app's "recovery") */
  k: number;
  lowK?: number;
  /** Fraction of the account, or "exact" = 4.85 % / (2 + that trade's planned worst cost) */
  cap: number | "exact";
}
export interface SimOpts { acct: number; phases: number[]; start?: number; gapR?: number; shiftR?: number; salt?: number; worstFill?: boolean; legacy?: boolean }
export type End = "pass" | "daily" | "total" | "dead" | "open";
export interface Result {
  end: End;
  p1Step: number;
  p1Trades: number;
  fundedStep: number;
  dayDD: number;
  /** Also counts losses that are booked when an exit fills at the next open; the repo's simulators leave those out */
  dayStrict: number;
  totalDD: number;
  peakDD: number;
  /** Planned event: the open trade stops with a 1R gap and the scenario's worst cost, % of account */
  gapDay: number;
}

export function plannedRisk(rule: Rule, q: Path, bal: number, acct: number): number {
  const soft = acct * 0.9 + acct * 0.0015;
  const full = acct - soft;
  const k = rule.lowK !== undefined && (bal - soft) / full < 1 / 3 ? rule.lowK : rule.k;
  const cap = rule.cap === "exact" ? 0.0485 / (2 + q.planCost) : rule.cap;
  return Math.max(0, Math.min(k * (bal - soft), cap * acct));
}
export const lotsFor = (risk: number, q: Path) => Math.floor(risk / (q.rpl * q.gapK) / 0.01 + 1e-9) / 100;

const hash = (s: string, salt: number) => { let h = 2166136261 ^ salt; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; return Math.imul(h, 2246822507) >>> 0; };

/** One attempt, one slot. `days` holds calendar indices: consecutive for the replay, resampled for the Monte Carlo. */
export function attempt(m: Market, days: ArrayLike<number>, rule: Rule, o: SimOpts): Result {
  const A = o.acct;
  const gap = o.gapR ?? 0;
  const sh = o.shiftR ?? 0;
  const res: Result = { end: "open", p1Step: Infinity, p1Trades: NaN, fundedStep: Infinity, dayDD: 0, dayStrict: 0, totalDD: 0, peakDD: 0, gapDay: 0 };
  let ph = 0;
  let bal = o.start ?? A;
  let peak = bal;
  let q: Path | null = null;
  let k = 0;
  let u = 0; // USD per R of the open trade
  let n = 0;
  let fresh = false;
  const pass = (s: number) => {
    if (ph === 0) { res.p1Step = s; res.p1Trades = n; }
    if (ph === o.phases.length - 1) { res.end = "pass"; res.fundedStep = s; return true; }
    ph++;
    fresh = true;
    return false;
  };
  for (let s = 0; s < days.length; s++) {
    if (fresh) { bal = peak = A; q = null; n = 0; fresh = false; }
    const D = days[s];
    if (!q && !m.byDay[D].length) continue;
    const goal = A * (1 + o.phases[ph] / 100);
    if (q && !q.stopped && k === q.cl.length - 1) {
      const pnl: number = (q.t.r - sh) * u;
      res.dayStrict = Math.max(res.dayStrict, (-100 * pnl) / A);
      bal += pnl;
      q = null;
      if (!o.legacy && bal >= goal) { if (pass(s)) return res; continue; }
    }
    const base = bal;
    if (!q && m.byDay[D].length) {
      const l = m.byDay[D];
      let c = l[0];
      if (o.salt !== undefined && l.length > 1) for (const x of l) if (hash(x.t.sym + x.t.signalDate, o.salt) < hash(c.t.sym + c.t.signalDate, o.salt)) c = x;
      const lots = lotsFor(plannedRisk(rule, c, bal, A), c);
      if (lots < 0.01 - 1e-12) { res.end = "dead"; return res; }
      q = c; k = 0; u = lots * c.rpl; n++;
    }
    if (!q) continue;
    res.gapDay = Math.max(res.gapDay, (100 * u * (q.gapK + 1 + q.realCost)) / A);
    let lo = 0;
    let hi = -Infinity;
    let cl = 0;
    if (q.stopped && k === q.cl.length - 1) { bal += (q.t.r - gap - (o.worstFill ? q.slipMax : 0) - sh) * u; q = null; }
    else { lo = (q.lo[k] - sh) * u; hi = (q.hi[k] - sh) * u; cl = (q.cl[k] - sh) * u; k++; }
    const low = bal + lo;
    const day = (100 * (base - low)) / A;
    res.dayDD = Math.max(res.dayDD, day);
    res.dayStrict = Math.max(res.dayStrict, day);
    res.totalDD = Math.max(res.totalDD, (100 * (A - low)) / A);
    res.peakDD = Math.max(res.peakDD, (100 * (peak - low)) / A);
    if (low <= A * 0.9) { res.end = "total"; return res; }
    if (base - low >= A * 0.05) { res.end = "daily"; return res; }
    if (bal + hi >= goal + A * 0.0005) { if (pass(s)) return res; continue; }
    peak = Math.max(peak, bal + cl);
    if (bal + cl >= goal && pass(s)) return res;
  }
  return res;
}

export function rng(seed: number) {
  let x = seed >>> 0 || 1;
  let w = 0x9e3779b9;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; w = (w + 0x9e3779b9) >>> 0; return ((x + w) >>> 0) / 4294967296; };
}
/** Stationary bootstrap (geometric blocks, mean 40 trading days) over a list of calendar indices. */
export function bootPaths(src: ArrayLike<number>, n: number, len: number, seed: number): Int32Array[] {
  const r = rng(seed);
  return Array.from({ length: n }, () => {
    const v = new Int32Array(len);
    let j = Math.floor(r() * src.length);
    for (let i = 0; i < len; i++) { v[i] = src[j]; j = r() < 1 / 40 ? Math.floor(r() * src.length) : (j + 1) % src.length; }
    return v;
  });
}

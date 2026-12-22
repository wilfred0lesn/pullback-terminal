// Swarm worker 2 · entries, signal frequency, regimes and universe expansion.
//
//   npx tsx scripts/swarm/eval-entries.ts --check   integrity checks only (prints no performance)
//   npx tsx scripts/swarm/eval-entries.ts           full run -> research/swarm-entries-universe.json
//
// The variants, windows, selection metric and DECISION rule below were committed before the first full run.
// None of the data is virgin: see `disclosures`.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_PARAMS, FRESH_SYMBOLS, HOLDOUT_SYMBOLS, LIVE_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../../src/lib/config";
import { runEngine, type Bar, type EngineResult, type ExitReason, type Trade } from "../../src/lib/quant/engine";
import { simulateChallenge } from "../../src/lib/quant/montecarlo";
import { deflatedSharpe, holm, moments, normCdf, normInv } from "../../src/lib/research/inference";
import { simulatePortfolio, type PortfolioConfig } from "../../src/lib/research/portfolio";
import { LIVE_CFG, loadBars, makeUsd, PROTO, rolling, ROOT, SEEN_SPECS, tradesFor, universe } from "../round3-lib";

// ── Fixed design ───────────────────────────────────────────────────────────
export const END = "2026-11-13";
const DAY = 86400000;
const YEAR_D = 365.25;
const WINDOWS = {
  IS: { from: "2014-01-01", to: "2020-12-31" },
  OOS: { from: "2021-01-01", to: END },
  FRESH: { from: "2020-07-01", to: END },
} as const;
const names = (l: SymbolSpec[]) => l.map((s) => s.sym);
const ALL_SPECS = [...LIVE_SYMBOLS, ...FRESH_SYMBOLS];
const CELLS = {
  core_IS: { syms: names(SYMBOLS), ...WINDOWS.IS },
  core_OOS: { syms: names(SYMBOLS), ...WINDOWS.OOS },
  holdout_OOS: { syms: names(HOLDOUT_SYMBOLS), ...WINDOWS.OOS },
  fresh8: { syms: names(FRESH_SYMBOLS), ...WINDOWS.FRESH },
  live20_OOS: { syms: names(LIVE_SYMBOLS), ...WINDOWS.OOS },
  all28_OOS: { syms: names(ALL_SPECS), ...WINDOWS.OOS },
} as const;
type CellName = keyof typeof CELLS;

type Order = "cheap" | "z" | "regime" | "list" | "freshLast";
export interface Variant {
  id: string;
  family: "H0" | "H1" | "H2" | "H3" | "H4" | "H5";
  label: string;
  params?: Partial<EngineParams>;
  /** Allowed ATR percentile range (trailing 252 bars) at the signal */
  atrPct?: [number, number];
  /** Extra OR trigger: pullback against a shorter mean */
  second?: { meanLen: number; zIn: number };
  order?: Order;
  /** Cell in which the FTMO decision is made (default live20_OOS) */
  cell?: CellName;
}
export const VARIANTS: Variant[] = [
  { id: "H0", family: "H0", label: "C1, 20 pairs, cheapest first (= live)" },
  { id: "H1", family: "H1", label: "C1, 28 pairs, cheapest first", cell: "all28_OOS" },
  { id: "H1-last", family: "H1", label: "C1, 28 pairs, fresh 8 only when nothing else signals", order: "freshLast", cell: "all28_OOS" },
  { id: "H2-1.25", family: "H2", label: "zIn 1.25", params: { zIn: 1.25 } },
  { id: "H2-1.35", family: "H2", label: "zIn 1.35", params: { zIn: 1.35 } },
  { id: "H3-r20", family: "H3", label: "regimeThr 0.20", params: { regimeThr: 0.2 } },
  { id: "H3-r25", family: "H3", label: "regimeThr 0.25", params: { regimeThr: 0.25 } },
  { id: "H3-dead", family: "H3", label: "skip ATR percentile < 25 (dead)", atrPct: [0.25, 1] },
  { id: "H3-wild", family: "H3", label: "skip ATR percentile > 90 (wild)", atrPct: [0, 0.9] },
  { id: "H3-band", family: "H3", label: "ATR percentile 25-90 only", atrPct: [0.25, 0.9] },
  { id: "H4-z", family: "H4", label: "tie-break: deepest |z|", order: "z" },
  { id: "H4-regime", family: "H4", label: "tie-break: strongest |regime|", order: "regime" },
  { id: "H4-list", family: "H4", label: "tie-break: fixed pair order", order: "list" },
  { id: "H5-m7", family: "H5", label: "meanLen 7", params: { meanLen: 7 } },
  { id: "H5-m8", family: "H5", label: "meanLen 8", params: { meanLen: 8 } },
  { id: "H5-2nd", family: "H5", label: "C1 OR (meanLen 7, z 1.25)", second: { meanLen: 7, zIn: 1.25 } },
];
/** 108 (protocol.json) + ~60 (round 3 exploration) + 23 (round 4) + this file */
const HISTORICAL_TRIALS = 108 + 60 + 23;
const DECISION = {
  selectionMetric: "R per year through ONE slot (trade frequency x mean R, ties resolved by the variant's own order)",
  confirmedOnlyIfAll: [
    "a: OOS one-slot R/yr above H0, paired month-block bootstrap one-sided p < 0.10",
    "b: P(funded <= 2y) above H0 AND Kaplan-Meier median days to funded not longer than H0",
    "c: breaches (normal and with 1R extra gap on every stop) not above H0, worst drawdown at most H0 + 1.0 pp",
    "d: all-signal mean R > 0 on the holdout 10 (OOS) and on the fresh 8 (H1: on the fresh 8)",
    "e: H2, H3, H4, H5: core IS 2014-2020 one-slot R/yr also above H0 (H1 has no pre-2020 data)",
  ],
  alpha: 0.1,
  ddSlackPp: 1.0,
};
const START_STEP_DAYS = 7;
const BOOT = 5000;
const BOOT_BLOCK_MONTHS = 3;
const RANDOM_ORDERS = 25;
const RANDOM_START_STEP_DAYS = 28;

// ── Costs ──────────────────────────────────────────────────────────────────
type CostSet = "mandate" | "sealed" | "strict";
const SEALED_FRESH = JSON.parse(readFileSync(join(ROOT, "research", "protocol-round3.json"), "utf8")).costs.spreadCommissionPipsPerSide as Record<string, number>;
/** mandate: sealed round-3 costs clamped to 1.4-1.8 · sealed: exactly round 3 · strict: the higher of the two */
export function costsFor(set: CostSet): Record<string, number> {
  const fresh = Object.fromEntries(
    names(FRESH_SYMBOLS).map((s) => {
      const c = SEALED_FRESH[s];
      return [s, set === "sealed" ? c : set === "mandate" ? Math.min(1.8, Math.max(1.4, c)) : Math.max(1.4, c)];
    }),
  );
  return { ...PROTO.costs.spreadCommissionPipsPerSide, ...fresh };
}

// ── Signals: engine copy with an entry hook ────────────────────────────────
export interface STrade extends Trade {
  zAbs: number;
  regAbs: number;
  /** Round-trip cost in R; for a fixed stopAtr this ranks exactly like spread / ATR */
  costR: number;
}

/** Share of the trailing `len` ATR values at or below today's (NaN until `min` values exist). */
export function atrPercentile(a: ArrayLike<number>, len = 252, min = 100): Float64Array {
  const out = new Float64Array(a.length).fill(NaN);
  for (let i = 0; i < a.length; i++) {
    if (Number.isNaN(a[i])) continue;
    let n = 0;
    let le = 0;
    for (let k = Math.max(0, i - len + 1); k <= i; k++) {
      if (Number.isNaN(a[k])) continue;
      n++;
      if (a[k] <= a[i]) le++;
    }
    if (n >= min) out[i] = le / n;
  }
  return out;
}

/** Same state machine and fills as runEngine(), but the entry comes from `entry(i)`. Parity is asserted in --check and in tests. */
export function simulateSignals(sym: string, bars: Bar[], pip: number, p: EngineParams, res: EngineResult, entry: (i: number) => 0 | 1 | -1): STrade[] {
  const cost = p.costPips * pip;
  const swap = (p.swapPipsPerNight ?? 0) * pip;
  const slip = (p.stopSlipPips ?? 0) * pip;
  const wed = bars.map((b) => (new Date(`${b.d}T00:00:00Z`).getUTCDay() === 3 ? 3 : 1));
  const nights = (from: number, to: number) => {
    let n = 0;
    for (let k = from; k < to; k++) n += wed[k];
    return n;
  };
  const out: STrade[] = [];
  let pos: 0 | 1 | -1 = 0;
  let sig = -1;
  let dist = NaN;
  let stop = NaN;
  let pend: { side: 1 | -1; reason: ExitReason; at: number } | null = null;
  const book = (side: 1 | -1, exit: number, last: number, px: number, reason: ExitReason) => {
    const fill = sig + 1;
    const entryPx = bars[fill].o;
    out.push({
      sym, side, signalDate: bars[sig].d, entryDate: bars[fill].d, entryPx, stop, dist, exitDate: bars[exit].d, exitPx: px, reason,
      r: ((px - entryPx) * side - 2 * cost - swap * nights(fill, exit)) / dist,
      bars: last - fill + 1, counted: true, zAbs: Math.abs(res.z[sig]), regAbs: Math.abs(res.regime[sig]), costR: (2 * cost) / dist,
    });
  };
  for (let i = 0; i < bars.length; i++) {
    let exited = false;
    if (pend) {
      book(pend.side, i, pend.at, bars[i].o, pend.reason);
      pend = null;
    }
    if (pos !== 0 && i > sig) {
      if (pos > 0 ? bars[i].l <= stop : bars[i].h >= stop) {
        book(pos, i, i, pos > 0 ? Math.min(bars[i].o, stop) - slip : Math.max(bars[i].o, stop) + slip, "stop");
        pos = 0;
      } else {
        const mean = pos > 0 ? bars[i].c > res.exitMa[i] : bars[i].c < res.exitMa[i];
        if (mean || i - (sig + 1) >= p.maxBars) {
          pend = { side: pos, reason: mean ? "mean" : "time", at: i };
          pos = 0;
          exited = true;
        }
      }
    }
    if (pos === 0 && !exited) {
      const e = entry(i);
      if (e !== 0) {
        pos = e;
        sig = i;
        dist = p.stopAtr * res.atr[i];
        stop = bars[i].c - e * dist;
      }
    }
  }
  return out;
}

export function variantTrades(spec: SymbolSpec, bars: Bar[], v: Variant, costs: Record<string, number>): STrade[] {
  const p: EngineParams = {
    ...DEFAULT_PARAMS,
    ...v.params,
    costPips: costs[spec.sym],
    swapPipsPerNight: PROTO.costs.swapPipsPerNight,
    stopSlipPips: PROTO.costs.stopSlippagePips,
    btStart: "2000-01-01",
  };
  const res = runEngine(spec.sym, bars, spec.pip, p);
  const pct = v.atrPct ? atrPercentile(res.atr) : null;
  const z2 = v.second ? runEngine(spec.sym, bars, spec.pip, { ...p, meanLen: v.second.meanLen }).z : null;
  return simulateSignals(spec.sym, bars, spec.pip, p, res, (i) => {
    const reg = res.regime[i];
    const side = reg > p.regimeThr ? 1 : reg < -p.regimeThr ? -1 : 0;
    if (side === 0) return 0;
    if (!(-side * res.z[i] > p.zIn || (z2 !== null && -side * z2[i] > v.second!.zIn))) return 0;
    // Too little history for a percentile: neutral, i.e. trade as C1
    if (pct && !Number.isNaN(pct[i]) && (pct[i] < v.atrPct![0] || pct[i] > v.atrPct![1])) return 0;
    return side;
  });
}

// ── One slot ───────────────────────────────────────────────────────────────
const SYM_INDEX = new Map(ALL_SPECS.map((s, i) => [s.sym, i]));
const FRESH_SET = new Set(names(FRESH_SYMBOLS));
type Prio = (t: STrade) => number;
export function priorityOf(o: Order = "cheap"): Prio {
  if (o === "z") return (t) => -t.zAbs;
  if (o === "regime") return (t) => -t.regAbs;
  if (o === "list") return () => 0;
  if (o === "freshLast") return (t) => t.costR + (FRESH_SET.has(t.sym) ? 1e3 : 0);
  return (t) => t.costR;
}
/** Trades one slot can take: an exit at the open frees the slot the same day, a stop the next day (as simulatePortfolio). */
export function oneSlot(trades: STrade[], prio: Prio): STrade[] {
  const l = [...trades].sort((a, b) => (a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : prio(a) - prio(b) || SYM_INDEX.get(a.sym)! - SYM_INDEX.get(b.sym)!));
  const out: STrade[] = [];
  let free = "";
  let byStop = false;
  for (const t of l) {
    if (t.entryDate < free || (byStop && t.entryDate === free)) continue;
    out.push(t);
    free = t.exitDate;
    byStop = t.reason === "stop";
  }
  return out;
}

// ── Statistics ─────────────────────────────────────────────────────────────
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
const mean = (x: number[]) => (x.length ? sum(x) / x.length : NaN);
const quant = (x: number[], q: number) => {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const dayN = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY;
const iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const yearsOf = (c: { from: string; to: string }) => (dayN(c.to) - dayN(c.from) + 1) / YEAR_D;
export function months(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > to.slice(0, 7)) return out;
    out.push(k);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
}
function monthly(tr: STrade[], ms: string[]) {
  const ix = new Map(ms.map((m, i) => [m, i]));
  const r = new Array<number>(ms.length).fill(0);
  const n = new Array<number>(ms.length).fill(0);
  for (const t of tr) {
    const i = ix.get(t.entryDate.slice(0, 7));
    if (i === undefined) continue;
    r[i] += t.r;
    n[i]++;
  }
  return { r, n };
}
function blockIdx(n: number, rand: () => number): number[] {
  const out: number[] = [];
  while (out.length < n) {
    const s = Math.floor(rand() * n);
    for (let k = 0; k < BOOT_BLOCK_MONTHS && out.length < n; k++) out.push((s + k) % n);
  }
  return out;
}
/** Deflated Sharpe with an explicit number of trials (same formula as inference.deflatedSharpe). */
export function dsrN(r: number[], trialSR: number[], N: number): number {
  const m = moments(r);
  const sr = m.mean / m.sd;
  const mu = mean(trialSR);
  const sd = Math.sqrt(sum(trialSR.map((x) => (x - mu) ** 2)) / (trialSR.length - 1));
  const g = 0.5772156649;
  const sr0 = sd * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
  return normCdf(((sr - sr0) * Math.sqrt(m.n - 1)) / Math.sqrt(1 - m.skew * sr + ((m.kurt - 1) / 4) * sr * sr));
}
function tradeBlock(tr: STrade[], cell: { from: string; to: string }) {
  const r = tr.map((t) => t.r);
  const m = moments(r);
  const yrs = yearsOf(cell);
  const gw = sum(r.filter((x) => x > 0));
  const gl = -sum(r.filter((x) => x <= 0));
  const mo = monthly(tr, months(cell.from, cell.to));
  const rand = rng(11);
  const b: number[] = [];
  for (let k = 0; k < BOOT; k++) {
    const ix = blockIdx(mo.r.length, rand);
    const n = sum(ix.map((i) => mo.n[i]));
    if (n) b.push(sum(ix.map((i) => mo.r[i])) / n);
  }
  return {
    n: r.length, perYear: r.length / yrs, meanR: m.mean, win: r.filter((x) => x > 0).length / r.length, pf: gl > 0 ? gw / gl : NaN,
    tNaive: m.t, ci90: [quant(b, 0.05), quant(b, 0.95)], srTrade: m.mean / m.sd, sharpeAnn: (m.mean / m.sd) * Math.sqrt(r.length / yrs),
  };
}
function slotBlock(slot: STrade[], cell: { from: string; to: string }) {
  const r = slot.map((t) => t.r);
  const mo = monthly(slot, months(cell.from, cell.to)).r;
  const m = moments(mo);
  const yrs = yearsOf(cell);
  return { n: r.length, perYear: r.length / yrs, meanR: mean(r), rPerYear: sum(r) / yrs, sharpeAnnMonthly: (m.mean / m.sd) * Math.sqrt(12) };
}
/** Paired bootstrap of the difference in one-slot R per year (same months, 3-month blocks). */
function pairedSlot(a: STrade[], b: STrade[], cell: { from: string; to: string }) {
  const ms = months(cell.from, cell.to);
  const x = monthly(a, ms).r;
  const y = monthly(b, ms).r;
  const d = x.map((v, i) => v - y[i]);
  const obs = mean(d) * 12;
  const rand = rng(23);
  const boot: number[] = [];
  for (let k = 0; k < BOOT; k++) boot.push(mean(blockIdx(d.length, rand).map((i) => d[i])) * 12);
  return { diffRPerYear: obs, ci90: [quant(boot, 0.05), quant(boot, 0.95)], p: boot.filter((v) => v - obs >= obs).length / BOOT };
}
/** Kaplan-Meier median. Breached attempts can never pass, so they stay at risk until the data ends. */
export function kmMedian(obs: { t: number; event: boolean }[]): number | null {
  const s = [...obs].sort((a, b) => a.t - b.t);
  let surv = 1;
  for (let i = 0; i < s.length; ) {
    const t = s[i].t;
    const risk = s.length - i;
    let ev = 0;
    for (; i < s.length && s[i].t === t; i++) if (s[i].event) ev++;
    surv *= 1 - ev / risk;
    if (surv <= 0.5) return t;
  }
  return null;
}

// ── FTMO: real trade order, one start per week ─────────────────────────────
type Data = Record<string, Bar[]>;
interface Ctx {
  bars: Data;
  usd: (s: string, d: string) => number;
  pairs: Record<string, { base: string; quote: string }>;
  cell: { from: string; to: string };
}
function makeCtx(all: Data, cell: { syms: readonly string[]; from: string; to: string }): Ctx {
  const specs = ALL_SPECS.filter((s) => cell.syms.includes(s.sym));
  return {
    bars: Object.fromEntries(specs.map((s) => [s.sym, all[s.sym].filter((b) => b.d >= cell.from && b.d <= cell.to)])),
    usd: makeUsd(specs, all),
    pairs: Object.fromEntries(specs.map((s) => [s.sym, { base: s.base, quote: s.quote }])),
    cell,
  };
}
function ftmo(ctx: Ctx, trades: STrade[], prio: Prio, cfg: PortfolioConfig, step: number, stress: boolean) {
  const end = dayN(ctx.cell.to);
  const p1: { t: number; event: boolean; pot: number }[] = [];
  const p2: { t: number; event: boolean; pot: number }[] = [];
  const nT1: number[] = [];
  const nT2: number[] = [];
  let breaches = 0;
  let breachesGap = 0;
  let dead = 0;
  let worstDay = 0;
  let worstDD = 0;
  let worstDayGap = 0;
  let worstDDGap = 0;
  const config = { ...cfg, priority: prio as PortfolioConfig["priority"] };
  let s = dayN(ctx.cell.from);
  while (new Date(s * DAY).getUTCDay() !== 1) s++;
  for (; s <= end - 365; s += step) {
    const start = iso(s);
    const tr = trades.filter((t) => t.entryDate >= start);
    const bars = Object.fromEntries(Object.entries(ctx.bars).map(([k, b]) => [k, b.filter((x) => x.d >= start)]));
    const pot = end - s;
    const own = (r: ReturnType<typeof simulatePortfolio>) => (r.challenges[0]?.result === "pass" ? r.challenges.slice(0, 2) : r.challenges.slice(0, 1));
    const broke = (c: ReturnType<typeof own>) => c.some((q) => q.result === "fail-daily" || q.result === "fail-maxloss");
    const r = simulatePortfolio(tr, bars, ctx.pairs, ctx.usd, config);
    const c = own(r);
    if (broke(c)) breaches++;
    if (c.some((q) => q.result === "dead")) dead++;
    worstDay = Math.max(worstDay, r.worstDayPct);
    worstDD = Math.max(worstDD, r.worstDrawdownPct);
    const used = (d: string) => r.takenList.filter((t) => t.entryDate <= d).length;
    const ok1 = c[0]?.result === "pass";
    const ok2 = ok1 && c[1]?.result === "pass";
    p1.push({ t: ok1 ? dayN(c[0].end) - s : pot, event: ok1, pot });
    p2.push({ t: ok2 ? dayN(c[1].end) - s : pot, event: ok2, pot });
    if (ok1) nT1.push(used(c[0].end));
    if (ok2) nT2.push(used(c[1].end));
    if (stress) {
      const x = simulatePortfolio(tr, bars, ctx.pairs, ctx.usd, { ...config, gapStressR: 1 });
      if (broke(own(x))) breachesGap++;
      worstDayGap = Math.max(worstDayGap, x.worstDayPct);
      worstDDGap = Math.max(worstDDGap, x.worstDrawdownPct);
    }
  }
  const within = (l: typeof p1, y: number) => {
    const e = l.filter((o) => o.pot >= y * YEAR_D);
    return e.length ? e.filter((o) => o.event && o.t <= y * YEAR_D).length / e.length : NaN;
  };
  const phase = (l: typeof p1, n: number[]) => ({
    pass1y: within(l, 1), pass2y: within(l, 2), kmMedianDays: kmMedian(l),
    medianDaysPassersOnly: quant(l.filter((o) => o.event).map((o) => o.t), 0.5), medianTradesPassersOnly: quant(n, 0.5),
  });
  return {
    starts: p1.length, phase1: phase(p1, nT1), funded: phase(p2, nT2), breaches, dead, worstDayPct: worstDay, worstDrawdownPct: worstDD,
    ...(stress ? { gapStress: { breaches: breachesGap, worstDayPct: worstDayGap, worstDrawdownPct: worstDDGap } } : {}),
  };
}
type Ftmo = ReturnType<typeof ftmo>;

/** Monte Carlo on one-slot trades, recentred to the all-signal mean like mcPool(): tie-break luck is not counted as edge. */
function monteCarlo(all: STrade[], slot: STrade[], usd: Ctx["usd"], cell: { from: string; to: string }, cfg: PortfolioConfig) {
  if (slot.length < 20) return null;
  const tpy = slot.length / yearsOf(cell);
  const target = mean(all.map((t) => t.r));
  const own = mean(slot.map((t) => t.r));
  const se = moments(all.map((t) => t.r)).sd / Math.sqrt(all.length);
  const run = (shift: number, targetPct: number, yrs: number) => {
    const m = simulateChallenge({
      balance: cfg.acctSize, acctSize: cfg.acctSize, targetPct, maxLossPct: cfg.maxLossPct, safetyUsd: cfg.acctSize * cfg.safetyPct, kCush: cfg.kCush,
      capPct: cfg.capPct, lotStep: cfg.lotStep, samples: slot.map((t) => ({ r: t.r + shift, rpl: t.dist * usd(t.sym, t.signalDate) * cfg.lotUnits })),
      tradesPerYear: tpy, horizon: Math.max(1, Math.round(yrs * tpy)), paths: 4000, block: 8, seed: 20261113, keep: 0,
    });
    return { pass: m.pPass, dead: m.pDead, medianTrades: m.medTradesToPass };
  };
  const d = target - own;
  const p1y = run(d, 10, 1);
  const p2y = run(d, 10, 2);
  return {
    tradesPerYear: tpy, meanR: target, phase1Within1y: p1y.pass, phase1Within2y: p2y.pass, phase1MedianTrades: p2y.medianTrades, dead2y: p2y.dead,
    phase2Within1y: run(d, 5, 1).pass, phase1Within2y_edgeMinus1se: run(d - se, 10, 2).pass, phase1Within2y_rawSlotMean: run(0, 10, 2).pass,
  };
}

// ── Evaluation ─────────────────────────────────────────────────────────────
const inCell = (tr: STrade[], c: { syms: readonly string[]; from: string; to: string }) =>
  // Purged: a trade that crosses the end of the window belongs to neither side
  tr.filter((t) => c.syms.includes(t.sym) && t.signalDate >= c.from && t.exitDate <= c.to);
const genAll = (all: Data, v: Variant, costs: Record<string, number>) => ALL_SPECS.flatMap((s) => variantTrades(s, all[s.sym], v, costs));

function evalCell(all: Data, name: CellName, tr: STrade[], v: Variant, cfg = LIVE_CFG) {
  const cell = CELLS[name];
  const ctx = makeCtx(all, cell);
  const t = inCell(tr, cell);
  const prio = priorityOf(v.order);
  const slot = oneSlot(t, prio);
  return { trades: tradeBlock(t, cell), slot: slotBlock(slot, cell), ftmo: ftmo(ctx, t, prio, cfg, START_STEP_DAYS, true), mc: monteCarlo(t, slot, ctx.usd, cell, cfg) };
}
type CellResult = ReturnType<typeof evalCell>;

function loadAll(): Data {
  const all = { ...loadBars("bars-20live.json"), ...loadBars("bars-fresh.json") };
  for (const s of ALL_SPECS) if (!all[s.sym]) throw new Error(`missing bars for ${s.sym}`);
  return all;
}
const cut = (all: Data, to: string): Data => Object.fromEntries(Object.entries(all).map(([s, b]) => [s, b.filter((x) => x.d <= to)]));

// ── Integrity checks ───────────────────────────────────────────────────────
function checks(all: Data) {
  const costs = costsFor("mandate");
  const need = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(`CHECK FAILED: ${msg}`);
    log.push(msg);
    console.log(`  ok  ${msg}`);
  };
  const log: string[] = [];
  const key = (t: Trade) => `${t.sym}|${t.side}|${t.signalDate}|${t.entryDate}|${t.exitDate}|${t.reason}|${t.bars}|${t.r.toFixed(9)}|${t.exitPx.toFixed(7)}`;

  let n = 0;
  let bad = 0;
  for (const v of VARIANTS.filter((x) => !x.atrPct && !x.second))
    for (const s of ALL_SPECS) {
      const p = { ...DEFAULT_PARAMS, ...v.params, costPips: costs[s.sym], swapPipsPerNight: PROTO.costs.swapPipsPerNight, stopSlipPips: PROTO.costs.stopSlippagePips, btStart: "2000-01-01" };
      const a = runEngine(s.sym, all[s.sym], s.pip, p).trades.map(key);
      const b = variantTrades(s, all[s.sym], v, costs).map(key);
      n += a.length;
      if (a.join() !== b.join()) bad++;
    }
  need(bad === 0, `hooked simulator equals runEngine() trade by trade (${n} trades)`);

  bad = 0;
  n = 0;
  for (const to of ["2018-03-14", "2020-12-31", "2023-07-19", "2025-05-02"]) {
    const part = cut(all, to);
    for (const v of VARIANTS)
      for (const s of ALL_SPECS) {
        if (!part[s.sym].length) continue;
        const f = (t: STrade) => `${key(t)}|${t.zAbs}|${t.regAbs}|${t.costR}`;
        const a = variantTrades(s, part[s.sym], v, costs).map(f);
        const b = variantTrades(s, all[s.sym], v, costs).filter((t) => t.exitDate <= to).map(f);
        n += a.length;
        if (a.join() !== b.join()) bad++;
      }
  }
  need(bad === 0, `no look-ahead: trades and ranking features are unchanged when all later bars are deleted (4 cut dates, ${n} trades)`);

  bad = 0;
  for (const v of VARIANTS) {
    const cell = CELLS[v.cell ?? "live20_OOS"];
    const ctx = makeCtx(all, cell);
    const t = inCell(genAll(all, v, costs), cell);
    const prio = priorityOf(v.order);
    const r = simulatePortfolio(t, ctx.bars, ctx.pairs, ctx.usd, { ...LIVE_CFG, phases: [1e6], passTpBufPct: undefined, deadOnSkip: false, maxLossPct: 99, dayLossPct: 99, heatCapPct: undefined, priority: prio as PortfolioConfig["priority"] });
    if (r.takenList.map(key).join() !== oneSlot(t, prio).map(key).join()) bad++;
  }
  need(bad === 0, "one-slot selection equals the trades simulatePortfolio() takes");

  const c = genAll(all, VARIANTS[0], costs);
  need(c.every((t) => Math.abs(t.costR - costs[t.sym] * ALL_SPECS.find((s) => s.sym === t.sym)!.pip / (t.dist / DEFAULT_PARAMS.stopAtr)) < 1e-12), "lowest spread-to-ATR ranks exactly like the live 'cheapest in R first' rule, so that H4 arm IS H0");

  const old = JSON.parse(readFileSync(join(ROOT, "research", "results-round3.json"), "utf8"));
  const to = cut(all, END);
  const sealed = costsFor("sealed");
  const f = FRESH_SYMBOLS.flatMap((s) => variantTrades(s, to[s.sym], VARIANTS[0], sealed)).map((t) => t.r);
  need(f.length === old.T1.n && Math.abs(mean(f) - old.T1.expR) < 1e-9, "reproduces the sealed round-3 result on the fresh 8");
  const u = universe("20", SEEN_SPECS, to, "2020-06", "2024-11");
  const tr = SEEN_SPECS.flatMap((s) => tradesFor(s, to[s.sym], PROTO.costs.spreadCommissionPipsPerSide));
  const roll = rolling(u, tr, { ...LIVE_CFG, priority: (t) => (t as STrade).costR }, false);
  need(Math.abs(roll.w2 - old.portfolio["C1·20 par"].roll.w2) < 1e-9, "reproduces the round-3 rolling funded rate for C1 on 20 pairs");
  const sr = [0.1, 0.05, 0.02, 0.12, 0.07];
  need(Math.abs(dsrN(f, sr, sr.length) - deflatedSharpe(f, sr).dsr) < 1e-12, "deflated Sharpe matches inference.deflatedSharpe()");
  return log;
}

// ── Main ───────────────────────────────────────────────────────────────────
function main() {
  const t0 = Date.now();
  const raw = loadAll();
  const all = cut(raw, END);
  console.log("Integrity checks");
  const passed = checks(all);
  if (process.argv.includes("--check")) return;

  const costs = costsFor("mandate");
  const gen = new Map(VARIANTS.map((v) => [v.id, genAll(all, v, costs)]));
  const base = VARIANTS[0];
  const cellNames = Object.keys(CELLS) as CellName[];
  const results: Record<string, Record<string, CellResult>> = {};
  for (const v of VARIANTS) {
    results[v.id] = {};
    for (const c of cellNames) results[v.id][c] = evalCell(all, c, gen.get(v.id)!, v);
    console.log(`  ${v.id} evaluated (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }

  // Deflated Sharpe on all OOS signals of the decision cell
  const cellOf = (v: Variant): CellName => v.cell ?? "live20_OOS";
  const trialSR = VARIANTS.filter((v) => v.family !== "H4" && v.id !== "H1-last").map((v) => results[v.id][cellOf(v)].trades.srTrade);
  const totalN = HISTORICAL_TRIALS + VARIANTS.length - 1;
  const dsr = Object.fromEntries(
    VARIANTS.map((v) => {
      const r = inCell(gen.get(v.id)!, CELLS[cellOf(v)]).map((t) => t.r);
      return [v.id, { thisRunOnly: dsrN(r, trialSR, trialSR.length), allTrialsEver: dsrN(r, trialSR, totalN) }];
    }),
  );

  // Paired against H0, one slot
  const slotOf = (v: Variant, c: CellName, tr = gen.get(v.id)!) => oneSlot(inCell(tr, CELLS[c]), priorityOf(v.order));
  const h0slot = slotOf(base, "live20_OOS");
  const paired = Object.fromEntries(VARIANTS.slice(1).map((v) => [v.id, pairedSlot(slotOf(v, cellOf(v)), h0slot, CELLS.live20_OOS)]));
  const holmP = holm(VARIANTS.slice(1).map((v) => paired[v.id].p));

  // Decision
  const h0 = results.H0.live20_OOS;
  const decide = (v: Variant, i: number) => {
    const o = results[v.id][cellOf(v)];
    const km = (f: Ftmo) => f.funded.kmMedianDays ?? Infinity;
    const c = {
      a_fasterOneSlot: paired[v.id].diffRPerYear > 0 && paired[v.id].p < DECISION.alpha,
      b_fundedSooner: o.ftmo.funded.pass2y > h0.ftmo.funded.pass2y && km(o.ftmo) <= km(h0.ftmo),
      c_noExtraRisk: o.ftmo.breaches <= h0.ftmo.breaches && o.ftmo.gapStress!.breaches <= h0.ftmo.gapStress!.breaches && o.ftmo.worstDrawdownPct <= h0.ftmo.worstDrawdownPct + DECISION.ddSlackPp,
      d_positiveOnUnseenPairs: results[v.id].fresh8.trades.meanR > 0 && (v.family === "H1" || results[v.id].holdout_OOS.trades.meanR > 0),
      e_betterInSample: v.family === "H1" ? null : results[v.id].core_IS.slot.rPerYear > results.H0.core_IS.slot.rPerYear,
    };
    return { ...c, holmP: holmP[i], confirmed: Object.values(c).every((x) => x !== false) };
  };
  const decisions = Object.fromEntries(VARIANTS.slice(1).map((v, i) => [v.id, decide(v, i)]));

  // Pick on core 2014-2020, look at it once OOS
  const fams = { H2: ["H2"], H3: ["H3"], H4: ["H4"], H5: ["H5"], ANY: ["H2", "H3", "H4", "H5"] } as Record<string, string[]>;
  const menu = (f: string) => VARIANTS.filter((v) => v.id === "H0" || fams[f].includes(v.family));
  const isPick = Object.fromEntries(
    Object.keys(fams).map((f) => {
      const ranked = menu(f).map((v) => ({ id: v.id, isRPerYear: results[v.id].core_IS.slot.rPerYear, oosRPerYear: results[v.id].live20_OOS.slot.rPerYear })).sort((a, b) => b.isRPerYear - a.isRPerYear);
      return [f, { picked: ranked[0].id, ranked }];
    }),
  );

  // Anchored walk-forward on the 20 live pairs, re-picked every January from trades already closed
  const walkForward = Object.fromEntries(
    Object.keys(fams).filter((f) => f !== "H4").map((f) => {
      const picks: Record<string, string> = {};
      const tr: STrade[] = [];
      for (let y = 2021; y <= 2026; y++) {
        const past = { syms: names(LIVE_SYMBOLS), from: WINDOWS.IS.from, to: `${y - 1}-12-31` };
        const pick = menu(f).filter((v) => v.family !== "H4").map((v) => ({ v, x: slotBlock(oneSlot(inCell(gen.get(v.id)!, past), priorityOf(v.order)), past).rPerYear })).sort((a, b) => b.x - a.x)[0].v;
        picks[y] = pick.id;
        tr.push(...gen.get(pick.id)!.filter((t) => t.signalDate.startsWith(String(y))));
      }
      const res = evalCell(all, "live20_OOS", tr, base);
      return [f, { picks, ...res, vsH0: pairedSlot(oneSlot(inCell(tr, CELLS.live20_OOS), priorityOf()), h0slot, CELLS.live20_OOS) }];
    }),
  );
  console.log(`  walk-forward done (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

  // How much is just which of several simultaneous signals happened to be taken?
  const tieLuck = Object.fromEntries(
    VARIANTS.filter((v) => v.family !== "H4" && v.id !== "H1-last").map((v) => {
      const c = CELLS[cellOf(v)];
      const ctx = makeCtx(all, c);
      const t = inCell(gen.get(v.id)!, c);
      const rand = rng(77);
      const rpy: number[] = [];
      const f2: number[] = [];
      for (let k = 0; k < RANDOM_ORDERS; k++) {
        const w = new Map(t.map((x) => [x, rand()]));
        const prio: Prio = (x) => w.get(x)!;
        rpy.push(sum(oneSlot(t, prio).map((x) => x.r)) / yearsOf(c));
        f2.push(ftmo(ctx, t, prio, LIVE_CFG, RANDOM_START_STEP_DAYS, false).funded.pass2y);
      }
      return [v.id, { orders: RANDOM_ORDERS, rPerYear: { mean: mean(rpy), min: Math.min(...rpy), max: Math.max(...rpy) }, funded2y: { mean: mean(f2), min: Math.min(...f2), max: Math.max(...f2) } }];
    }),
  );
  console.log(`  random tie-breaks done (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

  // Sensitivity: the terminal's faster challenge rules, and the fresh-pair cost assumption
  const FAST: PortfolioConfig = { ...LIVE_CFG, capPct: 0.03, kCush: 1 / 3, heatCapPct: undefined };
  const fastRules = Object.fromEntries(VARIANTS.map((v) => [v.id, evalCell(all, cellOf(v), gen.get(v.id)!, v, FAST).ftmo]));
  const freshCosts = Object.fromEntries(
    (["mandate", "sealed", "strict"] as CostSet[]).map((k) => {
      const tr = genAll(all, base, costsFor(k));
      return [k, { fresh8: tradeBlock(inCell(tr, CELLS.fresh8), CELLS.fresh8), all28Slot: slotBlock(slotOf(base, "all28_OOS", tr), CELLS.all28_OOS), all28Ftmo: evalCell(all, "all28_OOS", tr, base).ftmo }];
    }),
  );
  const freshPairs = FRESH_SYMBOLS.map((s) => {
    const r = inCell(gen.get("H0")!, CELLS.fresh8).filter((t) => t.sym === s.sym).map((t) => t.r);
    return { sym: s.sym, costPips: costs[s.sym], n: r.length, meanR: mean(r) };
  });
  const fwd = LIVE_SYMBOLS.flatMap((s) => variantTrades(s, raw[s.sym], base, costs)).filter((t) => t.signalDate > END);

  const out = {
    title: "Swarm worker 2: entries, signal frequency, regimes, universe",
    end: END,
    dataSha256: Object.fromEntries(["bars-20live.json", "bars-fresh.json"].map((f) => [f, createHash("sha256").update(readFileSync(join(ROOT, ".data", f))).digest("hex")])),
    disclosures: [
      "C1 was chosen as best of 108 variants on the 10 core pairs over 2013-2026, so core_OOS is not out-of-sample for H0. It favours H0.",
      "The holdout 10 were opened in round 1 and the fresh 8 in round 3. Round 3 already rejected H1 under a sealed rule.",
      "Round 3 explored about 60 variants on these 20 pairs over the whole period, including z, regime threshold, mean length, ATR filters and tie-breaks.",
      "11 of the 20 live pairs have pre-2020 data, so IS selection rests on 9 core pairs (NZDUSD starts 2020).",
      "Weekly starts overlap almost completely: 5.9 years hold only a handful of independent challenges.",
    ],
    design: { cells: CELLS, variants: VARIANTS, decision: DECISION, portfolio: LIVE_CFG, fastRules: { capPct: 0.03, kCush: 1 / 3 }, startStepDays: START_STEP_DAYS, bootstrap: { reps: BOOT, blockMonths: BOOT_BLOCK_MONTHS }, totalTrialsForDsr: totalN },
    checks: passed, results, dsr, pairedVsH0: paired, decisions, isPick, walkForward, tieLuck, fastRules, freshCosts, freshPairs,
    forwardAfterEnd: { from: END, to: "2026-12-02", closedTrades: fwd.length, sumR: sum(fwd.map((t) => t.r)) },
  };
  const round = (_: string, x: unknown) => (typeof x === "number" && !Number.isInteger(x) ? (Number.isFinite(x) ? Number(x.toPrecision(6)) : null) : x);
  writeFileSync(join(ROOT, "research", "swarm-entries-universe.json"), JSON.stringify(out, round, 1) + "\n");

  const pc = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(4);
  const r3 = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}`;
  for (const c of cellNames) {
    console.log(`\n${c}\n  id         n  /yr   meanR  win   PF   Sh | slot/yr  R/yr | P1<=1y P1<=2y fund<=1y fund<=2y KMdays P1/fund trades | breach gap dead day% DD% gapDay%`);
    for (const v of VARIANTS) {
      const { trades: t, slot: s, ftmo: f } = results[v.id][c];
      console.log(`  ${v.id.padEnd(8)} ${String(t.n).padStart(4)} ${t.perYear.toFixed(1).padStart(5)} ${r3(t.meanR)} ${pc(t.win)} ${t.pf.toFixed(2)} ${t.sharpeAnn.toFixed(2)} | ${s.perYear.toFixed(1).padStart(5)} ${s.rPerYear.toFixed(2).padStart(6)} | ${pc(f.phase1.pass1y)} ${pc(f.phase1.pass2y)} ${pc(f.funded.pass1y)} ${pc(f.funded.pass2y)} ${f.phase1.kmMedianDays ?? "-"}/${f.funded.kmMedianDays ?? "-"} ${f.phase1.medianTradesPassersOnly}/${f.funded.medianTradesPassersOnly} | ${f.breaches} ${f.gapStress!.breaches} ${f.dead} ${f.worstDayPct.toFixed(2)} ${f.worstDrawdownPct.toFixed(2)} ${f.gapStress!.worstDayPct.toFixed(2)}`);
    }
  }
  console.log("\nDecisions");
  for (const v of VARIANTS.slice(1)) {
    const q = paired[v.id];
    console.log(`  ${v.id.padEnd(8)} diff ${q.diffRPerYear.toFixed(2)} R/yr [${q.ci90.map((x) => x.toFixed(2)).join(", ")}] p ${q.p.toFixed(3)} DSR ${dsr[v.id].allTrialsEver.toFixed(3)} ${JSON.stringify(decisions[v.id])}`);
  }
  console.log(`\nwrote research/swarm-entries-universe.json (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

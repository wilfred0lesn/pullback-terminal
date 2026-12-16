// Round 4 · daily return streams on a common calendar: C1 trades → stream, currency weights → stream,
// combinations (ensembles, Moreira-Muir overlay). All amounts are fractions of a constant base equity.
import type { C1Trade } from "./c1";
import { costFrac, nightsAfter, pipOf, swapPerNight, type CostModel } from "./costs";
import type { Ccy, DBar } from "./data";

export interface Stream {
  id: string;
  dates: string[];
  /** Daily return at base exposure */
  ret: Float64Array;
  /** Intraday worst (≤ 0) during day t relative to the previous close, conservative (all at worst together) */
  worst: Float64Array;
  /** Gross notional held during day t (fraction of equity) */
  gross: Float64Array;
  /** Per-side cost of closing all positions held at close t */
  closeCost: Float64Array;
  /** Part of ret from continuous positions (floating until realised in the account) */
  contRet: Float64Array;
  /** Per-side closing cost of the continuous positions at close t */
  contClose: Float64Array;
  /** Floating MTM of open trades at close t (trade-based part) */
  tradeFloat: Float64Array;
  /** 1 if any exposure during day t */
  active: Uint8Array;
  /** Number of trades (trade-based) or position-change trades (continuous) */
  nTrades: number;
  /** R per trade (trade-based streams), with the entry date */
  rTrades?: { d: string; r: number; sym: string }[];
}

export function emptyStream(id: string, dates: string[]): Stream {
  const n = dates.length;
  return {
    id,
    dates,
    ret: new Float64Array(n),
    worst: new Float64Array(n),
    gross: new Float64Array(n),
    closeCost: new Float64Array(n),
    contRet: new Float64Array(n),
    contClose: new Float64Array(n),
    tradeFloat: new Float64Array(n),
    active: new Uint8Array(n),
    nTrades: 0,
  };
}

/** Index of the first calendar date ≥ d (dates sorted). */
export function calIndex(dates: string[], d: string): number {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (dates[m] < d) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** C1 trades (any pairs) → stream; each trade risks `risk` of base equity per R. */
export function tradesToStream(id: string, dates: string[], trades: C1Trade[], bars: Record<string, DBar[]>, cm: CostModel, risk = 0.01): Stream {
  const s = emptyStream(id, dates);
  s.rTrades = [];
  const n = dates.length;
  for (const t of trades) {
    const b = bars[t.sym];
    const cost = (cm.costPips[t.sym] ?? NaN) * pipOf(t.sym);
    const u = risk / t.dist; // equity fraction per unit price move
    const ci = (k: number) => Math.min(n - 1, calIndex(dates, b[k].d));
    let cum = 0;
    // entry day
    const e = ci(t.entryIdx);
    let entryPnl = -cost * u;
    if (t.openFill) {
      const be = b[t.entryIdx];
      if (t.exitIdx === t.entryIdx) {
        // in and out the same bar (open fill + stop): handled entirely below
      } else entryPnl += (be.c - t.entryPx) * t.side * u;
      const adverse = t.side > 0 ? t.entryPx - be.l : be.h - t.entryPx;
      s.worst[e] -= Math.max(0, adverse) * u;
      s.gross[e] += (risk * t.entryPx) / t.dist;
      s.active[e] = 1;
    }
    if (t.exitIdx === t.entryIdx) {
      // same-bar round trip (only possible with open fills)
      const pnl = (t.exitPx - t.entryPx) * t.side * u - 2 * cost * u;
      s.ret[e] += pnl;
      s.rTrades.push({ d: b[t.entryIdx].d, r: t.r, sym: t.sym });
      s.nTrades++;
      continue;
    }
    s.ret[e] += entryPnl;
    cum += entryPnl;
    s.tradeFloat[e] += cum;
    s.closeCost[e] += cost * u;
    for (let k = t.entryIdx + 1; k <= t.exitIdx; k++) {
      const dI = ci(k);
      const prev = b[k - 1].c;
      const px = k === t.exitIdx ? t.exitPx : b[k].c;
      const swap = (swapPerNight(cm, t.sym, t.side, prev, b[k - 1].d) * nightsAfter(b[k - 1].d)) * u;
      let pnl = (px - prev) * t.side * u + swap;
      const adverse = t.side > 0 ? prev - b[k].l : b[k].h - prev;
      let worst = -Math.max(0, adverse) * u;
      if (k === t.exitIdx) {
        pnl -= cost * u;
        if (t.reason === "stop") worst = Math.min(worst, (t.exitPx - prev) * t.side * u);
      }
      s.ret[dI] += pnl;
      s.worst[dI] += Math.min(0, worst);
      s.gross[dI] += (risk * prev) / t.dist;
      s.active[dI] = 1;
      cum += pnl;
      if (k < t.exitIdx) {
        s.tradeFloat[dI] += cum;
        s.closeCost[dI] += cost * u;
      }
    }
    s.rTrades.push({ d: b[t.entryIdx].d, r: t.r, sym: t.sym });
    s.nTrades++;
  }
  return s;
}

export const USD_PAIR: Record<Exclude<Ccy, "USD">, string> = { EUR: "EURUSD", GBP: "GBPUSD", AUD: "AUDUSD", NZD: "NZDUSD", JPY: "USDJPY", CAD: "USDCAD", CHF: "USDCHF" };
export const FOREIGN: Exclude<Ccy, "USD">[] = ["EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"];

/** Currency prices in USD on the calendar (carry-forward; NaN before the pair's first bar). */
export interface CcyPanel {
  dates: string[];
  P: Record<string, Float64Array>;
  H: Record<string, Float64Array>;
  L: Record<string, Float64Array>;
  /** pair close (for cost fractions) */
  pairC: Record<string, Float64Array>;
  /** 1 where the pair had a real bar that day */
  has: Record<string, Uint8Array>;
}

export function ccyPanel(dates: string[], bars: Record<string, DBar[]>): CcyPanel {
  const n = dates.length;
  const out: CcyPanel = { dates, P: {}, H: {}, L: {}, pairC: {}, has: {} };
  for (const c of FOREIGN) {
    const sym = USD_PAIR[c];
    const inv = sym.startsWith("USD");
    const P = new Float64Array(n).fill(NaN);
    const H = new Float64Array(n).fill(NaN);
    const L = new Float64Array(n).fill(NaN);
    const C = new Float64Array(n).fill(NaN);
    const has = new Uint8Array(n);
    const m = new Map((bars[sym] ?? []).map((b) => [b.d, b]));
    let last: DBar | null = null;
    for (let t = 0; t < n; t++) {
      const b = m.get(dates[t]);
      if (b) {
        last = b;
        has[t] = 1;
      }
      if (!last) continue;
      const x = b ?? { ...last, o: last.c, h: last.c, l: last.c };
      C[t] = x.c;
      P[t] = inv ? 1 / x.c : x.c;
      H[t] = inv ? 1 / x.l : x.h;
      L[t] = inv ? 1 / x.h : x.l;
    }
    out.P[c] = P;
    out.H[c] = H;
    out.L[c] = L;
    out.pairC[c] = C;
    out.has[c] = has;
  }
  return out;
}

/** Weight schedule: at calendar index `exec` (close), positions are set to weights `w` (fraction of equity, + = long c vs USD). */
export type Schedule = { exec: number; w: Partial<Record<string, number>> }[];

/** Continuous currency positions → stream (units constant between executions). */
export function currencyStream(id: string, cp: CcyPanel, schedule: Schedule, cm: CostModel): Stream {
  const n = cp.dates.length;
  const s = emptyStream(id, cp.dates);
  const units: Record<string, number> = Object.fromEntries(FOREIGN.map((c) => [c, 0]));
  const byExec = new Map(schedule.map((x) => [x.exec, x.w]));
  for (let t = 0; t < n; t++) {
    let ret = 0;
    let worst = 0;
    let gross = 0;
    if (t > 0) {
      const dPrev = cp.dates[t - 1];
      const nights = nightsAfter(dPrev);
      for (const c of FOREIGN) {
        const u = units[c];
        if (!u) continue;
        const p0 = cp.P[c][t - 1];
        const p1 = cp.P[c][t];
        if (!Number.isFinite(p0) || !Number.isFinite(p1)) continue;
        ret += u * (p1 - p0);
        const adverse = u > 0 ? p0 - cp.L[c][t] : cp.H[c][t] - p0;
        worst -= Math.abs(u) * Math.max(0, adverse);
        const N = u * p0;
        gross += Math.abs(N);
        const rc = cm.rates.accrual(c, dPrev);
        const ru = cm.rates.accrual("USD", dPrev);
        ret += ((N * (rc - ru) - Math.abs(N) * cm.markup) / 100 / 365) * nights;
      }
    }
    const w = byExec.get(t);
    if (w) {
      for (const c of FOREIGN) {
        const p = cp.P[c][t];
        const target = Number.isFinite(p) && w[c] ? (w[c] as number) / p : 0;
        const du = target - units[c];
        if (Math.abs(du) > 1e-12 && Number.isFinite(p)) {
          ret -= Math.abs(du) * p * costFrac(cm, USD_PAIR[c as Exclude<Ccy, "USD">], cp.pairC[c][t]);
          s.nTrades++;
        }
        units[c] = Number.isFinite(p) ? target : 0;
      }
    }
    let close = 0;
    for (const c of FOREIGN) {
      if (!units[c]) continue;
      const p = cp.P[c][t];
      if (Number.isFinite(p)) close += Math.abs(units[c]) * p * costFrac(cm, USD_PAIR[c], cp.pairC[c][t]);
    }
    s.ret[t] = ret;
    s.contRet[t] = ret;
    s.worst[t] = worst;
    s.gross[t] = gross;
    s.closeCost[t] = close;
    s.contClose[t] = close;
    s.active[t] = gross > 0 || FOREIGN.some((c) => units[c] !== 0) ? 1 : 0;
  }
  return s;
}

/** Combine component streams with daily weights W[j][t] (effective during day t); resizing costs on weight changes. */
export function combine(id: string, comps: Stream[], W: Float64Array[]): Stream {
  const n = comps[0].dates.length;
  const s = emptyStream(id, comps[0].dates);
  s.nTrades = comps.reduce((a, c) => a + c.nTrades, 0);
  for (let t = 0; t < n; t++) {
    for (let j = 0; j < comps.length; j++) {
      const c = comps[j];
      const w = W[j][t];
      const wPrev = t > 0 ? W[j][t - 1] : 0;
      if (t > 0 && w !== wPrev) s.ret[t] -= Math.abs(w - wPrev) * c.closeCost[t - 1];
      if (!w) continue;
      s.ret[t] += w * c.ret[t];
      s.contRet[t] += w * c.contRet[t];
      s.worst[t] += w * c.worst[t];
      s.gross[t] += w * c.gross[t];
      s.closeCost[t] += w * c.closeCost[t];
      s.contClose[t] += w * c.contClose[t];
      s.tradeFloat[t] += w * c.tradeFloat[t];
      if (c.active[t]) s.active[t] = 1;
    }
  }
  return s;
}

/** Last calendar index of each month (signal dates). */
export function monthEnds(dates: string[]): number[] {
  const out: number[] = [];
  for (let t = 0; t < dates.length; t++) if (t === dates.length - 1 || dates[t].slice(0, 7) !== dates[t + 1].slice(0, 7)) out.push(t);
  return out;
}

/** Sample vol of r[from..to] (inclusive), annualised with 252. */
export function annVol(r: ArrayLike<number>, from: number, to: number): number {
  let n = 0;
  let s = 0;
  let s2 = 0;
  for (let k = Math.max(0, from); k <= to; k++) {
    const x = r[k];
    if (!Number.isFinite(x)) continue;
    n++;
    s += x;
    s2 += x * x;
  }
  if (n < 2) return NaN;
  const m = s / n;
  return Math.sqrt(Math.max(0, (s2 - n * m * m) / (n - 1)) * 252);
}

/**
 * Equal-risk weights: at each month-end signal t, w_j = (1/σ_j)/J with σ_j over the 252 days to t (expanding, min 126),
 * effective from day t+2 (execution at close t+1). Before the first valid signal: 0.
 */
export function equalRiskWeights(comps: Stream[], minObs = 126, win = 252): Float64Array[] {
  const n = comps[0].dates.length;
  const W = comps.map(() => new Float64Array(n));
  const me = monthEnds(comps[0].dates);
  let cur: number[] = comps.map(() => 0);
  let next = 0;
  for (let t = 0; t < n; t++) {
    while (next < me.length && me[next] + 2 <= t) {
      const tt = me[next];
      const sig = comps.map((c) => {
        const first = c.active.findIndex((a) => a === 1);
        if (first < 0 || tt - first + 1 < minObs) return NaN;
        return annVol(c.ret, Math.max(first, tt - win + 1), tt);
      });
      cur = sig.every((v) => Number.isFinite(v) && v > 0) ? sig.map((v) => 1 / v / comps.length) : comps.map(() => 0);
      next++;
    }
    for (let j = 0; j < comps.length; j++) W[j][t] = cur[j];
  }
  return W;
}

/**
 * Moreira-Muir monthly weights: ω_m = min(2, σ̄² / RV_{m−1}) with RV = sum of squared daily `base` returns in the month
 * ending at signal t, σ̄² = mean RV over the 12 preceding months (min 6); effective from day t+2. Before: 0.
 */
export function moreiraMuirWeights(dates: string[], base: ArrayLike<number>): Float64Array {
  const n = dates.length;
  const W = new Float64Array(n);
  const me = monthEnds(dates);
  const rv: number[] = [];
  let start = 0;
  for (const t of me) {
    let s = 0;
    for (let k = start; k <= t; k++) if (Number.isFinite(base[k])) s += base[k] * base[k];
    rv.push(s);
    start = t + 1;
  }
  let cur = 0;
  let next = 0;
  for (let t = 0; t < n; t++) {
    while (next < me.length && me[next] + 2 <= t) {
      const hist = rv.slice(Math.max(0, next - 12), next);
      const last = rv[next];
      cur = hist.length >= 6 && last > 0 ? Math.min(2, hist.reduce((a, b) => a + b, 0) / hist.length / last) : 0;
      next++;
    }
    W[t] = cur;
  }
  return W;
}

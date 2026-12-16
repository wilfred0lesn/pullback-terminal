// Round 4 · currency-level signals (F1–F4, F7b, benchmarks) → weight schedules executed at close t+1.
import { nightsAfter, type CostModel } from "./costs";
import { CCYS } from "./data";
import { FOREIGN, monthEnds, type CcyPanel, type Schedule } from "./stream";

export interface SignalCtx {
  cp: CcyPanel;
  cm: CostModel;
  /** daily excess returns e_c (signal-lag rates); e_USD ≡ 0 */
  e: Record<string, Float64Array>;
  /** daily spot log returns x_c */
  x: Record<string, Float64Array>;
  /** first calendar index with a valid price per currency */
  first: Record<string, number>;
}

export function signalCtx(cp: CcyPanel, cm: CostModel): SignalCtx {
  const n = cp.dates.length;
  const e: Record<string, Float64Array> = { USD: new Float64Array(n) };
  const x: Record<string, Float64Array> = { USD: new Float64Array(n) };
  const first: Record<string, number> = { USD: 0 };
  for (const c of FOREIGN) {
    const P = cp.P[c];
    const ec = new Float64Array(n).fill(NaN);
    const xc = new Float64Array(n).fill(NaN);
    first[c] = P.findIndex((v) => Number.isFinite(v));
    for (let t = 1; t < n; t++) {
      if (!Number.isFinite(P[t]) || !Number.isFinite(P[t - 1])) continue;
      xc[t] = Math.log(P[t] / P[t - 1]);
      const d = cp.dates[t - 1];
      const carry = ((cm.rates.signal(c, d, cm.signalLag) - cm.rates.signal("USD", d, cm.signalLag)) / 100) * (nightsAfter(d) / 365);
      ec[t] = xc[t] + carry;
    }
    e[c] = ec;
    x[c] = xc;
  }
  return { cp, cm, e, x, first };
}

const sumWin = (a: Float64Array, from: number, to: number) => {
  let s = 0;
  let k = 0;
  for (let i = Math.max(0, from); i <= to; i++) {
    if (Number.isFinite(a[i])) {
      s += a[i];
      k++;
    }
  }
  return k ? s : NaN;
};

/** Currencies (incl. USD) available at signal index t with at least `warm` days of history. */
export function available(ctx: SignalCtx, t: number, warm: number): string[] {
  return CCYS.filter((c) => c === "USD" || (ctx.first[c] >= 0 && t - ctx.first[c] >= warm));
}

/** EWMA vol (centre of mass 60 d, δ = 60/61) of daily spot log returns through t, annualised with 252. */
export function ewmaVol(x: Float64Array, t: number, from: number): number {
  const d = 60 / 61;
  let m = 0;
  let v = NaN;
  for (let i = Math.max(1, from); i <= t; i++) {
    const r = x[i];
    if (!Number.isFinite(r)) continue;
    if (Number.isNaN(v)) {
      m = r;
      v = 0;
      continue;
    }
    m = d * m + (1 - d) * r;
    v = d * v + (1 - d) * (r - m) * (r - m);
  }
  return Math.sqrt(v * 252);
}

type Builder = (ctx: SignalCtx, t: number) => Partial<Record<string, number>> | null;

/** Build a schedule: signal at each month-end t (with enough warm-up), executed at close t+1. */
export function schedule(ctx: SignalCtx, build: Builder): Schedule {
  const me = monthEnds(ctx.cp.dates);
  const out: Schedule = [];
  for (const t of me) {
    if (t + 1 >= ctx.cp.dates.length) break;
    const w = build(ctx, t);
    if (w) out.push({ exec: t + 1, w });
  }
  return out;
}

const L21 = (months: number) => months * 21;

/** F1 TSMOM (MOP 2012) with lookback in months; `skip` months skipped (B2: 12-1). Warm-up: lookback + 252 days. */
export const tsmom = (months: number, skip = 0): Builder => (ctx, t) => {
  const warm = L21(months) + 252;
  const av = available(ctx, t, warm).filter((c) => c !== "USD");
  if (av.length < 5) return null;
  const w: Record<string, number> = {};
  for (const c of av) {
    const s = sumWin(ctx.e[c], t - L21(months) + 1, t - L21(skip));
    const vol = ewmaVol(ctx.x[c], t, Math.max(ctx.first[c], t - 504));
    if (!Number.isFinite(s) || !(vol > 0)) continue;
    w[c] = (Math.sign(s) * (0.4 / vol)) / av.length;
  }
  return w;
};

/** Average of several weight builders (F1 blend). */
export const blend = (...bs: Builder[]): Builder => (ctx, t) => {
  const ws = bs.map((b) => b(ctx, t));
  if (ws.some((w) => !w)) return null;
  const out: Record<string, number> = {};
  for (const w of ws) for (const [c, v] of Object.entries(w!)) out[c] = (out[c] ?? 0) + (v as number) / ws.length;
  return out;
};

/** Long-short sort on scores (incl. USD); k legs per side (k = 3 with 8 currencies, 2 with 6–7); ≥ 6 currencies. USD leg implicit. */
function sortLS(scores: Record<string, number>, kFull: number): Record<string, number> | null {
  const cs = Object.keys(scores).filter((c) => Number.isFinite(scores[c]));
  if (cs.length < 6) return null;
  const k = cs.length >= 8 ? kFull : Math.min(kFull, 2);
  const sorted = [...cs].sort((a, b) => scores[b] - scores[a] || (a < b ? -1 : 1));
  const w: Record<string, number> = {};
  for (const c of sorted.slice(0, k)) if (c !== "USD") w[c] = 1 / k;
  for (const c of sorted.slice(-k)) if (c !== "USD") w[c] = -1 / k;
  return w;
}

/** F2 carry HML with k legs (signal-lag rates). */
export const carryHml = (k: number, warm = 252): Builder => (ctx, t) => {
  const av = available(ctx, t, warm);
  const d = ctx.cp.dates[t];
  return sortLS(Object.fromEntries(av.map((c) => [c, ctx.cm.rates.signal(c, d, ctx.cm.signalLag)])), k);
};

/** F2 dollar carry (LRV 2014). */
export const dollarCarry: Builder = (ctx, t) => {
  const av = available(ctx, t, 252).filter((c) => c !== "USD");
  if (av.length < 5) return null;
  const d = ctx.cp.dates[t];
  const avg = av.reduce((a, c) => a + ctx.cm.rates.signal(c, d, ctx.cm.signalLag), 0) / av.length;
  const sgn = avg - ctx.cm.rates.signal("USD", d, ctx.cm.signalLag) > 0 ? 1 : -1;
  return Object.fromEntries(av.map((c) => [c, sgn / av.length]));
};

/** Currency index return over [from, to]: e_c − mean of the other currencies' e (e_USD = 0). */
function idxReturn(ctx: SignalCtx, c: string, others: string[], from: number, to: number): number {
  const own = c === "USD" ? 0 : sumWin(ctx.e[c], from, to);
  const rest = others.filter((o) => o !== c).map((o) => (o === "USD" ? 0 : sumWin(ctx.e[o], from, to)));
  if (!Number.isFinite(own) || rest.some((v) => !Number.isFinite(v))) return NaN;
  return own - rest.reduce((a, b) => a + b, 0) / rest.length;
}

/** F3 carry with own-trend filter (months); USD (numeraire) is not filtered. */
export const carryFiltered = (months: number): Builder => (ctx, t) => {
  const base = carryHml(3, L21(months) + 252)(ctx, t);
  if (!base) return null;
  const av = available(ctx, t, L21(months) + 252);
  const w: Record<string, number> = {};
  for (const [c, v] of Object.entries(base)) {
    const m = idxReturn(ctx, c, av, t - L21(months) + 1, t);
    if (Number.isFinite(m) && Math.sign(m) === Math.sign(v as number)) w[c] = v as number;
  }
  return w;
};

/** F4 cross-sectional momentum on excess returns over f months; `skip` months skipped (B3: 12-1). */
export const xsMom = (months: number, skip = 0): Builder => (ctx, t) => {
  const av = available(ctx, t, L21(months) + 252);
  const scores = Object.fromEntries(av.map((c) => [c, c === "USD" ? 0 : sumWin(ctx.e[c], t - L21(months) + 1, t - L21(skip))]));
  return sortLS(scores, 3);
};

/** Global FX vol: mean over available USD pairs of annualised 21-day realised vol at t. */
export function globalVol(ctx: SignalCtx, t: number): number {
  const v: number[] = [];
  for (const c of FOREIGN) {
    let s = 0;
    let k = 0;
    for (let i = t - 20; i <= t; i++) {
      const r = ctx.x[c][i];
      if (Number.isFinite(r)) {
        s += r * r;
        k++;
      }
    }
    if (k >= 15) v.push(Math.sqrt((s / k) * 252));
  }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

/** F7b: HML3 held only if global FX vol at t ≤ its median over the previous 252 days. */
export const volFilteredCarry: Builder = (ctx, t) => {
  const base = carryHml(3, 252 + 21)(ctx, t);
  if (!base) return null;
  const hist: number[] = [];
  for (let i = t - 252; i < t; i++) {
    if (i < 21) continue;
    const g = globalVol(ctx, i);
    if (Number.isFinite(g)) hist.push(g);
  }
  if (hist.length < 200) return null;
  hist.sort((a, b) => a - b);
  const med = hist[hist.length >> 1];
  return globalVol(ctx, t) <= med ? base : {};
};

/** B4 USD basket: long USD vs the available currencies, 1/n each. */
export const usdBasket: Builder = (ctx, t) => {
  const av = available(ctx, t, 252).filter((c) => c !== "USD");
  if (av.length < 5) return null;
  return Object.fromEntries(av.map((c) => [c, -1 / av.length]));
};

/** Random-sign variant of a builder (B5): same magnitudes, signs flipped 50/50 per currency per month. */
export const randomSigns = (b: Builder, rnd: () => number): Builder => (ctx, t) => {
  const w = b(ctx, t);
  if (!w) return null;
  return Object.fromEntries(Object.entries(w).map(([c, v]) => [c, (rnd() < 0.5 ? -1 : 1) * Math.abs(v as number)]));
};

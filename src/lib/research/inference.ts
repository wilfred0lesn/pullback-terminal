// Statistisk inferens til forskningsprotokollen: t-test, Holm, Deflated Sharpe Ratio.

import type { Trade } from "../quant/engine";

/** Standardnormal fordelingsfunktion (Abramowitz & Stegun 7.1.26, fejl < 1,5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Invers standardnormal (Acklam), relativ fejl < 1,2e-9. */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export interface Moments {
  n: number;
  mean: number;
  sd: number;
  skew: number;
  /** Kurtosis (ikke excess; normal = 3) */
  kurt: number;
  t: number;
  /** Ensidet p-værdi for mean > 0 (normal approksimation) */
  p: number;
}

export function moments(r: number[]): Moments {
  const n = r.length;
  if (n < 3) return { n, mean: NaN, sd: NaN, skew: NaN, kurt: NaN, t: NaN, p: NaN };
  const mean = r.reduce((a, x) => a + x, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const x of r) {
    const d = x - mean;
    m2 += d * d;
    m3 += d * d * d;
    m4 += d * d * d * d;
  }
  const varPop = m2 / n;
  const sd = Math.sqrt(m2 / (n - 1));
  const skew = m3 / n / varPop ** 1.5;
  const kurt = m4 / n / varPop ** 2;
  const t = mean / (sd / Math.sqrt(n));
  return { n, mean, sd, skew, kurt, t, p: 1 - normCdf(t) };
}

/** Holm-Bonferroni: justerede p-værdier i input-rækkefølgen. */
export function holm(ps: number[]): number[] {
  const m = ps.length;
  const idx = ps.map((p, i) => [p, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const adj = new Array<number>(m);
  let running = 0;
  idx.forEach(([p, i], k) => {
    running = Math.max(running, Math.min(1, (m - k) * p));
    adj[i] = running;
  });
  return adj;
}

/** t-værdi svarende til en (justeret) ensidet p-værdi. */
export const zFromP = (p: number) => normInv(1 - p);

/**
 * Deflated Sharpe Ratio (Bailey & López de Prado 2014) pr. handel.
 * @param r        handlernes R for den valgte strategi
 * @param trialSR  Sharpe pr. handel for alle afprøvede varianter (inkl. den valgte)
 */
export function deflatedSharpe(r: number[], trialSR: number[]) {
  const m = moments(r);
  const sr = m.mean / m.sd;
  const N = trialSR.length;
  const mu = trialSR.reduce((a, x) => a + x, 0) / N;
  const varSR = trialSR.reduce((a, x) => a + (x - mu) ** 2, 0) / (N - 1);
  const g = 0.5772156649;
  const sr0 = Math.sqrt(varSR) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
  const denom = Math.sqrt(1 - m.skew * sr + ((m.kurt - 1) / 4) * sr * sr);
  const z = ((sr - sr0) * Math.sqrt(m.n - 1)) / denom;
  return { sr, sr0, dsr: normCdf(z), n: m.n, trials: N };
}

export interface TradeStats {
  n: number;
  m: number;
  sd: number;
  t: number;
  p: number;
  pf: number;
  win: number;
  sumR: number;
  maxDD: number;
  /** Andel af kalenderår med positiv R-sum */
  yearsPositive: number;
  years: number;
  /** Største andel af den samlede gevinst fra ét par / ét år (kun meningsfuld når sumR > 0) */
  maxPairShare: number;
  maxYearShare: number;
  byYear: { y: number; n: number; r: number }[];
  byPair: { sym: string; n: number; m: number; r: number }[];
  tpy: number;
}

export function tradeStats(t: Trade[]): TradeStats {
  const r = t.map((x) => x.r);
  const mo = moments(r);
  const gw = r.filter((x) => x > 0).reduce((a, x) => a + x, 0);
  const gl = -r.filter((x) => x <= 0).reduce((a, x) => a + x, 0);
  let cum = 0;
  let peak = 0;
  let dd = 0;
  const sorted = [...t].sort((a, b) => (a.exitDate < b.exitDate ? -1 : 1));
  for (const x of sorted) {
    cum += x.r;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
  }
  const yMap = new Map<number, { n: number; r: number }>();
  const pMap = new Map<string, { n: number; r: number }>();
  for (const x of t) {
    const y = Number(x.exitDate.slice(0, 4));
    const e = yMap.get(y) ?? { n: 0, r: 0 };
    e.n++;
    e.r += x.r;
    yMap.set(y, e);
    const pe = pMap.get(x.sym) ?? { n: 0, r: 0 };
    pe.n++;
    pe.r += x.r;
    pMap.set(x.sym, pe);
  }
  const byYear = [...yMap.entries()].sort((a, b) => a[0] - b[0]).map(([y, e]) => ({ y, ...e }));
  const byPair = [...pMap.entries()].map(([sym, e]) => ({ sym, n: e.n, m: e.r / e.n, r: e.r })).sort((a, b) => b.r - a.r);
  const sumR = r.reduce((a, x) => a + x, 0);
  const posPair = byPair.filter((x) => x.r > 0).reduce((a, x) => a + x.r, 0);
  const posYear = byYear.filter((x) => x.r > 0).reduce((a, x) => a + x.r, 0);
  const first = sorted.length ? Date.parse(sorted[0].entryDate) : 0;
  const last = sorted.length ? Date.parse(sorted[sorted.length - 1].exitDate) : 0;
  const yrs = Math.max((last - first) / 31557600000, 1 / 12);
  return {
    n: mo.n,
    m: mo.mean,
    sd: mo.sd,
    t: mo.t,
    p: mo.p,
    pf: gl > 0 ? gw / gl : NaN,
    win: r.filter((x) => x > 0).length / Math.max(1, r.length),
    sumR,
    maxDD: dd,
    yearsPositive: byYear.length ? byYear.filter((x) => x.r > 0).length / byYear.length : NaN,
    years: byYear.length,
    maxPairShare: posPair > 0 ? Math.max(...byPair.map((x) => Math.max(0, x.r))) / posPair : NaN,
    maxYearShare: posYear > 0 ? Math.max(...byYear.map((x) => Math.max(0, x.r))) / posYear : NaN,
    byYear,
    byPair,
    tpy: mo.n / yrs,
  };
}

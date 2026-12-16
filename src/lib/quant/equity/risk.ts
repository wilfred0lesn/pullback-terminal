// A1 afkast/drawdown, A4 fordeling, halerisiko og Sharpe med usikkerhed.
import { ANN, est, mean, normCdf, quantile, sd } from "./math";
import type { Est } from "./types";

export function logReturns(c: ArrayLike<number>): number[] {
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  return r;
}

export function simpleReturns(c: ArrayLike<number>): number[] {
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(c[i] / c[i - 1] - 1);
  return r;
}

/** Afkast over de seneste `k` handelsdage (null hvis for kort). */
export function retOver(c: ArrayLike<number>, k: number): number | null {
  const n = c.length;
  return n > k ? c[n - 1] / c[n - 1 - k] - 1 : null;
}

export function ytd(d: string[], c: ArrayLike<number>): number | null {
  const n = c.length;
  if (!n) return null;
  const y = d[n - 1].slice(0, 4);
  let i = n - 1;
  while (i > 0 && d[i - 1].slice(0, 4) === y) i--;
  return i > 0 ? c[n - 1] / c[i - 1] - 1 : null; // basis = sidste close året før
}

export function drawdowns(c: ArrayLike<number>): { dd: number[]; maxDD: number; curDD: number; daysSinceHigh: number } {
  const dd: number[] = [];
  let peak = -Infinity;
  let peakIdx = 0;
  let maxDD = 0;
  for (let i = 0; i < c.length; i++) {
    if (c[i] >= peak) {
      peak = c[i];
      peakIdx = i;
    }
    const x = c[i] / peak - 1;
    dd.push(x);
    maxDD = Math.min(maxDD, x);
  }
  return { dd, maxDD, curDD: dd.length ? dd[dd.length - 1] : 0, daysSinceHigh: c.length ? c.length - 1 - peakIdx : 0 };
}

/** Close-to-close vol (annualiseret) over de seneste `w` afkast. */
export function volCC(logR: number[], w: number): number | null {
  if (logR.length < w) return null;
  return sd(logR.slice(-w)) * Math.sqrt(ANN);
}

/**
 * Yang-Zhang (2000) vol over de seneste `w` dage: overnight + k·open-close + (1−k)·Rogers-Satchell.
 * Robust over for drift og åbningsgab. Kræver w+1 bars.
 */
export function volYZ(o: ArrayLike<number>, h: ArrayLike<number>, l: ArrayLike<number>, c: ArrayLike<number>, w: number): number | null {
  const n = c.length;
  if (n < w + 1 || w < 2) return null;
  const on: number[] = [];
  const oc: number[] = [];
  let rs = 0;
  for (let i = n - w; i < n; i++) {
    on.push(Math.log(o[i] / c[i - 1]));
    oc.push(Math.log(c[i] / o[i]));
    const hu = Math.log(h[i] / o[i]);
    const ld = Math.log(l[i] / o[i]);
    const co = Math.log(c[i] / o[i]);
    rs += hu * (hu - co) + ld * (ld - co);
  }
  const k = 0.34 / (1.34 + (w + 1) / (w - 1));
  const s2 = sd(on) ** 2 + k * sd(oc) ** 2 + (1 - k) * (rs / w);
  return Math.sqrt(Math.max(s2, 0) * ANN);
}

export interface Shape {
  skew: number;
  exKurt: number;
  /** Jarque-Bera p-værdi (χ² med 2 frihedsgrader: p = e^{−JB/2}) */
  jbP: number;
}

export function shape(r: number[]): Shape | null {
  const n = r.length;
  if (n < 30) return null;
  const m = mean(r);
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const x of r) {
    const d = x - m;
    m2 += d * d;
    m3 += d ** 3;
    m4 += d ** 4;
  }
  m2 /= n;
  m3 /= n;
  m4 /= n;
  const skew = m3 / m2 ** 1.5;
  const exKurt = m4 / (m2 * m2) - 3;
  const jb = (n / 6) * (skew * skew + (exKurt * exKurt) / 4);
  return { skew, exKurt, jbP: Math.exp(-jb / 2) };
}

/** Historisk VaR/ES for daglige simple afkast; returneres som positive tab (0.03 = 3 %). */
export function varEs(r: number[], level: number): { var: number; es: number } | null {
  if (r.length < 250) return null;
  const q = quantile(r, 1 - level);
  const tail = r.filter((x) => x <= q);
  return { var: -q, es: -mean(tail) };
}

/**
 * Sharpe (rf = 0) annualiseret med standardfejl efter Mertens (2002), som tager højde for skævhed og
 * fede haler: Var(SR) ≈ (1 + SR²/2 − γ3·SR + (γ4−3)/4·SR²)/n på dagsniveau. PSR0 = P(sand SR > 0).
 */
export function sharpe(r: number[]): { value: Est; psr0: number; n: number } | null {
  const n = r.length;
  if (n < 250) return null;
  const s = sd(r);
  if (!(s > 0)) return null;
  const sr = mean(r) / s;
  const sh = shape(r)!;
  const v = (1 + 0.5 * sr * sr - sh.skew * sr + (sh.exKurt / 4) * sr * sr) / n;
  const se = Math.sqrt(Math.max(v, 1e-12));
  return { value: est(sr * Math.sqrt(ANN), se * Math.sqrt(ANN)), psr0: normCdf(sr / se), n };
}

export function histogram(r: number[], bins: number): { x0: number; x1: number; n: number; ref: number }[] {
  if (r.length < 2) return [];
  const m = mean(r);
  const s = sd(r);
  const lo = Math.max(Math.min(...r), m - 6 * s);
  const hi = Math.min(Math.max(...r), m + 6 * s);
  const w = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, n: 0, ref: 0 }));
  for (const x of r) {
    const k = Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / w)));
    out[k].n++;
  }
  for (const b of out) b.ref = r.length * (normCdf((b.x1 - m) / s) - normCdf((b.x0 - m) / s));
  return out;
}

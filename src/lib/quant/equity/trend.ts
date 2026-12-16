// A5 trend og random walk-test (Lo & MacKinlay 1988, heteroskedasticitets-robust z*).
import { mean, normCdf } from "./math";

export interface VarianceRatio {
  q: number;
  vr: number;
  z: number;
  /** Tosidet p-værdi */
  p: number;
}

export function varianceRatio(r: number[], q: number): VarianceRatio | null {
  const n = r.length;
  if (n < 10 * q || q < 2) return null;
  const mu = mean(r);
  const d = r.map((x) => x - mu);
  const s1 = d.reduce((s, x) => s + x * x, 0) / (n - 1);
  let sq = 0;
  for (let t = q - 1; t < n; t++) {
    let s = 0;
    for (let k = 0; k < q; k++) s += r[t - k];
    sq += (s - q * mu) ** 2;
  }
  const m = q * (n - q + 1) * (1 - q / n);
  const vr = sq / m / s1;
  // θ* = Σ_j [2(q−j)/q]² δ_j
  const den = d.reduce((s, x) => s + x * x, 0) ** 2;
  let theta = 0;
  for (let j = 1; j < q; j++) {
    let num = 0;
    for (let t = j; t < n; t++) num += d[t] * d[t] * d[t - j] * d[t - j];
    theta += ((2 * (q - j)) / q) ** 2 * ((n * num) / den);
  }
  const z = (vr - 1) / Math.sqrt(theta / n);
  return { q, vr, z, p: 2 * (1 - normCdf(Math.abs(z))) };
}

/** 12-1-måneders momentum: afkast fra t−252 til t−21. */
export function mom12_1(c: ArrayLike<number>): number | null {
  const n = c.length;
  return n > 252 ? c[n - 22] / c[n - 253] - 1 : null;
}

/** (close − SMA200) / ATR14 (Wilder). */
export function distSmaAtr(h: ArrayLike<number>, l: ArrayLike<number>, c: ArrayLike<number>, len = 200, atrLen = 14): number | null {
  const n = c.length;
  if (n < len + 1) return null;
  let s = 0;
  for (let i = n - len; i < n; i++) s += c[i];
  const smaV = s / len;
  let atr = 0;
  for (let i = 1; i <= atrLen; i++) atr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  atr /= atrLen;
  for (let i = atrLen + 1; i < n; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    atr = (atr * (atrLen - 1) + tr) / atrLen;
  }
  return atr > 0 ? (c[n - 1] - smaV) / atr : null;
}

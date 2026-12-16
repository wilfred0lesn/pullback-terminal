// A2 markedsrisiko mod benchmark: OLS med White (HC1) standardfejl.
import { ANN, est, mean } from "./math";
import type { Est } from "./types";

/** Simple dagsafkast parret på fælles datoer (dag i og forrige fælles dag). */
export function alignedReturns(
  d1: string[],
  c1: ArrayLike<number>,
  d2: string[],
  c2: ArrayLike<number>,
): { d: string[]; y: number[]; x: number[] } {
  const m2 = new Map<string, number>();
  d2.forEach((d, i) => m2.set(d, c2[i]));
  const d: string[] = [];
  const y: number[] = [];
  const x: number[] = [];
  let prevY: number | null = null;
  let prevX: number | null = null;
  for (let i = 0; i < d1.length; i++) {
    const bx = m2.get(d1[i]);
    if (bx === undefined) continue;
    if (prevY !== null && prevX !== null) {
      d.push(d1[i]);
      y.push(c1[i] / prevY - 1);
      x.push(bx / prevX - 1);
    }
    prevY = c1[i];
    prevX = bx;
  }
  return { d, y, x };
}

export interface Regression {
  beta: Est;
  alphaAnn: Est;
  corr: number;
  r2: number;
  idioVol: number;
  n: number;
  intercept: number;
}

export function regress(y: number[], x: number[]): Regression | null {
  const n = y.length;
  if (n < 60 || x.length !== n) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i] - mx) ** 2;
    sxy += (x[i] - mx) * (y[i] - my);
    syy += (y[i] - my) ** 2;
  }
  if (!(sxx > 0) || !(syy > 0)) return null;
  const b = sxy / sxx;
  const a = my - b * mx;
  const e = y.map((yi, i) => yi - a - b * x[i]);
  // HC1 sandwich: (X'X)^-1 X' diag(e²) X (X'X)^-1 · n/(n−2)
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let sx = 0;
  let sx2 = 0;
  for (let i = 0; i < n; i++) {
    const e2 = e[i] * e[i];
    s0 += e2;
    s1 += e2 * x[i];
    s2 += e2 * x[i] * x[i];
    sx += x[i];
    sx2 += x[i] * x[i];
  }
  const det = n * sx2 - sx * sx;
  const inv = [
    [sx2 / det, -sx / det],
    [-sx / det, n / det],
  ];
  const M = [
    [s0, s1],
    [s1, s2],
  ];
  const mul = (A: number[][], B: number[][]) => A.map((r) => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j]));
  const V = mul(mul(inv, M), inv).map((r) => r.map((v) => (v * n) / (n - 2)));
  const corr = sxy / Math.sqrt(sxx * syy);
  const sse = e.reduce((s, v) => s + v * v, 0);
  return {
    beta: est(b, Math.sqrt(V[1][1])),
    alphaAnn: est(a * ANN, Math.sqrt(V[0][0]) * ANN),
    corr,
    r2: corr * corr,
    idioVol: Math.sqrt(sse / (n - 2)) * Math.sqrt(ANN),
    n,
    intercept: a,
  };
}

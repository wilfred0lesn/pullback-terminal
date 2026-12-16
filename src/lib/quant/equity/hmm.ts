// A6 2-tilstands Gaussisk HMM (Baum-Welch med skalering). Kun beskrivende — aldrig et handelsfilter.
import { mean, variance } from "./math";

export interface HmmFit {
  mu: [number, number];
  var: [number, number];
  /** Overgangsmatrix A[i][j] = P(j | i) */
  A: [[number, number], [number, number]];
  /** Filtreret (kausal) P(tilstand = høj vol | data til og med t) */
  pHighFiltered: number[];
  high: 0 | 1;
  logLik: number;
  iters: number;
  converged: boolean;
}

const npdf = (x: number, m: number, v: number) => Math.exp(-((x - m) ** 2) / (2 * v)) / Math.sqrt(2 * Math.PI * v);

export function fitHmm2(rRaw: number[], maxIter = 300, tol = 1e-7, minN = 299): HmmFit | null {
  const n = rRaw.length;
  if (n < minN) return null;
  const r = rRaw.map((x) => x * 100);
  const v0 = variance(r);
  const m0 = mean(r);
  let mu: [number, number] = [m0, m0];
  let vr: [number, number] = [v0 * 0.5, v0 * 2];
  let A: [[number, number], [number, number]] = [
    [0.98, 0.02],
    [0.05, 0.95],
  ];
  let pi: [number, number] = [0.5, 0.5];
  let prevLL = -Infinity;
  let it = 0;
  let converged = false;
  const alpha = Array.from({ length: n }, () => [0, 0]);
  const beta = Array.from({ length: n }, () => [0, 0]);
  const scale = new Array<number>(n);
  let ll = -Infinity;
  for (; it < maxIter; it++) {
    // Forward
    for (let t = 0; t < n; t++) {
      const b0 = npdf(r[t], mu[0], vr[0]);
      const b1 = npdf(r[t], mu[1], vr[1]);
      let a0: number;
      let a1: number;
      if (t === 0) {
        a0 = pi[0] * b0;
        a1 = pi[1] * b1;
      } else {
        a0 = (alpha[t - 1][0] * A[0][0] + alpha[t - 1][1] * A[1][0]) * b0;
        a1 = (alpha[t - 1][0] * A[0][1] + alpha[t - 1][1] * A[1][1]) * b1;
      }
      const c = a0 + a1 || 1e-300;
      scale[t] = c;
      alpha[t][0] = a0 / c;
      alpha[t][1] = a1 / c;
    }
    ll = scale.reduce((s, c) => s + Math.log(c), 0);
    // Backward
    beta[n - 1][0] = 1;
    beta[n - 1][1] = 1;
    for (let t = n - 2; t >= 0; t--) {
      const b0 = npdf(r[t + 1], mu[0], vr[0]) * beta[t + 1][0];
      const b1 = npdf(r[t + 1], mu[1], vr[1]) * beta[t + 1][1];
      beta[t][0] = (A[0][0] * b0 + A[0][1] * b1) / scale[t + 1];
      beta[t][1] = (A[1][0] * b0 + A[1][1] * b1) / scale[t + 1];
    }
    // E-step
    const g0 = new Array<number>(n);
    const xi = [
      [0, 0],
      [0, 0],
    ];
    for (let t = 0; t < n; t++) {
      const x0 = alpha[t][0] * beta[t][0];
      const x1 = alpha[t][1] * beta[t][1];
      g0[t] = x0 / (x0 + x1);
      if (t < n - 1) {
        const b0 = npdf(r[t + 1], mu[0], vr[0]) * beta[t + 1][0];
        const b1 = npdf(r[t + 1], mu[1], vr[1]) * beta[t + 1][1];
        const e = [
          [alpha[t][0] * A[0][0] * b0, alpha[t][0] * A[0][1] * b1],
          [alpha[t][1] * A[1][0] * b0, alpha[t][1] * A[1][1] * b1],
        ];
        const s = e[0][0] + e[0][1] + e[1][0] + e[1][1];
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) xi[i][j] += e[i][j] / s;
      }
    }
    // M-step
    pi = [g0[0], 1 - g0[0]];
    const row0 = xi[0][0] + xi[0][1];
    const row1 = xi[1][0] + xi[1][1];
    A = [
      [xi[0][0] / row0, xi[0][1] / row0],
      [xi[1][0] / row1, xi[1][1] / row1],
    ];
    let w0 = 0;
    let w1 = 0;
    let s0 = 0;
    let s1 = 0;
    for (let t = 0; t < n; t++) {
      w0 += g0[t];
      w1 += 1 - g0[t];
      s0 += g0[t] * r[t];
      s1 += (1 - g0[t]) * r[t];
    }
    mu = [s0 / w0, s1 / w1];
    let q0 = 0;
    let q1 = 0;
    for (let t = 0; t < n; t++) {
      q0 += g0[t] * (r[t] - mu[0]) ** 2;
      q1 += (1 - g0[t]) * (r[t] - mu[1]) ** 2;
    }
    vr = [Math.max(q0 / w0, 1e-6), Math.max(q1 / w1, 1e-6)];
    if (Math.abs(ll - prevLL) < tol * Math.abs(ll)) {
      converged = true;
      break;
    }
    prevLL = ll;
  }
  const high: 0 | 1 = vr[1] >= vr[0] ? 1 : 0;
  return {
    mu: [mu[0] / 100, mu[1] / 100],
    var: [vr[0] / 1e4, vr[1] / 1e4],
    A,
    pHighFiltered: alpha.map((a) => a[high]),
    high,
    logLik: ll,
    iters: it,
    converged,
  };
}

/** Er fittet brugbart: konvergeret, tydeligt adskilte tilstande, og begge tilstande besøgt. */
export function hmmUsable(f: HmmFit): boolean {
  const lo = Math.min(f.var[0], f.var[1]);
  const hi = Math.max(f.var[0], f.var[1]);
  const occHigh = mean(f.pHighFiltered);
  return f.converged && hi / lo > 1.5 && occHigh > 0.05 && occHigh < 0.95 && f.A[0][0] < 0.9999 && f.A[1][1] < 0.9999;
}

// Round 4 · statistics: Sharpe, Newey-West, stationary bootstrap, Romano-Wolf stepdown, correlation clustering,
// PBO via CSCV, CPCV splits. Deterministic (seeded).
import { normCdf } from "../../research/inference";

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mean = (x: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i];
  return x.length ? s / x.length : NaN;
};

export function sd(x: ArrayLike<number>): number {
  const m = mean(x);
  let s = 0;
  for (let i = 0; i < x.length; i++) s += (x[i] - m) ** 2;
  return x.length > 1 ? Math.sqrt(s / (x.length - 1)) : NaN;
}

/** Annualised Sharpe of daily returns (252). */
export const sharpe = (x: ArrayLike<number>) => (mean(x) / sd(x)) * Math.sqrt(252);

/** Newey-West standard error of the mean with Bartlett weights. */
export function nwSe(x: ArrayLike<number>, lags = 21): number {
  const n = x.length;
  const m = mean(x);
  const g = (k: number) => {
    let s = 0;
    for (let i = k; i < n; i++) s += (x[i] - m) * (x[i - k] - m);
    return s / n;
  };
  let v = g(0);
  for (let k = 1; k <= lags; k++) v += 2 * (1 - k / (lags + 1)) * g(k);
  return Math.sqrt(Math.max(v, 0) / n);
}

/** Stationary bootstrap (Politis & Romano 1994) index sequence of length T with mean block length b. */
export function stationaryIdx(T: number, b: number, u: () => number, n = T): Int32Array {
  const out = new Int32Array(T);
  let i = Math.floor(u() * n);
  for (let t = 0; t < T; t++) {
    if (t > 0) i = u() < 1 / b ? Math.floor(u() * n) : (i + 1) % n;
    out[t] = i;
  }
  return out;
}

/** One-sided bootstrap p-value for mean > 0 (stationary bootstrap of the centred series). */
export function bootPMeanPositive(x: ArrayLike<number>, B = 10000, b = 21, seed = 20261117): number {
  const n = x.length;
  const m = mean(x);
  const u = rng(seed);
  let ge = 0;
  for (let k = 0; k < B; k++) {
    const idx = stationaryIdx(n, b, u);
    let s = 0;
    for (let t = 0; t < n; t++) s += x[idx[t]] - m;
    if (s / n >= m) ge++;
  }
  return (ge + 1) / (B + 1);
}

/** Romano-Wolf stepdown max-t (one-sided H0: mean ≤ 0) with joint stationary bootstrap; NW-studentised. */
export function romanoWolf(series: ArrayLike<number>[], B = 5000, b = 21, seed = 20261117): { t: number[]; p: number[] } {
  const N = series.length;
  const T = series[0].length;
  const m = series.map(mean);
  const se = series.map((x) => nwSe(x));
  const tObs = m.map((v, j) => v / se[j]);
  const u = rng(seed);
  const tBoot: Float64Array[] = Array.from({ length: B }, () => new Float64Array(N));
  for (let k = 0; k < B; k++) {
    const idx = stationaryIdx(T, b, u);
    for (let j = 0; j < N; j++) {
      const x = series[j];
      let s = 0;
      for (let t = 0; t < T; t++) s += x[idx[t]];
      tBoot[k][j] = (s / T - m[j]) / se[j];
    }
  }
  const order = [...tObs.keys()].sort((a, c) => tObs[c] - tObs[a]);
  const p = new Array(N).fill(1);
  let prev = 0;
  for (let step = 0; step < N; step++) {
    const rem = order.slice(step);
    const top = order[step];
    let ge = 0;
    for (let k = 0; k < B; k++) {
      let mx = -Infinity;
      for (const j of rem) if (tBoot[k][j] > mx) mx = tBoot[k][j];
      if (mx >= tObs[top]) ge++;
    }
    const pv = Math.max(prev, (ge + 1) / (B + 1));
    p[top] = pv;
    prev = pv;
  }
  return { t: tObs, p };
}

/** Pearson correlation. */
export function corr(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ma = mean(a);
  const mb = mean(b);
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Average-linkage clustering on correlation; merge while the highest average between-cluster correlation ≥ cut. */
export function clusterByCorr(series: ArrayLike<number>[], cut = 0.5): number[][] {
  const N = series.length;
  const C = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i === j ? 1 : corr(series[i], series[j]))));
  let clusters = Array.from({ length: N }, (_, i) => [i]);
  for (;;) {
    let best = -Infinity;
    let bi = -1;
    let bj = -1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        let s = 0;
        for (const a of clusters[i]) for (const b of clusters[j]) s += C[a][b];
        const avg = s / (clusters[i].length * clusters[j].length);
        if (avg > best) {
          best = avg;
          bi = i;
          bj = j;
        }
      }
    if (bi < 0 || best < cut) break;
    clusters = [...clusters.filter((_, k) => k !== bi && k !== bj), [...clusters[bi], ...clusters[bj]]];
  }
  return clusters;
}

/** Participation-ratio effective number from the correlation eigenvalues (power iteration not needed: trace formula). */
export function effectiveN(series: ArrayLike<number>[]): number {
  const N = series.length;
  let sumSq = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) sumSq += (i === j ? 1 : corr(series[i], series[j])) ** 2;
  return (N * N) / sumSq; // (Σλ)² / Σλ² with Σλ = N and Σλ² = ||C||_F²
}

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < n; i++) {
      cur.push(i);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/** PBO via CSCV (Bailey, Borwein, López de Prado & Zhu): S contiguous blocks, all C(S, S/2) splits, metric Sharpe. */
export function pboCscv(series: ArrayLike<number>[], S = 16): { pbo: number; logits: number[]; slope: number; pOosNeg: number; splits: number } {
  const N = series.length;
  const T = series[0].length;
  const size = Math.floor(T / S);
  const off = T - size * S; // drop the remainder at the start
  // per-block sums and sums of squares per series
  const sum = series.map((x) => Array.from({ length: S }, (_, s) => {
    let a = 0;
    for (let t = off + s * size; t < off + (s + 1) * size; t++) a += x[t];
    return a;
  }));
  const sq = series.map((x) => Array.from({ length: S }, (_, s) => {
    let a = 0;
    for (let t = off + s * size; t < off + (s + 1) * size; t++) a += x[t] * x[t];
    return a;
  }));
  const sr = (j: number, blocks: number[]) => {
    let a = 0;
    let b = 0;
    for (const s of blocks) {
      a += sum[j][s];
      b += sq[j][s];
    }
    const n = blocks.length * size;
    const m = a / n;
    const v = (b - n * m * m) / (n - 1);
    return v > 0 ? m / Math.sqrt(v) : 0;
  };
  const combs = combinations(S, S / 2);
  const logits: number[] = [];
  const isB: number[] = [];
  const oosB: number[] = [];
  let neg = 0;
  for (const is of combs) {
    const set = new Set(is);
    const oos = [...Array(S).keys()].filter((s) => !set.has(s));
    const isSr = Array.from({ length: N }, (_, j) => sr(j, is));
    const oosSr = Array.from({ length: N }, (_, j) => sr(j, oos));
    let best = 0;
    for (let j = 1; j < N; j++) if (isSr[j] > isSr[best]) best = j;
    // relative rank of the IS-best in OOS (1 = worst … N = best), ω = rank / (N + 1)
    let rank = 1;
    for (let j = 0; j < N; j++) if (oosSr[j] < oosSr[best]) rank++;
    const w = rank / (N + 1);
    logits.push(Math.log(w / (1 - w)));
    isB.push(isSr[best]);
    oosB.push(oosSr[best]);
    if (oosSr[best] < 0) neg++;
  }
  const mi = mean(isB);
  const mo = mean(oosB);
  let cov = 0;
  let vv = 0;
  for (let i = 0; i < isB.length; i++) {
    cov += (isB[i] - mi) * (oosB[i] - mo);
    vv += (isB[i] - mi) ** 2;
  }
  return { pbo: logits.filter((l) => l <= 0).length / logits.length, logits, slope: vv > 0 ? cov / vv : NaN, pOosNeg: neg / combs.length, splits: combs.length };
}

/** CPCV splits: G contiguous groups, k test groups; train masks with purge (before each test group) and embargo (after). */
export function cpcvSplits(T: number, G = 10, k = 2, purge = 21, embargo = 21): { test: number[]; train: Uint8Array; groupOf: Int32Array }[] {
  const size = Math.floor(T / G);
  const groupOf = new Int32Array(T);
  for (let t = 0; t < T; t++) groupOf[t] = Math.min(G - 1, Math.floor(t / size));
  return combinations(G, k).map((test) => {
    const train = new Uint8Array(T).fill(1);
    for (const g of test) {
      const start = groupOf.indexOf(g);
      let end = start;
      while (end + 1 < T && groupOf[end + 1] === g) end++;
      for (let t = Math.max(0, start - purge); t <= Math.min(T - 1, end + embargo); t++) train[t] = 0;
    }
    return { test, train, groupOf };
  });
}

/**
 * Assemble CPCV backtest paths: each group appears in test in C(G−1, k−1) splits; path p takes, for every group,
 * the p-th split in which that group was tested. Returns per path the list of (split index, group).
 */
export function cpcvPaths(G = 10, k = 2): { split: number; group: number }[][] {
  const combs = combinations(G, k);
  const perGroup: number[][] = Array.from({ length: G }, () => []);
  combs.forEach((c, i) => c.forEach((g) => perGroup[g].push(i)));
  const nPaths = perGroup[0].length;
  return Array.from({ length: nPaths }, (_, p) => Array.from({ length: G }, (_, g) => ({ split: perGroup[g][p], group: g })));
}

/** One-sided p from a normal approximation (for HAC t-stats). */
export const pFromT = (t: number) => 1 - normCdf(t);

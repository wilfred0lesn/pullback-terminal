// F2 pass-følsomhed, F3 Kelly-reference, F4 vol-kontekst pr. FX-par, F5 usikkerhed ved FX-statistik.
// Rene funktioner, kun information: intet her ændrer signal, parametre eller sizing.
import { signed, usd } from "../format";
import { annVol, fitGarch, forecastVar, halfLife, simulateVolBands, volPercentile } from "./equity/garch";
import { rng } from "./equity/math";
import type { AnalysisPanel, StatRow } from "./equity/types";
import { simulateChallenge, type McInput } from "./montecarlo";

/** Bump når fxVolContext/riskref-output ændres, så kalderens cache ikke serverer forældede tal. */
export const RISKREF_VERSION = "1.0";

const Z = 1.959964;

// ── F5 ────────────────────────────────────────────────────────────────────────

/** Wilson-interval for en andel. */
export function wilson(k: number, n: number): [number, number] | null {
  if (n <= 0) return null;
  const p = k / n;
  const z2 = Z * Z;
  const c = (p + z2 / (2 * n)) / (1 + z2 / n);
  const h = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

function pfOf(r: ArrayLike<number>): number {
  let w = 0;
  let l = 0;
  for (let i = 0; i < r.length; i++) {
    if (r[i] > 0) w += r[i];
    else l -= r[i];
  }
  return l > 0 ? w / l : NaN;
}

/** Percentil-bootstrap (deterministisk) for en statistik. */
export function bootstrapCI(r: number[], stat: (x: Float64Array) => number, B = 2000, seed = 11): [number, number] | null {
  const n = r.length;
  if (n < 10) return null;
  const u = rng(seed);
  const s = new Float64Array(n);
  const out: number[] = [];
  for (let b = 0; b < B; b++) {
    for (let i = 0; i < n; i++) s[i] = r[Math.floor(u() * n)];
    const v = stat(s);
    if (Number.isFinite(v)) out.push(v);
  }
  if (out.length < B * 0.9) return null;
  out.sort((a, b) => a - b);
  return [out[Math.floor(0.025 * (out.length - 1))], out[Math.ceil(0.975 * (out.length - 1))]];
}

export interface RStatsCI {
  n: number;
  expR: number;
  expSe: number;
  expCI: [number, number];
  t: number;
  win: number;
  winCI: [number, number];
  pf: number;
  pfCI: [number, number] | null;
}

export function rStatsCI(r: number[]): RStatsCI | null {
  const n = r.length;
  if (n < 10) return null;
  const m = r.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  const se = sd / Math.sqrt(n);
  const k = r.filter((x) => x > 0).length;
  return {
    n,
    expR: m,
    expSe: se,
    expCI: [m - Z * se, m + Z * se],
    t: m / se,
    win: k / n,
    winCI: wilson(k, n)!,
    pf: pfOf(r),
    pfCI: bootstrapCI(r, pfOf),
  };
}

/** Stat-rækker til BTST/PORT: hvert tal med sit 95 %-interval. */
export function rStatsRows(s: RStatsCI): StatRow[] {
  return [
    { label: "Trades", value: s.n, unit: "", digits: 0 },
    { label: "E[R]", value: s.expR, unit: "", digits: 3, ci: s.expCI, se: s.expSe, hint: `t = ${s.t.toFixed(2)}` },
    { label: "Win rate", value: s.win * 100, unit: "%", digits: 1, ci: [s.winCI[0] * 100, s.winCI[1] * 100], hint: "Wilson interval" },
    { label: "Profit factor", value: s.pf, unit: "x", digits: 2, ...(s.pfCI ? { ci: s.pfCI } : {}), hint: "bootstrap interval" },
  ];
}

// ── F2 ────────────────────────────────────────────────────────────────────────

export interface SensPoint {
  expR: number;
  pPass: number;
  pDead: number;
  medYears: number;
}

/**
 * P(pass) som funktion af den sande E[R]. Bruger den eksisterende CPPI-simulator (præcis terminalens
 * sizing-regel) og forskyder alle R med samme konstant; samme seed i alle punkter (common random numbers),
 * så kurven ikke er støjet. `center`/`se` er det estimerede E[R] og dets standardfejl.
 */
export function passSensitivity(base: McInput, center: number, se: number, steps = 13): { points: SensPoint[]; ci: [number, number] } {
  const g = passSensitivityGrid(base, center, se, steps);
  return { points: g.es.map((e) => passSensitivityPoint(base, g.m0, e)), ci: g.ci };
}

/** Gitteret af sande E[R] som passSensitivity simulerer (delt med den progressive worker-udgave). */
export function passSensitivityGrid(base: McInput, center: number, se: number, steps = 13): { es: number[]; m0: number; ci: [number, number] } {
  const m0 = base.samples.reduce((a, s) => a + s.r, 0) / Math.max(1, base.samples.length);
  const lo = center - Z * se;
  const hi = center + Z * se;
  const span = Math.max(hi - lo, 0.02);
  const a = lo - 0.15 * span;
  const b = hi + 0.15 * span;
  const es: number[] = [];
  for (let i = 0; i < steps; i++) es.push(a + ((b - a) * i) / (steps - 1));
  return { es, m0, ci: [lo, hi] };
}

/** Ét punkt på kurven: CPPI-simulatoren med alle R forskudt, så middel-R bliver `e`. */
export function passSensitivityPoint(base: McInput, m0: number, e: number): SensPoint {
  const res = simulateChallenge({ ...base, keep: 0, samples: base.samples.map((s) => ({ ...s, r: s.r + (e - m0) })) });
  return { expR: e, pPass: res.pPass, pDead: res.pDead, medYears: res.medYearsToPass };
}

export function passSensitivityPanel(s: { points: SensPoint[]; ci: [number, number] }, center: number, horizonYears: number): AnalysisPanel {
  const at = (e: number) => {
    const p = s.points;
    for (let i = 1; i < p.length; i++)
      if (p[i].expR >= e) {
        const w = (e - p[i - 1].expR) / (p[i].expR - p[i - 1].expR);
        return p[i - 1].pPass + w * (p[i].pPass - p[i - 1].pPass);
      }
    return p[p.length - 1].pPass;
  };
  const pc = (x: number) => +(x * 100).toFixed(1);
  return {
    id: "pass-sens",
    title: "Chance to pass against the uncertainty in the edge",
    status: s.points.length ? "ok" : "insufficient",
    ...(s.points.length ? {} : { reason: "short-history" as const }),
    note:
      `The same CPPI simulator as the Monte Carlo panel, run for different true E[R] within (and slightly outside) the 95% interval for the edge. ` +
      `Horizon ${horizonYears.toFixed(1)} years. The distance between the ends of the curve shows how much the chance to pass depends on something we do not know yet.`,
    views: [
      {
        kind: "stats",
        rows: [
          { label: "P(pass) at the estimated E[R]", value: pc(at(center)), unit: "%", digits: 0, hint: `E[R] ${signed(center, 3)} R` },
          { label: "P(pass) at the lower 95% limit", value: pc(at(s.ci[0])), unit: "%", digits: 0, hint: `${signed(s.ci[0], 3)} R` },
          { label: "P(pass) at the upper 95% limit", value: pc(at(s.ci[1])), unit: "%", digits: 0, hint: `${signed(s.ci[1], 3)} R` },
        ],
      },
      {
        kind: "line",
        d: s.points.map((p) => `${signed(p.expR, 3)} R`),
        series: [
          { name: "P(pass) %", v: s.points.map((p) => pc(p.pPass)), color: "amber" },
          { name: "P(dead buffer) %", v: s.points.map((p) => pc(p.pDead)), color: "dim" },
        ],
        unit: "%",
      },
    ],
  };
}

// ── F3 ────────────────────────────────────────────────────────────────────────

/** Kelly-andel af kapitalgrundlaget pr. 1R: argmax Σ ln(1 + f·r). Domæne f < 1/|min r|. */
export function kellyFraction(r: ArrayLike<number>): number {
  let minR = 0;
  for (let i = 0; i < r.length; i++) minR = Math.min(minR, r[i]);
  const fMax = minR < 0 ? (1 / -minR) * 0.999 : 10;
  const g1 = (f: number) => {
    let s = 0;
    for (let i = 0; i < r.length; i++) s += r[i] / (1 + f * r[i]);
    return s;
  };
  if (g1(0) <= 0) return 0;
  let lo = 0;
  let hi = fMax;
  if (g1(hi) > 0) return hi;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (g1(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface KellyRef {
  fStar: number;
  fApprox: number;
  ci: [number, number] | null;
  /** Kontoens nuværende risiko pr. handel i $ */
  riskUsd: number;
  bufferUsd: number;
  accountUsd: number;
}

export function kellyRef(r: number[], riskUsd: number, bufferUsd: number, accountUsd: number): KellyRef | null {
  if (r.length < 30) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1);
  return { fStar: kellyFraction(r), fApprox: Math.max(0, m / v), ci: bootstrapCI(r, kellyFraction, 1000, 5), riskUsd, bufferUsd, accountUsd };
}

export function kellyPanel(k: KellyRef | null): AnalysisPanel {
  const base = { id: "kelly", title: "Kelly reference (not sizing)" };
  if (!k) return { ...base, status: "insufficient", reason: "short-history", note: "Needs at least 30 trades.", views: [] };
  const pc = (x: number) => +(x * 100).toFixed(2);
  const curAcct = k.riskUsd / k.accountUsd;
  const curBuf = k.bufferUsd > 0 ? k.riskUsd / k.bufferUsd : NaN;
  return {
    ...base,
    status: "ok",
    note:
      "Kelly is the risk per trade that maximises the long-term growth of the capital. It does not maximise the chance to pass a challenge (two barriers: target and floor), and it assumes that the edge is known. " +
      "The uncertainty in the edge makes the interval wide, and the lower limit is often 0. Shown against two capital bases: the whole account and the buffer above the floor, which is what can really be lost.",
    views: [
      {
        kind: "stats",
        rows: [
          { label: "Kelly f* (share per 1 R)", value: pc(k.fStar), unit: "%", digits: 2, ...(k.ci ? { ci: [pc(k.ci[0]), pc(k.ci[1])] as [number, number] } : {}), hint: `≈ μ/σ² = ${pc(k.fApprox).toFixed(2)}%` },
          { label: "Half Kelly", value: pc(k.fStar / 2), unit: "%", digits: 2 },
          { label: "Your risk · of the account", value: pc(curAcct), unit: "%", digits: 2, tone: curAcct > k.fStar / 2 ? "amber" : null, hint: `${usd(k.riskUsd, 0)} of ${usd(k.accountUsd, 0)}` },
          { label: "Your risk · of the buffer", value: Number.isFinite(curBuf) ? pc(curBuf) : null, unit: "%", digits: 1, tone: curBuf > k.fStar / 2 ? "amber" : null, hint: `${usd(k.riskUsd, 0)} of ${usd(k.bufferUsd, 0)}` },
        ],
      },
    ],
  };
}

// ── F4 ────────────────────────────────────────────────────────────────────────

export interface FxVolCtx {
  sym: string;
  volNow: number;
  vol21: number;
  vol21Lo: number;
  vol21Hi: number;
  pctile: number;
  halfLife: number | null;
}

/** GARCH-vol-kontekst for ét FX-par fra daglige closes. Kun visning — aldrig et filter. */
export function fxVolContext(sym: string, closes: number[]): FxVolCtx | null {
  const r: number[] = [];
  for (let i = Math.max(1, closes.length - 1260); i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  const g = fitGarch(r, 499);
  if (!g || !g.converged) return null;
  const b = simulateVolBands(g, 21, 500, 3);
  return { sym, volNow: annVol(g.sigma2[g.sigma2.length - 1]), vol21: annVol(forecastVar(g, 21)), vol21Lo: b.lo[20], vol21Hi: b.hi[20], pctile: volPercentile(g), halfLife: halfLife(g.persistence) };
}

export function fxVolPanel(rows: (FxVolCtx | null)[], syms: string[]): AnalysisPanel {
  const ok = rows.filter((x): x is FxVolCtx => x !== null);
  return {
    id: "fx-vol",
    title: "Volatility context (GARCH) by pair",
    status: ok.length ? "ok" : "insufficient",
    ...(ok.length ? {} : { reason: "no-convergence" as const }),
    note:
      "Conditional volatility now and a forecast for the next 21 days (95% of simulated outcomes), with the percentile against the latest 5 years. Information only: vol filters were tested and rejected in round 3, so this does not affect signals." +
      (ok.length < syms.length ? ` No usable fit for: ${syms.filter((s) => !ok.some((o) => o.sym === s)).join(", ")}.` : ""),
    views: [
      {
        kind: "stats",
        rows: ok.map((o) => ({
          label: o.sym,
          value: +(o.vol21 * 100).toFixed(2),
          unit: "%" as const,
          digits: 1,
          ci: [+(o.vol21Lo * 100).toFixed(2), +(o.vol21Hi * 100).toFixed(2)] as [number, number],
          tone: o.pctile > 0.9 ? ("amber" as const) : null,
          hint: `now ${(o.volNow * 100).toFixed(1)}% · percentile ${(o.pctile * 100).toFixed(0)}${o.halfLife ? ` · half-life ${o.halfLife.toFixed(0)} d` : ""}`,
        })),
      },
    ],
  };
}

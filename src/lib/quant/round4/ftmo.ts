// Round 4 · FTMO account simulator on daily streams (protocol ftmo + sizing).
// Equity in fractions of the initial balance. Deterministic given the day-index paths.
import type { Stream } from "./stream";
import { rng, stationaryIdx } from "./stats";

export interface NormStream {
  id: string;
  dates: string[];
  ok: Uint8Array;
  ret: Float64Array;
  worst: Float64Array;
  gross: Float64Array;
  closeCost: Float64Array;
  contRet: Float64Array;
  contClose: Float64Array;
  tradeFloat: Float64Array;
  active: Uint8Array;
  /** S_t: 2 × the largest intraday loss so far at unit exposure (expanding, min 252 obs) */
  stress: Float64Array;
}

/** Normalise to 10 % annual vol with expanding realised vol through t−1 (min 252 obs from the first active day). */
export function normalize(s: Stream, target = 0.1, minObs = 252): NormStream {
  const n = s.dates.length;
  const out: NormStream = {
    id: s.id,
    dates: s.dates,
    ok: new Uint8Array(n),
    ret: new Float64Array(n),
    worst: new Float64Array(n),
    gross: new Float64Array(n),
    closeCost: new Float64Array(n),
    contRet: new Float64Array(n),
    contClose: new Float64Array(n),
    tradeFloat: new Float64Array(n),
    active: s.active,
    stress: new Float64Array(n).fill(NaN),
  };
  const first = s.active.findIndex((a) => a === 1);
  if (first < 0) return out;
  let k1 = 0;
  let sum = 0;
  let sum2 = 0;
  let maxW = 0;
  for (let t = first; t < n; t++) {
    if (k1 >= minObs) {
      const m = sum / k1;
      const v = (sum2 - k1 * m * m) / (k1 - 1);
      const k = v > 0 ? target / Math.sqrt(v * 252) : 0;
      if (k > 0) {
        out.ok[t] = 1;
        out.ret[t] = k * s.ret[t];
        out.worst[t] = k * s.worst[t];
        out.gross[t] = k * s.gross[t];
        out.closeCost[t] = k * s.closeCost[t];
        out.contRet[t] = k * s.contRet[t];
        out.contClose[t] = k * s.contClose[t];
        out.tradeFloat[t] = k * s.tradeFloat[t];
        out.stress[t] = 2 * maxW * k;
      }
    }
    // update with day t (raw units) after use
    sum += s.ret[t];
    sum2 += s.ret[t] * s.ret[t];
    k1++;
    maxW = Math.max(maxW, -s.worst[t]);
  }
  return out;
}

export interface Sizing {
  sigmaCap: number;
  kappa: 0 | 1;
}
export const SIZING_GRID: Sizing[] = [0.05, 0.08, 0.12].flatMap((sigmaCap) => [0, 1].map((kappa) => ({ sigmaCap, kappa: kappa as 0 | 1 })));

export const FTMO = { fee: 0.017, split: 0.8, maxLoss: 0.1, dayLoss: 0.05, safety: 0.0015, targets: [0.1, 0.05], minDays: 4, realiseAt: -0.015, lev: 30 };

export interface RunResult {
  /** day (1-based within the run) when phase 1 / phase 2 passed in the FIRST attempt, Infinity if not */
  p1: number;
  p2: number;
  /** breach in the first attempt: "daily" | "max" | null, and the day */
  breach: "daily" | "max" | null;
  breachDay: number;
  /** worst intraday loss vs the midnight balance (fraction of initial) over the first attempt */
  worstDay: number;
  payouts: number;
  refunds: number;
  fees: number;
  fundedMonths: number;
}

/**
 * Simulate one path of day indices (into the NormStream). `monthEnd(j)` says whether path day j closes a month.
 * Runs with restarts over the whole path; first-attempt statistics are reported separately.
 */
export function simulatePath(ns: NormStream, path: ArrayLike<number>, sizing: Sizing | ((t: number) => Sizing), monthEnd: (j: number) => boolean): RunResult {
  const F = FTMO;
  const res: RunResult = { p1: Infinity, p2: Infinity, breach: null, breachDay: Infinity, worstDay: 0, payouts: 0, refunds: 0, fees: F.fee, fundedMonths: 0 };
  let attempt = 1;
  let phase = 0; // 0, 1 = challenge phases, 2 = funded
  let E = 1;
  let contFloat = 0;
  let mid = 1;
  let days = 0;
  let firstPayout = true;
  const cushion0 = F.maxLoss - F.safety;
  const reset = () => {
    E = 1;
    contFloat = 0;
    mid = 1;
    days = 0;
  };
  for (let j = 0; j < path.length; j++) {
    const t = path[j];
    if (!ns.ok[t]) continue;
    const sz = typeof sizing === "function" ? sizing(t) : sizing;
    const cushion = E - (1 - F.maxLoss) - F.safety;
    let m = cushion > 0 ? (sz.sigmaCap / 0.1) * (sz.kappa ? Math.min(1, cushion / cushion0) : 1) : 0;
    const room = E - (mid - F.dayLoss) - F.safety;
    const S = ns.stress[t];
    if (S > 0) m = Math.min(m, Math.max(0, room) / S);
    if (ns.gross[t] > 0) m = Math.min(m, F.lev / ns.gross[t]);
    // intraday worst check
    const eWorst = E + m * ns.worst[t];
    const dayFloor = mid - F.dayLoss;
    const maxFloor = 1 - F.maxLoss;
    if (attempt === 1 && phase < 2) res.worstDay = Math.max(res.worstDay, mid - eWorst);
    let breach: "daily" | "max" | null = null;
    if (eWorst < Math.max(dayFloor, maxFloor)) breach = dayFloor >= maxFloor ? "daily" : "max";
    if (!breach) {
      E += m * ns.ret[t];
      contFloat += m * ns.contRet[t];
      if (E < maxFloor) breach = "max";
      else if (E < dayFloor) breach = "daily";
    }
    if (breach) {
      if (attempt === 1 && res.breach === null && phase < 2) {
        res.breach = breach;
        res.breachDay = j + 1;
      }
      // restart: new challenge with a new fee
      attempt++;
      phase = 0;
      res.fees += F.fee;
      reset();
      continue;
    }
    if (ns.active[t] && m > 0) days++;
    // loss realisation of continuous positions (2 sides × 2 × per-side cost)
    if (contFloat < F.realiseAt) {
      E -= 4 * m * ns.contClose[t];
      contFloat = 0;
    }
    const tradeFloatNow = m * ns.tradeFloat[t];
    if (phase < 2) {
      const target = 1 + F.targets[phase];
      const closeCost = 2 * m * ns.closeCost[t];
      if (E - closeCost >= target && days >= F.minDays) {
        if (attempt === 1) {
          if (phase === 0) res.p1 = j + 1;
          else res.p2 = j + 1;
        }
        phase++;
        reset();
        continue;
      }
    } else if (monthEnd(j)) {
      res.fundedMonths++;
      const closeCost = 2 * m * ns.closeCost[t];
      const profit = E - closeCost - 1;
      if (profit > 0) {
        res.payouts += F.split * profit;
        if (firstPayout) {
          res.refunds += F.fee;
          firstPayout = false;
        }
        reset();
        continue;
      }
    }
    mid = E - contFloat - tradeFloatNow; // balance (realised) at the coming Prague midnight
  }
  return res;
}

export interface FtmoMetrics {
  M1_6: number;
  M1_12: number;
  M2_6: number;
  M2_12: number;
  M3: number;
  M4: number;
  pDaily: number;
  pMax: number;
  worstDay50: number;
  worstDay95: number;
  worstDay99: number;
  paths: number;
}

function summarise(runs: RunResult[], horizonYears: number): FtmoMetrics {
  const n = runs.length;
  const share = (f: (r: RunResult) => boolean) => runs.filter(f).length / n;
  const wd = runs.map((r) => r.worstDay).sort((a, b) => a - b);
  const q = (p: number) => wd[Math.min(n - 1, Math.floor(p * (n - 1)))];
  const fundedMonths = runs.reduce((a, r) => a + r.fundedMonths, 0);
  const payouts = runs.reduce((a, r) => a + r.payouts, 0);
  return {
    M1_6: share((r) => r.p1 <= 126),
    M1_12: share((r) => r.p1 <= 252),
    M2_6: share((r) => r.p2 <= 126),
    M2_12: share((r) => r.p2 <= 252),
    M3: fundedMonths ? payouts / fundedMonths : 0,
    M4: runs.reduce((a, r) => a + r.payouts + r.refunds - r.fees, 0) / n / horizonYears,
    pDaily: share((r) => r.breach === "daily" && r.breachDay <= 252),
    pMax: share((r) => r.breach === "max" && r.breachDay <= 252),
    worstDay50: q(0.5),
    worstDay95: q(0.95),
    worstDay99: q(0.99),
    paths: n,
  };
}

/** Common bootstrap paths (CRN): stationary bootstrap over `pool` day indices, length H, fixed seed. */
export function bootstrapPaths(pool: number[], H: number, paths: number, seed = 20261117, block = 21): Int32Array[] {
  const u = rng(seed);
  return Array.from({ length: paths }, () => {
    const ix = stationaryIdx(H, block, u, pool.length);
    return Int32Array.from(ix, (i) => pool[i]);
  });
}

/** FTMO metrics by bootstrap (primary): months = every 21 path days. */
export function ftmoBootstrap(ns: NormStream, paths: Int32Array[], sz: Sizing | ((t: number) => Sizing)): FtmoMetrics {
  const runs = paths.map((p) => simulatePath(ns, p, sz, (j) => (j + 1) % 21 === 0));
  return summarise(runs, paths[0].length / 252);
}

/** FTMO metrics on rolling monthly starts over the real history (secondary). */
export function ftmoRolling(ns: NormStream, from: number, to: number, sz: Sizing, H = 504): FtmoMetrics & { starts: number } {
  const runs: RunResult[] = [];
  for (let t = from; t <= to; t++) {
    if (t > from && ns.dates[t].slice(0, 7) === ns.dates[t - 1].slice(0, 7)) continue;
    if (t + H - 1 > to) break;
    const path = Int32Array.from({ length: H }, (_, k) => t + k);
    runs.push(simulatePath(ns, path, sz, (j) => j + 1 < H && ns.dates[path[j]].slice(0, 7) !== ns.dates[path[j + 1]].slice(0, 7)));
  }
  return { ...summarise(runs.length ? runs : [], H / 252), starts: runs.length };
}

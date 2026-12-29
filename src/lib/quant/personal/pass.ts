// MIN KANT: P(pass within N months) from the user's own R values.
// Day-by-day simulation: Poisson(λ) trades per trading day, block bootstrap of R, fixed risk in % of the account size,
// FTMO's daily loss limit and max loss. Deterministic (fixed seed) and returns only aggregates.
import { rng } from "../equity/math";
import type { AnalyzedTrade, PassCell, PassGrid, PassOpts } from "./types";

export const TRADING_DAYS_PER_MONTH = 21;
export const MIN_R_FOR_PASS = 5;

function poisson(u: () => number, lambda: number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = u();
  while (p > L) {
    k++;
    p *= u();
  }
  return k;
}

/** Weekdays (Mon–Fri) from the first open through the last close, at least 1. */
function tradingDays(at: AnalyzedTrade[]): number {
  if (!at.length) return 1;
  const a = Math.min(...at.map((t) => Date.parse(t.openTime.slice(0, 10) + "T00:00:00Z")));
  const b = Math.max(...at.map((t) => Date.parse(t.closeTime.slice(0, 10) + "T00:00:00Z")));
  let n = 0;
  for (let d = a; d <= b; d += 86400000) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return Math.max(1, n);
}

export function passGrid(at: AnalyzedTrade[], opts: PassOpts): PassGrid | null {
  const r = at.filter((t) => t.inR).map((t) => t.r!);
  const horizonMonths = opts.horizonMonths ?? 6;
  const edgeFracs = opts.edgeFracs ?? [1, 0.5, 0];
  const riskPcts = opts.riskPcts ?? [0.5, 1, 1.5, 2];
  const paths = opts.paths ?? 10000;
  const seed = opts.seed ?? 20261117;
  if (r.length < MIN_R_FOR_PASS || !(opts.accountSize > 0)) return null;

  const n = r.length;
  const meanR = r.reduce((a, b) => a + b, 0) / n;
  const real = at.filter((t) => !t.flags.includes("scratch")).length;
  const lambda = real / tradingDays(at);
  const days = Math.round(horizonMonths * TRADING_DAYS_PER_MONTH);
  const block = Math.max(1, Math.min(opts.block ?? 3, n));
  const acct = opts.accountSize;
  const target = opts.targetPct != null && Number.isFinite(opts.targetPct) ? acct * (1 + opts.targetPct / 100) : Infinity;
  const floor = acct * (1 - (opts.maxLossPct ?? 10) / 100);
  const dayPct = (opts.dayLossPct ?? 5) / 100;

  const cells: PassCell[] = [];
  for (const f of edgeFracs) {
    const rs = r.map((x) => x - (1 - f) * meanR);
    for (const rp of riskPcts) {
      // Same seed in every cell = common random numbers: the cells differ only by edge/risk
      const u = rng(seed);
      const riskUsd = (acct * rp) / 100;
      let pass = 0;
      let daily = 0;
      let max = 0;
      const passDays: number[] = [];
      for (let p = 0; p < paths; p++) {
        let eq = acct;
        let idx = 0;
        let left = 0;
        let end = 0;
        for (let d = 1; d <= days && !end; d++) {
          const start = eq;
          const limit = start - (opts.dayLossBase === "dayStart" ? start : acct) * dayPct;
          const k = poisson(u, lambda);
          for (let j = 0; j < k; j++) {
            if (left === 0) {
              idx = Math.floor(u() * n);
              left = block;
            }
            eq += rs[idx] * riskUsd;
            idx = (idx + 1) % n;
            left--;
            if (eq <= floor) {
              end = -2;
              max++;
              break;
            }
            if (eq <= limit) {
              end = -1;
              daily++;
              break;
            }
            if (eq >= target) {
              end = 1;
              pass++;
              passDays.push(d);
              break;
            }
          }
        }
      }
      passDays.sort((a, b) => a - b);
      cells.push({
        edgeFrac: f,
        riskPct: rp,
        pPass: pass / paths,
        pDaily: daily / paths,
        pMax: max / paths,
        pLose: (daily + max) / paths,
        pOpen: (paths - pass - daily - max) / paths,
        medDaysToPass: passDays.length ? passDays[passDays.length >> 1] : NaN,
      });
    }
  }

  const rp = at.filter((t) => t.riskPct != null).map((t) => t.riskPct!).sort((a, b) => a - b);
  const med = rp.length ? rp[rp.length >> 1] : null;
  const chosenRisk = med == null ? null : riskPcts.reduce((a, b) => (Math.abs(b - med) < Math.abs(a - med) ? b : a));
  const parts = [
    `${n} trades with known risk, average ${meanR >= 0 ? "+" : "−"}${Math.abs(meanR).toFixed(2)} R, about ${(lambda * TRADING_DAYS_PER_MONTH).toFixed(1)} trades a month.`,
    "Each trade risks a fixed percentage of the account size. Edge 50% is the standard estimate, because few trades almost always overstate the edge. Edge 0% shows what luck alone gives.",
    "Trades on the same day are simulated one at a time (not simultaneously), and FTMO's minimum of 4 trading days is not modelled.",
  ];
  if (n < 30) parts.unshift(`Too few trades to know your edge (${n}). The table shows what happens IF your history is representative, not what you can expect.`);
  return {
    horizonMonths,
    edgeFracs,
    riskPcts,
    cells,
    chosen: { riskPct: chosenRisk, edgeFrac: 0.5 },
    meanR,
    tradesPerDay: lambda,
    paths,
    seed,
    note: parts.join(" "),
  };
}

// Porteføljestatistik, korrelation og valutastyrke.

import { CURRENCIES, LIVE_SYMBOLS } from "../config";
import type { Bar, EngineResult, Trade } from "./engine";

export interface PerfStats {
  n: number;
  winPct: number;
  /** Gennemsnitlig R pr. handel */
  expR: number;
  pf: number;
  sumR: number;
  avgWinR: number;
  avgLossR: number;
  maxDdR: number;
  longestLosing: number;
  avgBars: number;
  medBars: number;
  tradesPerYear: number;
  /** t-stat for E[R] ≠ 0 */
  tStat: number;
}

export function perf(trades: Trade[]): PerfStats {
  const n = trades.length;
  if (n === 0) {
    return {
      n: 0,
      winPct: NaN,
      expR: NaN,
      pf: NaN,
      sumR: 0,
      avgWinR: NaN,
      avgLossR: NaN,
      maxDdR: 0,
      longestLosing: 0,
      avgBars: NaN,
      medBars: NaN,
      tradesPerYear: NaN,
      tStat: NaN,
    };
  }
  let wins = 0;
  let gw = 0;
  let gl = 0;
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  let cum = 0;
  let maxDd = 0;
  let streak = 0;
  let longest = 0;
  let barsSum = 0;
  const barsArr: number[] = [];
  for (const t of trades) {
    sum += t.r;
    sumSq += t.r * t.r;
    if (t.r > 0) {
      wins++;
      gw += t.r;
      streak = 0;
    } else {
      gl -= t.r;
      streak++;
      if (streak > longest) longest = streak;
    }
    cum += t.r;
    if (cum > peak) peak = cum;
    if (peak - cum > maxDd) maxDd = peak - cum;
    barsSum += t.bars;
    barsArr.push(t.bars);
  }
  barsArr.sort((a, b) => a - b);
  const mean = sum / n;
  const variance = n > 1 ? (sumSq - n * mean * mean) / (n - 1) : NaN;
  const first = Date.parse(trades[0].entryDate);
  const lastT = Date.parse(trades[n - 1].exitDate);
  const years = Math.max((lastT - first) / (365.25 * 86400000), 1 / 12);
  return {
    n,
    winPct: (100 * wins) / n,
    expR: mean,
    pf: gl > 0 ? gw / gl : NaN,
    sumR: sum,
    avgWinR: wins > 0 ? gw / wins : NaN,
    avgLossR: n - wins > 0 ? -gl / (n - wins) : NaN,
    maxDdR: maxDd,
    longestLosing: longest,
    avgBars: barsSum / n,
    medBars: barsArr[Math.floor(n / 2)],
    tradesPerYear: n / years,
    tStat: variance > 0 ? mean / Math.sqrt(variance / n) : NaN,
  };
}

/** Alle talte handler på tværs af par, sorteret efter exit-dato. */
export function pooledTrades(results: EngineResult[]): Trade[] {
  const all: Trade[] = [];
  for (const r of results) for (const t of r.trades) if (t.counted) all.push(t);
  all.sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : a.sym < b.sym ? -1 : 1));
  return all;
}

export interface YearRow {
  y: number;
  n: number;
  r: number;
  winPct: number;
}

export function yearly(trades: Trade[]): YearRow[] {
  const m = new Map<number, { n: number; r: number; w: number }>();
  for (const t of trades) {
    const y = Number(t.exitDate.slice(0, 4));
    const e = m.get(y) ?? { n: 0, r: 0, w: 0 };
    e.n++;
    e.r += t.r;
    if (t.r > 0) e.w++;
    m.set(y, e);
  }
  return [...m.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([y, e]) => ({ y, n: e.n, r: e.r, winPct: (100 * e.w) / e.n }));
}

/** Kumulativ R-kurve som [dato, cumR]-par (ét punkt pr. handel). */
export function equityR(trades: Trade[]): [string, number][] {
  let cum = 0;
  return trades.map((t) => {
    cum += t.r;
    return [t.exitDate, Number(cum.toFixed(4))] as [string, number];
  });
}

export interface HistBin {
  lo: number;
  hi: number;
  n: number;
}

export function histogram(values: number[], lo: number, hi: number, bins: number): HistBin[] {
  const w = (hi - lo) / bins;
  const out: HistBin[] = Array.from({ length: bins }, (_, i) => ({ lo: lo + i * w, hi: lo + (i + 1) * w, n: 0 }));
  for (const v of values) {
    const k = Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / w)));
    out[k].n++;
  }
  return out;
}

/** Pearson-korrelation af daglige log-afkast over de seneste `len` fælles dage. */
export function correlationMatrix(series: Record<string, Bar[]>, syms: string[], len: number): number[][] {
  // Fælles datoer (sidste len + 1)
  const sets = syms.map((s) => new Map(series[s].slice(-(len + 40)).map((b) => [b.d, b.c])));
  const dates = [...sets[0].keys()].filter((d) => sets.every((m) => m.has(d))).slice(-(len + 1));
  const rets = sets.map((m) => {
    const r: number[] = [];
    for (let i = 1; i < dates.length; i++) r.push(Math.log(m.get(dates[i])! / m.get(dates[i - 1])!));
    return r;
  });
  const corr = (a: number[], b: number[]) => {
    const n = a.length;
    if (n < 5) return NaN;
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < n; i++) {
      sa += a[i];
      sb += b[i];
    }
    const ma = sa / n;
    const mb = sb / n;
    let cov = 0;
    let va = 0;
    let vb = 0;
    for (let i = 0; i < n; i++) {
      cov += (a[i] - ma) * (b[i] - mb);
      va += (a[i] - ma) ** 2;
      vb += (b[i] - mb) ** 2;
    }
    return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : NaN;
  };
  return syms.map((_, i) => syms.map((__, j) => (i === j ? 1 : Number(corr(rets[i], rets[j]).toFixed(3)))));
}

/** Valutastyrke: gennemsnit af fortegns-justerede TSMOM-scores over de par valutaen indgår i. */
export function currencyStrength(scores: Record<string, number>): { ccy: string; v: number }[] {
  const acc: Record<string, { s: number; n: number }> = {};
  for (const c of CURRENCIES) acc[c] = { s: 0, n: 0 };
  for (const spec of LIVE_SYMBOLS) {
    const sc = scores[spec.sym];
    if (sc === undefined || Number.isNaN(sc)) continue;
    acc[spec.base].s += sc;
    acc[spec.base].n++;
    acc[spec.quote].s -= sc;
    acc[spec.quote].n++;
  }
  return CURRENCIES.map((c) => ({ ccy: c, v: acc[c].n > 0 ? Number((acc[c].s / acc[c].n).toFixed(3)) : 0 })).sort(
    (a, b) => b.v - a.v,
  );
}

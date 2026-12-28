// MIN KANT: regnestykkerne bag SAMMENLIGN. Rene funktioner med samme regler som appens EdgeStats (Personal.swift):
// rækkefølge efter lukketid, R-kurven kun med handler i R, $-kurven med alle, drawdown fra en top, der starter i 0.

import type { AnalyzedTrade, CurrentAccount } from "./types";

export type Unit = "R" | "$";

/** Løbende sum efter hver handel */
export function curve(trades: AnalyzedTrade[], unit: Unit): number[] {
  let sum = 0;
  return [...trades]
    .sort((a, b) => Date.parse(a.closeTime) - Date.parse(b.closeTime))
    .flatMap((t) => {
      const x = unit === "$" ? t.profitUsd : t.inR ? t.r : null;
      return x === null ? [] : [(sum += x)];
    });
}

/** Største fald fra en top (0 eller derover). null, når der ingen handler er */
export function drawdown(c: number[]): number | null {
  if (!c.length) return null;
  let top = 0;
  let worst = 0;
  for (const v of c) {
    top = Math.max(top, v);
    worst = Math.max(worst, top - v);
  }
  return worst;
}

export interface PairSide {
  n: number;
  /** Andel 0..1 med gevinst i $, over alle handler */
  win: number;
  netUsd: number;
  /** Gennemsnit over handler i R */
  avgR: number | null;
}
export interface PairRow {
  symbol: string;
  journal: PairSide | null;
  now: PairSide | null;
}

function side(t: AnalyzedTrade[]): PairSide | null {
  if (!t.length) return null;
  const r = t.flatMap((x) => (x.inR && x.r !== null ? [x.r] : []));
  return {
    n: t.length,
    win: t.filter((x) => x.profitUsd > 0).length / t.length,
    netUsd: t.reduce((s, x) => s + x.profitUsd, 0),
    avgR: r.length ? r.reduce((s, x) => s + x, 0) / r.length : null,
  };
}

/** Journalens symboler er altid med store bogstaver, kontoens er det ikke (US100.cash), så de samles uden forskel */
export function byPair(
  journal: AnalyzedTrade[],
  now: AnalyzedTrade[],
): PairRow[] {
  const key = (t: AnalyzedTrade) => t.symbol.toUpperCase();
  return [...new Set([...journal, ...now].map(key))]
    .map((symbol) => ({
      symbol,
      journal: side(journal.filter((t) => key(t) === symbol)),
      now: side(now.filter((t) => key(t) === symbol)),
    }))
    .sort(
      (a, b) =>
        (b.journal?.n ?? 0) +
          (b.now?.n ?? 0) -
          (a.journal?.n ?? 0) -
          (a.now?.n ?? 0) || (a.symbol < b.symbol ? -1 : 1),
    );
}

/** Den første konto med lukkede handler, ellers den første (samme regel som i appen) */
export function defaultAccount(
  accounts: CurrentAccount[],
): CurrentAccount | null {
  return accounts.find((a) => a.summary.n > 0) ?? accounts[0] ?? null;
}

/** Runde aksetal, der dækker [lo, hi] */
export function ticks(lo: number, hi: number, want = 4): number[] {
  // En helt flad kurve (alt er 0) skal stadig have en akse at stå på
  if (hi <= lo) hi = lo + 1;
  const raw = (hi - lo) / want;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = p * ([1, 2, 5, 10].find((m) => m * p >= raw - 1e-12) ?? 10);
  const from = Math.floor(lo / step + 1e-9);
  const to = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
}

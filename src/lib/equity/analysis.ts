// Quants aktieanalyser (src/lib/quant/equity) på data fra eq_bars. Beregnes ved forespørgsel og caches i
// processen pr. (symbol, seneste bar, seneste SPY-bar), så gentagne visninger ikke regner igen.
// Ingen kald til datakilden: alt læses fra databasen (0 credits).
import "server-only";

import { analyzeStock, EQUITY_ANALYSIS_VERSION, pcaPanel, type AnalysisPanel, type EquityBars, type EquityMetrics } from "../quant/equity";
import { hasDb } from "../store";
import { localEqBars } from "./local";
import { createMemo, eqMemo, TTL } from "./memo";
import { getEqBars } from "./store";
import type { EqBar } from "./types";
import { EQ_BENCHMARK } from "./universe";

/** ~5,2 års kalenderdage: nok til 1260 handelsdage */
const HISTORY_DAYS = 1900;
/** PCA/korrelation bruger 2 års fælles historik */
const PCA_DAYS = 760;
const CACHE_MAX = 200;
/** Nøglen indeholder seneste bar-dato og analyseversion, så et resultat aldrig bliver forkert; TTL er kun oprydning */
const RESULT_TTL = 6 * 3600_000;

export interface StockAnalysisResult {
  sym: string;
  /** Seneste bar-dato analysen bygger på */
  asof: string;
  n: number;
  metrics: EquityMetrics;
  analyses: AnalysisPanel[];
}

// Single-flight: samtidige ens forespørgsler deler én beregning (GARCH/HMM/PCA er de dyre dele)
const results = createMemo(CACHE_MAX);

const sinceDays = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

export function toColumns(sym: string, bars: EqBar[]): EquityBars {
  return {
    sym,
    d: bars.map((b) => b.d),
    o: bars.map((b) => b.o),
    h: bars.map((b) => b.h),
    l: bars.map((b) => b.l),
    c: bars.map((b) => b.c),
    v: bars.map((b) => b.v ?? 0),
  };
}

async function loadBars(sym: string, since: string): Promise<EqBar[]> {
  if (!hasDb()) return localEqBars(sym).filter((b) => b.d >= since);
  return eqMemo.get(`bars:${sym}:${since}`, TTL.bars, () => getEqBars(sym, since));
}

/** Analyse af én aktie mod SPY. Kaster kun ved databasefejl; for kort historik giver paneler med status "insufficient". */
export async function analyzeSymbol(sym: string): Promise<StockAnalysisResult> {
  const since = sinceDays(HISTORY_DAYS);
  const [bars, spy] = await Promise.all([loadBars(sym, since), sym === EQ_BENCHMARK.sym ? Promise.resolve([] as EqBar[]) : loadBars(EQ_BENCHMARK.sym, since)]);
  const last = bars.length ? bars[bars.length - 1].d : "";
  const spyLast = spy.length ? spy[spy.length - 1].d : "";
  // Analyseversionen i nøglen: en kodeændring hos Quant giver aldrig forældede paneler fra cachen
  const key = `v${EQUITY_ANALYSIS_VERSION}|${sym}|${bars.length}|${last}|${spy.length}|${spyLast}`;
  return results.get(key, RESULT_TTL, async () => {
    // SPY mod sig selv giver ingen mening: benchmark-panelet bliver "insufficient"
    const bench = sym === EQ_BENCHMARK.sym || !spy.length ? null : toColumns(EQ_BENCHMARK.sym, spy);
    // Twelve Data time_series (default adjust=splits, verificeret 17/11): splitjusteret, ikke udbyttejusteret
    const r = analyzeStock(toColumns(sym, bars), bench, { adjusted: "splits" });
    return { sym, asof: last, n: bars.length, metrics: r.metrics, analyses: r.panels } satisfies StockAnalysisResult;
  });
}

/** Korrelation/PCA for favoritlisten (uden SPY). null ved under 3 symboler. */
export async function favoritesStructure(syms: string[]): Promise<AnalysisPanel | null> {
  const list = syms.filter((s) => s !== EQ_BENCHMARK.sym);
  if (list.length < 3) return null;
  const since = sinceDays(PCA_DAYS);
  const all = await Promise.all(list.map(async (s) => ({ s, bars: await loadBars(s, since) })));
  const key = `pca|v${EQUITY_ANALYSIS_VERSION}|` + all.map(({ s, bars }) => `${s}:${bars.length}:${bars.at(-1)?.d ?? ""}`).join("|");
  const series = all.filter((x) => x.bars.length > 0).map(({ s, bars }) => toColumns(s, bars));
  if (series.length < 3) return null;
  return results.get(key, RESULT_TTL, async () => pcaPanel(series));
}

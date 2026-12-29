// Typer for aktieanalyse. Rene data — ingen I/O. Panel-typerne er strukturelt identiske med
// frontendens AnalysisView/StockAnalysis (src/components/stocks/types.ts), så de kan sendes direkte til UI.

/** Dagsbars som kolonne-arrays, ældste først (samme form som backendens StockBars). */
export interface EquityBars {
  sym: string;
  d: string[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

/** Estimat med 95 %-konfidensinterval og standardfejl (samme enhed). */
export interface Est {
  value: number;
  se: number;
  lo: number;
  hi: number;
}

export type ViewColor = "amber" | "blue" | "up" | "dn" | "dim";

export interface StatRow {
  label: string;
  value: number | string | null;
  /** "R" vises med fortegn: +0.039 R */
  unit?: "%" | "x" | "dage" | "R" | "";
  digits?: number;
  tone?: "up" | "dn" | "amber" | null;
  hint?: string;
  ci?: [number, number];
  se?: number;
}

export type AnalysisView =
  | { kind: "stats"; rows: StatRow[] }
  | { kind: "hist"; bins: { x0: number; x1: number; n: number; ref?: number }[]; unit?: string }
  | {
      kind: "line";
      d: string[];
      series: { name: string; v: (number | null)[]; color?: ViewColor }[];
      unit?: string;
      refLines?: { y: number; label: string }[];
    }
  | { kind: "bands"; d: string[]; mid: (number | null)[]; lo: (number | null)[]; hi: (number | null)[]; unit?: string }
  | { kind: "scatter"; x: number[]; y: number[]; xLabel: string; yLabel: string; fit?: { slope: number; intercept: number } }
  | { kind: "matrix"; labels: string[]; m: number[][]; min: number; max: number };

/** Entydig årsag når status ikke er "ok" — UI vælger overskrift ud fra den, ikke ud fra teksten. */
export type PanelReason = "short-history" | "no-convergence" | "no-benchmark" | "no-data";

export interface AnalysisPanel {
  id: string;
  title: string;
  status: "ok" | "insufficient" | "error";
  reason?: PanelReason;
  note?: string;
  views: AnalysisView[];
}

/** Alle tal er decimaler (0.23 = 23 %), vol annualiseret med √252. null = for lidt data. */
export interface EquityMetrics {
  sym: string;
  asOf: string;
  n: number;
  perf: {
    r1m: number | null;
    r3m: number | null;
    r6m: number | null;
    ytd: number | null;
    r1y: number | null;
    maxDD: number;
    curDD: number;
    daysSinceHigh: number;
  };
  risk: {
    volCC63: number | null;
    volYZ63: number | null;
    volCC252: number | null;
    var95: number | null;
    es95: number | null;
    var99: number | null;
    es99: number | null;
    skew: number | null;
    exKurt: number | null;
    jbP: number | null;
  };
  sharpe: { value: Est; psr0: number; n: number } | null;
  market: { beta: Est; alphaAnn: Est; corr: number; r2: number; idioVol: number; n: number } | null;
  garch: {
    omega: number;
    alpha: number;
    beta: number;
    persistence: number;
    halfLifeDays: number | null;
    volNow: number;
    vol1: Est;
    vol5: Est;
    vol21: Est;
    volPctile: number;
  } | null;
  regime: { pHigh: number; volLow: number; volHigh: number; expDurHighDays: number; expDurLowDays: number } | null;
  trend: { mom12_1: number | null; distSma200Atr: number | null; vr5: number | null; vrZ5: number | null; vrP5: number | null } | null;
  liquidity: { advUsd20: number | null };
  /** Split-gab fundet og justeret automatisk (tom når data allerede er justeret) */
  splitsAdjusted: { d: string; ratio: number }[];
}

export interface EquityResult {
  metrics: EquityMetrics;
  panels: AnalysisPanel[];
}

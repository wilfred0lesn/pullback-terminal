// Aktier: kontrakten mellem backend (data, API) og frontend (skærme). Ren typefil uden server-kode,
// så både ruter og komponenter kan importere den. Ændres kun efter aftale mellem de to sider.

export const EQ_SECTORS = [
  "Technology",
  "Communication Services",
  "Consumer Discretionary",
  "Consumer Staples",
  "Health Care",
  "Financials",
  "Industrials",
  "Energy",
  "Materials",
  "Utilities",
  "Real Estate",
] as const;
export type EqSector = (typeof EQ_SECTORS)[number];

/** Afkast i procent (1,25 = +1,25 %). null = ikke nok historik. */
export interface EqChg {
  d1: number | null;
  w1: number | null;
  m1: number | null;
  m3: number | null;
  ytd: number | null;
  y1: number | null;
}
export type EqPeriod = keyof EqChg;

export interface EqRow {
  /** Ticker som brugeren ser den (AAPL, NOVO-B) */
  sym: string;
  name: string;
  sector: EqSector;
  industry: string;
  /** Børs/land til visning, fx "NASDAQ" eller "CPH" */
  exchange: string;
  /** Handelsvaluta, fx "USD" eller "DKK" */
  ccy: string;
  /** Seneste lukkekurs og lukkekursen dagen før */
  px: number;
  prevClose: number;
  chg: EqChg;
  /** Markedsværdi i USD. Må gerne være et skøn (antal aktier × kurs). null hvis ukendt. */
  mcapUsd: number | null;
  /** Nøgletal: null når kilden ikke har dem */
  pe: number | null;
  divYieldPct: number | null;
  /** Seneste dags omsætning i stk. og 20-dages gennemsnit */
  vol: number | null;
  avgVol20: number | null;
  hi52: number | null;
  lo52: number | null;
  rsi14: number | null;
  sma50: number | null;
  sma200: number | null;
  /** De seneste 30 lukkekurser, ældste først (til minigraf) */
  spark: number[];
}

export interface EqSectorAgg {
  sector: EqSector;
  n: number;
  mcapUsd: number;
  /** Markedsværdi-vægtet afkast for sektoren */
  chg: EqChg;
}

export interface EqSnapshot {
  v: 1;
  /** Hvornår snapshot blev bygget (ms) */
  asof: number;
  /** Seneste lukkede handelsdag (YYYY-MM-DD) */
  lastClosed: string;
  source: string;
  rows: EqRow[];
  sectors: EqSectorAgg[];
  /** Tickers i universet uden brugbare data lige nu */
  missing: string[];
}

export interface EqBar {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number | null;
}

/** GET /api/equity/snapshot */
export interface EqSnapshotResponse {
  ok: boolean;
  snapshot: EqSnapshot | null;
  error?: string;
}

/** GET /api/equity/bars?sym=AAPL — dagsbars, ældste først, ca. 2 år */
export interface EqBarsResponse {
  ok: boolean;
  sym?: string;
  bars?: EqBar[];
  error?: string;
}

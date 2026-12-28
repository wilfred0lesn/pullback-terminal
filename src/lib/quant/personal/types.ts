// MIN KANT: types for the user's OWN manual trading. Completely separate from C1.
// Pure data: no DB, no fetch, no server-only.

/** Raw trade from the FTMO journal (output of parseJournalCsv). */
export interface PersonalTrade {
  /** Digits only, dedupe key */
  ticket: string;
  /** A–Z0–9._, max 20, uppercase */
  symbol: string;
  side: "buy" | "sell";
  /** > 0 */
  volume: number;
  /** ISO UTC "YYYY-MM-DDTHH:mm:ssZ", converted from the file's platform time (csvTimeZone, default Europe/Athens). */
  openTime: string;
  closeTime: string;
  openPrice: number;
  closePrice: number;
  /** 0/blank → null. NB: FTMO's export holds the LAST SL (after any moves), not the initial one. */
  sl: number | null;
  tp: number | null;
  swap: number;
  commission: number;
  /** Gross profit (excl. swap and commission), as in FTMO's "Profit" column */
  profit: number;
  pips: number | null;
  durationSec: number | null;
  /** MAE/MFE in pips, if the file has them */
  mae: number | null;
  mfe: number | null;
}

export interface ParseResult {
  trades: PersonalTrade[];
  rejected: { line: number; reason: string }[];
}

/**
 * no-sl: no stop · scratch: volume ≤ 0.01 or duration < 60 s · sl-moved: SL is at/beyond entry on the profit side
 * (the file only has the last SL, so the initial risk is unknown) · no-value: $ per price unit cannot be derived
 * (close = open or profit 0) · risk-high: risk > 2 % of the balance at open.
 * Every flag except risk-high excludes the trade from the R statistics; all trades count in P&L.
 */
export type PersonalFlag = "no-sl" | "scratch" | "sl-moved" | "no-value" | "risk-high";

export interface AnalyzedTrade {
  /** = ticket */
  id: string;
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  openTime: string;
  closeTime: string;
  volume: number;
  entry: number;
  /** null only for a current trade without an exit price */
  exit: number | null;
  sl: number | null;
  tp: number | null;
  /** Net incl. swap and commission */
  profitUsd: number;
  /** Initial risk via SL in $; null when unknown */
  riskUsd: number | null;
  /** Risk in % of the balance at open (1.0 = 1 %); null when unknown */
  riskPct: number | null;
  /** Net / riskUsd; null when the trade is excluded from R */
  r: number | null;
  /** true = included in the R statistics */
  inR: boolean;
  flags: PersonalFlag[];
}

export interface Est {
  value: number;
  ci?: [number, number];
  se?: number;
}

export interface PersonalSummary {
  /** All trades (incl. scratch and no SL) */
  n: number;
  nWithR: number;
  /** nWithR < 30 */
  fewTrades: boolean;
  /** Net sum of all trades in $ */
  netUsd: number;
  /** E[R] ± SE, 95 % t interval; null for nWithR < 2 */
  expR: (Est & { t: number }) | null;
  /** Share 0..1 with Wilson 95 % */
  win: Est | null;
  /** PF with bootstrap 95 % (ci missing for nWithR < 10 or with no losses) */
  pf: Est | null;
  /** Non-scratch trades per month */
  tradesPerMonth: number | null;
  /** In percent (1.0 = 1 %) */
  riskPct: { min: number; median: number; max: number } | null;
  /** Share 0..1 of total GROSS profit (sum of winners in $) from the 3 largest winners */
  top3Share: number | null;
  from: string | null;
  to: string | null;
  /** Plain-language notes (e.g. "for få handler til at kende din kant") */
  notes: string[];
}

export interface PersonalWarnings {
  highRisk: { id: string; riskPct: number }[];
  /**
   * Days on which realised loss + the risk on all open stops could have reached the daily loss limit,
   * had every stop been hit. lossUsd = the worst potential loss that day.
   */
  dailyLoss: { date: string; lossUsd: number; limitUsd: number }[];
  /** Trade ids without SL (scratch included) */
  noSl: string[];
}

export interface PassCell {
  edgeFrac: number;
  /** In percent of the account size (1.0 = 1 %) */
  riskPct: number;
  pPass: number;
  /** "Lost the account" = pDaily + pMax */
  pLose: number;
  pDaily: number;
  pMax: number;
  /** Neither passed nor lost within the horizon */
  pOpen: number;
  /** Median trading days to pass (among the passes), NaN if none */
  medDaysToPass: number;
}

export interface PassGrid {
  horizonMonths: number;
  edgeFracs: number[];
  riskPcts: number[];
  /** Row-wise: for each edgeFrac, all riskPcts */
  cells: PassCell[];
  /** Highlighted: the user's median risk rounded to the nearest column; edge 0.5 as the standard estimate */
  chosen: { riskPct: number | null; edgeFrac: number };
  /** Inputs actually used */
  meanR: number;
  tradesPerDay: number;
  paths: number;
  seed: number;
  note?: string;
}

export interface PersonalReport {
  /** The account actually used (defaults applied when account = null) */
  account: PersonalAccount & { assumed: boolean };
  summary: PersonalSummary;
  warnings: PersonalWarnings;
  pass: PassGrid | null;
  trades: AnalyzedTrade[];
}

/** Too few = either side has under minTrades trades in R; then no better/worse is ever given. */
export type EdgeVerdict = "too-few" | "no-clear-difference" | "better" | "worse";

export interface EdgeDiff {
  /** Mean R, current − imported, with a Welch 95 % interval. null when either side has < 2 trades in R; ci missing without any spread */
  expR: Est | null;
  verdict: EdgeVerdict;
  /** Trades in R on each side */
  nImported: number;
  nCurrent: number;
  minTrades: number;
  /** Imported trades missing from R because the stop was moved to or past entry (scratch trades not counted) */
  movedImported: number;
  /** true = the numbers said "better", but it was held back because of movedImported */
  withheld?: true;
}

/** An account the user trades now, with its closed trades in the journal's shape */
export interface CurrentAccount {
  id: string;
  name: string;
  /** The account's own phase id, e.g. "Challenge", "Verification", "Funded" */
  phase: string;
  acctSize: number;
  balance: number;
  openCount: number;
  /** Closed trades only */
  summary: PersonalSummary;
  /** Closed trades only; empty with ?summary=1 */
  trades: AnalyzedTrade[];
  diff: EdgeDiff;
}

export interface CurrentTrading {
  accounts: CurrentAccount[];
}

/** The account the report is calculated against. Percentages IN PERCENT (5 = 5 %). */
export interface PersonalAccount {
  size: number;
  phase: 1 | 2 | "funded";
  dailyLossPct: number;
  maxLossPct: number;
  /** IANA zone for the CSV's times (default "Europe/Athens" = MT5 platform time). Used by the parser. */
  csvTimeZone?: string;
  /** IANA zone where the daily loss limit resets at midnight (default "Europe/Prague" = CE(S)T). */
  dailyResetZone?: string;
}

export interface PersonalOpts {
  /** Account size in $ (initial balance), e.g. 10000 */
  accountSize: number;
  /** "initial": the limit is 5 % of the account size (FTMO's rule); "dayStart": 5 % of the day's start balance */
  dayLossBase?: "initial" | "dayStart";
  dayLossPct?: number;
  maxLossPct?: number;
  targetPct?: number;
  /** Default "Europe/Prague" */
  dailyResetZone?: string;
}

export interface PassOpts extends PersonalOpts {
  horizonMonths?: number;
  edgeFracs?: number[];
  riskPcts?: number[];
  paths?: number;
  seed?: number;
  block?: number;
}

/** @deprecated Old name, kept for frontend's mock — use PersonalTrade. */
export type JournalTrade = PersonalTrade;

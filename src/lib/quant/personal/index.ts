// MIN KANT — analysis of the user's OWN manual trading. Completely separate from C1.
// Pure functions: no DB, no fetch, no server-only. Deterministic (fixed seed).
import { analyzeTrades, summarize, warnings } from "./analyze";
import { passGrid } from "./pass";
import { DEFAULT_CSV_TZ, DEFAULT_RESET_TZ } from "./tz";
import type { PersonalAccount, PersonalOpts, PersonalReport, PersonalTrade } from "./types";

/** Bump when output or text changes (goes into backend's cache key). */
export const PERSONAL_VERSION = "1.1";

export const DEFAULT_PERSONAL_ACCOUNT: PersonalAccount = { size: 10000, phase: 1, dailyLossPct: 5, maxLossPct: 10, csvTimeZone: DEFAULT_CSV_TZ, dailyResetZone: DEFAULT_RESET_TZ };

export function optsFor(account: PersonalAccount): PersonalOpts {
  return {
    accountSize: account.size,
    dayLossPct: account.dailyLossPct,
    maxLossPct: account.maxLossPct,
    targetPct: account.phase === 1 ? 10 : account.phase === 2 ? 5 : Infinity,
    dayLossBase: "initial",
    dailyResetZone: account.dailyResetZone ?? DEFAULT_RESET_TZ,
  };
}

/** The whole report in one call. account = null → DEFAULT_PERSONAL_ACCOUNT (marked assumed). */
export function personalReport(trades: PersonalTrade[], account: PersonalAccount | null): PersonalReport {
  const acc = account ?? DEFAULT_PERSONAL_ACCOUNT;
  const opts = optsFor(acc);
  const at = analyzeTrades(trades, opts);
  const summary = summarize(at);
  summary.notes.push(
    `Time zone assumption: the file's times are read as ${acc.csvTimeZone ?? DEFAULT_CSV_TZ} (MT5 platform time) and stored in UTC; the daily loss limit resets at midnight ${acc.dailyResetZone ?? DEFAULT_RESET_TZ}. This can be changed on the account.`,
  );
  if (!account) summary.notes.push("No account chosen: calculated with a 10k account in Challenge (5% daily loss, 10% max loss).");
  return {
    account: { ...acc, csvTimeZone: acc.csvTimeZone ?? DEFAULT_CSV_TZ, dailyResetZone: acc.dailyResetZone ?? DEFAULT_RESET_TZ, assumed: !account },
    summary,
    warnings: warnings(at, opts),
    pass: passGrid(at, opts),
    trades: at,
  };
}

export { parseJournalCsv } from "./csv";
export { DEFAULT_CSV_TZ, DEFAULT_RESET_TZ, dayIn, isoUtc, validTimeZone, wallToUtcMs } from "./tz";
export { analyzeTrades, summarize, warnings, FEW_TRADES } from "./analyze";
export { analyzeCurrent, currentReport, edgeDiff, welch, type CurrentAccountRow, type CurrentTradeRow } from "./current";
export { passGrid, MIN_R_FOR_PASS, TRADING_DAYS_PER_MONTH } from "./pass";
export type * from "./types";

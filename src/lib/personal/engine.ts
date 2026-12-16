// MIN KANT: bro til Quants beregninger (src/lib/quant/personal). Rapporten beregnes på serveren og
// memoiseres med single-flight på (version, datahash, konto), så den tunge passimulering kun kører én gang
// pr. datasæt, uanset hvor mange forespørgsler der kommer samtidig.
import { createMemo } from "../equity/memo";
import { DEFAULT_CSV_TZ, parseJournalCsv as quantParse, PERSONAL_VERSION, personalReport as quantReport, validTimeZone, type ParseResult, type PersonalReport } from "../quant/personal";
import type { PersonalAccount, PersonalTrade } from "./rules";

export type { PersonalReport };

/** CSV'ens tidszone (fra kontoen, ellers Quants standard). Ugyldig zone giver standarden. */
export function csvZone(account: PersonalAccount | null): string {
  const tz = account?.csvTimeZone;
  return tz && validTimeZone(tz) ? tz : DEFAULT_CSV_TZ;
}

export function parseJournalCsv(text: string, timeZone: string = DEFAULT_CSV_TZ): ParseResult {
  return quantParse(text, { timeZone });
}

const reports = createMemo(100);
const REPORT_TTL = 6 * 3600_000;

const accountKey = (a: PersonalAccount | null) =>
  a ? [a.size, a.phase, a.dailyLossPct, a.maxLossPct, a.csvTimeZone ?? "", a.dailyResetZone ?? ""].join(":") : "-";

/** Rapport for et datasæt. Nøglen indeholder Quants version, datahash og konto, så et svar aldrig bliver forældet. */
export function personalReport(hash: string, trades: PersonalTrade[], account: PersonalAccount | null): Promise<PersonalReport | null> {
  if (!trades.length) return Promise.resolve(null);
  const key = `v${PERSONAL_VERSION}|${hash}|${accountKey(account)}`;
  return reports.get(key, REPORT_TTL, async () => quantReport(trades, account));
}

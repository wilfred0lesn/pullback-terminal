// MIN KANT: fra CSV-tekst til gemte handler (ren logik, enhedstestes uden database).
import { parseJournalCsv } from "./engine";
import { CSV_MAX_LINES, lineCount, mergeTrades, REJECTED_SHOWN, sanitizeTrade, type PersonalTrade } from "./rules";

export type ImportResult =
  | { ok: true; trades: PersonalTrade[]; added: number; duplicates: number; rejected: { line: number; reason: string }[]; rejectedCount: number }
  | { ok: false; status: 400; error: string };

/** timeZone: CSV'ens tidszone (kontoens csvTimeZone eller Quants standard "Europe/Athens") */
export function importCsv(text: string, stored: PersonalTrade[], timeZone?: string): ImportResult {
  if (!text.trim()) return { ok: false, status: 400, error: "Filen er tom" };
  if (lineCount(text) > CSV_MAX_LINES + 1) return { ok: false, status: 400, error: `Højst ${CSV_MAX_LINES} linjer pr. fil` };
  let parsed;
  try {
    parsed = parseJournalCsv(text, timeZone);
  } catch {
    return { ok: false, status: 400, error: "Filen kunne ikke læses som FTMO trading-journal.csv" };
  }
  const rejected = [...parsed.rejected];
  const clean: PersonalTrade[] = [];
  // Quants parser har allerede valideret; dette er et ekstra lag før lagring. Linjenummeret kendes ikke her (0).
  for (const raw of parsed.trades) {
    const r = sanitizeTrade(raw);
    if (r.ok) clean.push(r.trade);
    else rejected.push({ line: 0, reason: r.reason });
  }
  if (!clean.length && !stored.length && rejected.length) return { ok: false, status: 400, error: "Ingen gyldige handler i filen. Er det FTMO's trading-journal.csv?" };
  const m = mergeTrades(stored, clean);
  if (!m.ok) return { ok: false, status: 400, error: m.error ?? "For mange handler" };
  rejected.sort((a, b) => a.line - b.line);
  return { ok: true, trades: m.trades, added: m.added, duplicates: m.duplicates, rejected: rejected.slice(0, REJECTED_SHOWN), rejectedCount: rejected.length };
}

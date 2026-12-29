// MIN KANT: regler for import og lagring af brugerens egne handler (ren logik, enhedstestes).
// Quants parser (src/lib/quant/personal) læser CSV'en; her valideres hvert felt en gang til, før noget gemmes,
// så kun tal og strenge, der har bestået et whitelist-mønster, nogensinde lander i databasen.
import { createHash } from "node:crypto";
import { validTimeZone, type PersonalAccount, type PersonalTrade } from "../quant/personal";

export const CSV_MAX_BYTES = 1_000_000;
export const CSV_MAX_LINES = 5000;
export const MAX_TRADES = 2000;
export const REJECTED_SHOWN = 50;

// Typerne ejes af Quant; her kun genbrugt
export type { PersonalAccount, PersonalTrade } from "../quant/personal";

const TICKET_RE = /^\d{1,20}$/;
const SYMBOL_RE = /^[A-Z0-9._]{1,20}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
/** Grænse for beløb og priser: fanger åbenlyst forkerte tal uden at afvise rigtige (fx JPY-kurser, indeks) */
const ABS_MAX = 1e9;

const num = (v: unknown, min = -ABS_MAX, max = ABS_MAX): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const optNum = (v: unknown, min?: number, max?: number): number | null | undefined => (v === null || v === undefined ? null : num(v, min, max));
const time = (v: unknown): string | undefined => (typeof v === "string" && ISO_RE.test(v) && Number.isFinite(Date.parse(v)) ? v : undefined);

/** Byg en ren handel ud fra parserens output. Kun kendte felter kopieres; alt andet smides væk. null = afvist. */
export function sanitizeTrade(x: unknown): { ok: true; trade: PersonalTrade } | { ok: false; reason: string } {
  if (!x || typeof x !== "object") return { ok: false, reason: "Not a trade" };
  const t = x as Record<string, unknown>;
  const ticket = typeof t.ticket === "string" ? t.ticket.trim() : typeof t.ticket === "number" && Number.isSafeInteger(t.ticket) ? String(t.ticket) : "";
  if (!TICKET_RE.test(ticket)) return { ok: false, reason: "Invalid ticket" };
  const symbol = typeof t.symbol === "string" ? t.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_RE.test(symbol)) return { ok: false, reason: "Invalid symbol" };
  if (t.side !== "buy" && t.side !== "sell") return { ok: false, reason: "Type must be buy or sell" };
  const volume = num(t.volume, 0, 1e6);
  if (volume === undefined || volume <= 0) return { ok: false, reason: "Invalid volume" };
  const openTime = time(t.openTime);
  const closeTime = time(t.closeTime);
  if (!openTime || !closeTime) return { ok: false, reason: "Invalid time" };
  if (Date.parse(closeTime) < Date.parse(openTime)) return { ok: false, reason: "Closed before it was opened" };
  const openPrice = num(t.openPrice, 0);
  const closePrice = num(t.closePrice, 0);
  if (openPrice === undefined || closePrice === undefined) return { ok: false, reason: "Invalid price" };
  const swap = num(t.swap);
  const commission = num(t.commission);
  const profit = num(t.profit);
  if (swap === undefined || commission === undefined || profit === undefined) return { ok: false, reason: "Invalid amount" };
  const sl = optNum(t.sl, 0);
  const tp = optNum(t.tp, 0);
  const pips = optNum(t.pips);
  const durationSec = optNum(t.durationSec, 0, 1e9);
  const mae = optNum(t.mae);
  const mfe = optNum(t.mfe);
  if ([sl, tp, pips, durationSec, mae, mfe].some((v) => v === undefined)) return { ok: false, reason: "Invalid number" };
  return {
    ok: true,
    trade: {
      ticket,
      symbol,
      side: t.side,
      volume,
      openTime,
      closeTime,
      openPrice,
      closePrice,
      sl: sl === 0 ? null : (sl as number | null),
      tp: tp === 0 ? null : (tp as number | null),
      swap,
      commission,
      profit,
      pips: pips as number | null,
      durationSec: durationSec as number | null,
      mae: mae as number | null,
      mfe: mfe as number | null,
    },
  };
}

export interface MergeResult {
  ok: boolean;
  trades: PersonalTrade[];
  added: number;
  duplicates: number;
  error?: string;
}

/** Læg nye handler til de gemte. Dubletter (samme ticket, også inden for filen) springes over. Sorteret efter lukketid. */
export function mergeTrades(stored: PersonalTrade[], incoming: PersonalTrade[], max = MAX_TRADES): MergeResult {
  const seen = new Set(stored.map((t) => t.ticket));
  const fresh: PersonalTrade[] = [];
  let duplicates = 0;
  for (const t of incoming) {
    if (seen.has(t.ticket)) {
      duplicates++;
      continue;
    }
    seen.add(t.ticket);
    fresh.push(t);
  }
  const all = [...stored, ...fresh];
  if (all.length > max) return { ok: false, trades: stored, added: 0, duplicates, error: `At most ${max} trades can be stored (the file would give ${all.length})` };
  all.sort((a, b) => a.closeTime.localeCompare(b.closeTime) || a.ticket.localeCompare(b.ticket));
  return { ok: true, trades: all, added: fresh.length, duplicates };
}

/** Kontoindstillinger fra brugeren. Procenter i procent (5 = 5 %). null = ingen konto valgt. */
export function sanitizeAccount(x: unknown): { ok: true; account: PersonalAccount | null } | { ok: false; error: string } {
  if (x === null) return { ok: true, account: null };
  if (!x || typeof x !== "object") return { ok: false, error: "Invalid account" };
  const a = x as Record<string, unknown>;
  const size = num(a.size, 1000, 2_000_000);
  if (size === undefined) return { ok: false, error: "The account size must be 1,000 to 2,000,000" };
  if (a.phase !== 1 && a.phase !== 2 && a.phase !== "funded") return { ok: false, error: "The phase must be 1, 2 or funded" };
  const dailyLossPct = num(a.dailyLossPct, 0, 50);
  const maxLossPct = num(a.maxLossPct, 0, 50);
  if (!dailyLossPct || !maxLossPct) return { ok: false, error: "Loss limits must be above 0 and at most 50%" };
  // Tidszoner (valgfri): kun gyldige IANA-navne af rimelig længde
  const zone = (v: unknown, label: string): { ok: true; tz?: string } | { ok: false; error: string } => {
    if (v === undefined || v === null || v === "") return { ok: true };
    if (typeof v !== "string" || v.length > 64 || !validTimeZone(v)) return { ok: false, error: `Unknown time zone (${label})` };
    return { ok: true, tz: v };
  };
  const csv = zone(a.csvTimeZone, "CSV");
  if (!csv.ok) return csv;
  const reset = zone(a.dailyResetZone, "daily limit");
  if (!reset.ok) return reset;
  return {
    ok: true,
    account: { size: Math.round(size), phase: a.phase, dailyLossPct, maxLossPct, ...(csv.tz ? { csvTimeZone: csv.tz } : {}), ...(reset.tz ? { dailyResetZone: reset.tz } : {}) },
  };
}

/** Stabil hash af de gemte handler (nøgle i rapport-cachen) */
export function tradesHash(trades: PersonalTrade[]): string {
  return createHash("sha256").update(JSON.stringify(trades)).digest("base64url").slice(0, 22);
}

/**
 * Læs en request-krop som tekst, men højst `max` bytes: stopper ved grænsen i stedet for at buffere alt.
 * Returnerer null, hvis kroppen er for stor.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max = CSV_MAX_BYTES): Promise<string | null> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

/** Antal linjer (til loftet før parsing) */
export const lineCount = (text: string) => (text.match(/\n/g)?.length ?? 0) + 1;

// Parser for FTMO's "trading-journal.csv" (MetriX export). Pure, no eval: only strictly validated
// numbers and strings come out. A cell with a formula, HTML or anything else unexpected rejects the line.
import type { ParseResult, PersonalTrade } from "./types";
import { DEFAULT_CSV_TZ, isoUtc, validTimeZone, wallToUtcMs } from "./tz";

const NUM = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
const TICKET = /^\d{1,20}$/;
const SYMBOL = /^[A-Z0-9._]{1,20}$/;
const TIME = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?$/;

/** RFC 4180-style split into rows/cells (quotes, "" escape, CRLF). */
function splitCsv(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function num(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.trim();
  if (!NUM.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** "2026-02-09 15:11:04" → "2026-02-09T15:11:04" (wall clock, no zone). */
function time(s: string | undefined): string | null {
  const m = TIME.exec((s ?? "").trim());
  if (!m) return null;
  const [, , mo, d, h, mi, se] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 60) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

/**
 * timeZone = the zone of the file's times (default Europe/Athens = MT5 platform time). Output times are ISO UTC.
 * Throws RangeError on an invalid zone.
 */
export function parseJournalCsv(text: string, opts: { timeZone?: string } = {}): ParseResult {
  const tz = opts.timeZone ?? DEFAULT_CSV_TZ;
  if (!validTimeZone(tz)) throw new RangeError(`invalid time zone: ${tz}`);
  const rejected: ParseResult["rejected"] = [];
  const trades: PersonalTrade[] = [];
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows = splitCsv(src, delim);
  if (!rows.length) return { trades, rejected: [{ line: 1, reason: "empty file" }] };

  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (name: string, from = 0) => head.indexOf(name, from);
  const iOpen = find("open");
  const iClose = find("close");
  const col = {
    ticket: find("ticket"),
    open: iOpen,
    type: find("type"),
    volume: find("volume"),
    symbol: find("symbol"),
    // "Price" appears twice: the first after Open = entry, the first after Close = exit
    openPrice: find("price", iOpen + 1),
    sl: find("sl"),
    tp: find("tp"),
    close: iClose,
    closePrice: find("price", iClose + 1),
    swap: find("swap"),
    commission: head.findIndex((h) => h === "commissions" || h === "commission"),
    profit: find("profit"),
    pips: find("pips"),
    duration: head.findIndex((h) => h.startsWith("trade duration")),
    mae: find("mae pip"),
    mfe: find("mfe pip"),
  };
  const required = ["ticket", "open", "type", "volume", "symbol", "openPrice", "close", "closePrice", "profit"] as const;
  const missing = required.filter((k) => col[k] < 0 || (k === "closePrice" && col.closePrice === col.openPrice));
  if (missing.length) return { trades, rejected: [{ line: 1, reason: `header missing column(s): ${missing.join(", ")}` }] };

  for (let li = 1; li < rows.length; li++) {
    const c = rows[li];
    const line = li + 1;
    if (c.length === 1 && c[0].trim() === "") continue;
    const get = (i: number) => (i >= 0 ? c[i] : undefined);
    const reject = (reason: string) => rejected.push({ line, reason });

    const ticket = (get(col.ticket) ?? "").trim();
    if (!TICKET.test(ticket)) {
      reject("invalid ticket");
      continue;
    }
    const type = (get(col.type) ?? "").trim().toLowerCase();
    if (type !== "buy" && type !== "sell") {
      reject(`not a trade (type '${type.slice(0, 12).replace(/[^a-z0-9 _-]/g, "")}')`);
      continue;
    }
    const symbol = (get(col.symbol) ?? "").trim().toUpperCase();
    if (!SYMBOL.test(symbol)) {
      reject("invalid symbol");
      continue;
    }
    const ow = time(get(col.open));
    const cw = time(get(col.close));
    const oMs = ow ? wallToUtcMs(ow, tz) : NaN;
    const cMs = cw ? wallToUtcMs(cw, tz) : NaN;
    if (!Number.isFinite(oMs) || !Number.isFinite(cMs) || cMs < oMs) {
      reject("invalid time");
      continue;
    }
    const volume = num(get(col.volume));
    const openPrice = num(get(col.openPrice));
    const closePrice = num(get(col.closePrice));
    const profit = num(get(col.profit));
    if (volume == null || !(volume > 0) || openPrice == null || !(openPrice > 0) || closePrice == null || !(closePrice > 0) || profit == null) {
      reject("invalid number (volume/price/profit)");
      continue;
    }
    const opt = (i: number) => {
      const raw = get(i);
      if (raw == null || raw.trim() === "") return { ok: true, v: null as number | null };
      const v = num(raw);
      return { ok: v != null, v };
    };
    const sl = opt(col.sl);
    const tp = opt(col.tp);
    const swap = opt(col.swap);
    const comm = opt(col.commission);
    const pips = opt(col.pips);
    const dur = opt(col.duration);
    const mae = opt(col.mae);
    const mfe = opt(col.mfe);
    if (![sl, tp, swap, comm, pips, dur, mae, mfe].every((x) => x.ok)) {
      reject("invalid number in optional column");
      continue;
    }
    trades.push({
      ticket,
      symbol,
      side: type,
      volume,
      openTime: isoUtc(oMs),
      closeTime: isoUtc(cMs),
      openPrice,
      closePrice,
      sl: sl.v != null && sl.v > 0 ? sl.v : null,
      tp: tp.v != null && tp.v > 0 ? tp.v : null,
      swap: swap.v ?? 0,
      commission: comm.v ?? 0,
      profit,
      pips: pips.v,
      durationSec: dur.v != null && dur.v >= 0 ? dur.v : Math.round((cMs - oMs) / 1000),
      mae: mae.v,
      mfe: mfe.v,
    });
  }
  return { trades, rejected };
}

// Dagsbars for aktier fra Twelve Data (gratisplan: 8 credits/minut, 800/dag, 1 credit pr. symbol).
// Svaret behandles som utroværdigt: kun kendte felter, endelige tal, begrænsede længder.

import type { EqBar } from "./types";
import type { EqMeta } from "./build";

const BASE = "https://api.twelvedata.com";
/** Højst så mange bars pr. symbol fra kilden (5 års backfill = 1300) */
const MAX_VALUES = 1400;

export class EqSourceError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
    this.name = "EqSourceError";
  }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const short = (x: unknown, n: number) => (typeof x === "string" ? x.slice(0, n).replace(/[^\w .&-]/g, "") : undefined);

function num(x: unknown): number {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) ? v : NaN;
}

/** Ét symbols del af svaret → bars (ældste først) + børs/valuta */
export function parseSeries(part: unknown): { bars: EqBar[]; meta: EqMeta } | { error: string } {
  if (!part || typeof part !== "object") return { error: "mangler i svar" };
  const p = part as { status?: unknown; message?: unknown; values?: unknown; meta?: unknown };
  if (p.status !== "ok") return { error: short(p.message, 160) ?? "fejl fra kilden" };
  const values = Array.isArray(p.values) ? p.values.slice(0, MAX_VALUES) : [];
  const bars: EqBar[] = [];
  for (const v of values) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const d = typeof r.datetime === "string" ? r.datetime.slice(0, 10) : "";
    if (!DAY_RE.test(d)) continue;
    const o = num(r.open);
    const h = num(r.high);
    const l = num(r.low);
    const c = num(r.close);
    if (!(o > 0 && h > 0 && l > 0 && c > 0) || h < l) continue;
    const vol = num(r.volume);
    bars.push({ d, o, h, l, c, v: vol >= 0 ? Math.round(vol) : null });
  }
  bars.sort((a, b) => (a.d < b.d ? -1 : 1));
  const m = (p.meta && typeof p.meta === "object" ? p.meta : {}) as Record<string, unknown>;
  const ccy = short(m.currency, 8);
  return { bars, meta: { exchange: short(m.exchange, 16), ccy: ccy && /^[A-Z]{3}$/.test(ccy) ? ccy : undefined } };
}

export interface DailyBatchResult {
  data: Record<string, { bars: EqBar[]; meta: EqMeta }>;
  errors: Record<string, string>;
  creditsLeft: number | null;
}

/** Dagsbars for op til 8 symboler i ét kald (1 credit pr. symbol). */
export async function fetchDailyBatch(
  tdSymbols: string[],
  opts: { apiKey: string; outputsize: number; signal?: AbortSignal },
): Promise<DailyBatchResult> {
  const q = new URLSearchParams({
    symbol: tdSymbols.join(","),
    interval: "1day",
    outputsize: String(Math.max(1, Math.min(MAX_VALUES, Math.round(opts.outputsize)))),
    order: "asc",
    apikey: opts.apiKey,
  });
  const res = await fetch(`${BASE}/time_series?${q}`, { cache: "no-store", signal: opts.signal });
  const leftHdr = res.headers.get("api-credits-left");
  const left = leftHdr === null ? null : Number(leftHdr);
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) throw new EqSourceError(res.status, `ugyldigt svar (HTTP ${res.status})`);
  // Fejl for hele kaldet (fx 429 minutgrænse eller forkert nøgle)
  if (body.status === "error" && typeof body.code === "number") {
    throw new EqSourceError(body.code, short(body.message, 160) ?? "fejl");
  }
  const data: DailyBatchResult["data"] = {};
  const errors: Record<string, string> = {};
  // Ét symbol: svaret er ikke nøglet pr. symbol
  const parts: Record<string, unknown> = tdSymbols.length === 1 ? { [tdSymbols[0]]: body } : body;
  for (const s of tdSymbols) {
    const r = parseSeries(parts[s]);
    if ("error" in r) errors[s] = r.error;
    else data[s] = r;
  }
  return { data, errors, creditsLeft: Number.isFinite(left) ? left : null };
}

/** Dato (YYYY-MM-DD) og minut-på-dagen i New York */
export function nyClock(ms: number): { day: string; minutes: number } {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** En dagsbar er endelig, når dagen er slut i New York (lukning 16:00 + 30 min margin) */
export function isFinalDay(d: string, nowMs: number): boolean {
  const ny = nyClock(nowMs);
  return d < ny.day || (d === ny.day && ny.minutes >= 16 * 60 + 30);
}

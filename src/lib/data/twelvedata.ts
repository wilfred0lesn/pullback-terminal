// Twelve Data (officiel API, gratis plan: 8 credits/minut, 800/dag, 1 credit pr. symbol).
// Kun timebars bruges — deres dagsbars lukker ikke kl. 17:00 New York.

import type { HourBar } from "./aggregate";

const BASE = "https://api.twelvedata.com";

export class TwelveDataError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
    this.name = "TwelveDataError";
  }
}

interface TdValue {
  datetime: string;
  open: string;
  high: string;
  low: string;
  close: string;
}

function parseUtc(s: string): number {
  // "YYYY-MM-DD HH:mm:ss" i UTC
  return Date.parse(s.replace(" ", "T") + "Z");
}

function toBars(values: TdValue[] | undefined): HourBar[] {
  if (!values) return [];
  const out: HourBar[] = [];
  for (const v of values) {
    const t = parseUtc(v.datetime);
    const o = Number(v.open);
    const h = Number(v.high);
    const l = Number(v.low);
    const c = Number(v.close);
    if (Number.isFinite(t) && o > 0 && h > 0 && l > 0 && c > 0) out.push({ t, o, h, l, c });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

export interface HourlyResult {
  bars: HourBar[];
  creditsLeft: number | null;
}

export interface HourlyOpts {
  apiKey: string;
  outputsize?: number;
  /** "YYYY-MM-DD HH:mm:ss" (UTC) — hent bars til og med dette tidspunkt */
  endDate?: string;
  signal?: AbortSignal;
}

/** Timebars for ét symbol, ældste først. */
export async function fetchHourly(tdSymbol: string, opts: HourlyOpts): Promise<HourlyResult> {
  const q = new URLSearchParams({
    symbol: tdSymbol,
    interval: "1h",
    outputsize: String(opts.outputsize ?? 5000),
    timezone: "UTC",
    order: "asc",
    apikey: opts.apiKey,
  });
  if (opts.endDate) q.set("end_date", opts.endDate);
  const res = await fetch(`${BASE}/time_series?${q}`, { cache: "no-store", signal: opts.signal });
  const left = res.headers.get("api-credits-left");
  const body = (await res.json()) as { status?: string; code?: number; message?: string; values?: TdValue[] };
  if (body.status !== "ok") {
    throw new TwelveDataError(body.code ?? res.status, body.message ?? `HTTP ${res.status}`);
  }
  return { bars: toBars(body.values), creditsLeft: left === null ? null : Number(left) };
}

/**
 * Timebars for flere symboler i ét kald (koster stadig 1 credit pr. symbol).
 * Returnerer et kort pr. symbol; symboler der fejler udelades og meldes i `errors`.
 */
export async function fetchHourlyBatch(
  tdSymbols: string[],
  opts: HourlyOpts,
): Promise<{ data: Record<string, HourBar[]>; errors: Record<string, string>; creditsLeft: number | null }> {
  if (tdSymbols.length === 1) {
    const one = await fetchHourly(tdSymbols[0], opts);
    return { data: { [tdSymbols[0]]: one.bars }, errors: {}, creditsLeft: one.creditsLeft };
  }
  const q = new URLSearchParams({
    symbol: tdSymbols.join(","),
    interval: "1h",
    outputsize: String(opts.outputsize ?? 5000),
    timezone: "UTC",
    order: "asc",
    apikey: opts.apiKey,
  });
  const res = await fetch(`${BASE}/time_series?${q}`, { cache: "no-store", signal: opts.signal });
  const left = res.headers.get("api-credits-left");
  const body = (await res.json()) as Record<string, unknown> & { status?: string; code?: number; message?: string };
  if (body.status === "error" && typeof body.code === "number") {
    throw new TwelveDataError(body.code, String(body.message ?? "Error"));
  }
  const data: Record<string, HourBar[]> = {};
  const errors: Record<string, string> = {};
  for (const s of tdSymbols) {
    const part = body[s] as { status?: string; message?: string; values?: TdValue[] } | undefined;
    if (part && part.status === "ok") data[s] = toBars(part.values);
    else errors[s] = part?.message ?? "Missing from the response";
  }
  return { data, errors, creditsLeft: left === null ? null : Number(left) };
}

export function fmtUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

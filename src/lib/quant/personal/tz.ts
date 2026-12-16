// Time zones for MIN KANT using Intl (DST-correct, no packages).
// FTMO's journal holds platform time (MT5, normally EET = Europe/Athens); the daily loss limit
// resets at midnight CE(S)T (Europe/Prague). Both are assumptions and can be overridden per account.

export const DEFAULT_CSV_TZ = "Europe/Athens";
export const DEFAULT_RESET_TZ = "Europe/Prague";

const fmts = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fmts.set(tz, f);
  }
  return f;
}

export function validTimeZone(tz: string): boolean {
  try {
    fmt(tz);
    return true;
  } catch {
    return false;
  }
}

function parts(ms: number, tz: string) {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}

/** The zone's offset from UTC (ms) at time utcMs. */
function offsetMs(utcMs: number, tz: string): number {
  const p = parts(utcMs, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

/** Wall clock "YYYY-MM-DDTHH:mm:ss" in zone tz → UTC ms. Ambiguous hours (autumn) → the first; nonexistent (spring) → shifted forward. */
export function wallToUtcMs(wall: string, tz: string): number {
  const w = Date.parse(`${wall}Z`);
  const g = w - offsetMs(w, tz);
  const o2 = offsetMs(g, tz);
  const r = w - o2;
  return offsetMs(r, tz) === o2 ? r : Math.min(g, r);
}

/** UTC ms → "YYYY-MM-DDTHH:mm:ssZ". */
export const isoUtc = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Trading day (YYYY-MM-DD) for a UTC time in zone tz. */
export function dayIn(isoOrMs: string | number, tz: string): string {
  const p = parts(typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs), tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

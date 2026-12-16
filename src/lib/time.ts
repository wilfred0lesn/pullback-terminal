// Handelsdage med close kl. 17:00 New York — samme snit som OANDA-dagsbars på
// TradingView og FTMO's MT5-server (GMT+2/+3). Søndag 17:00 NY hører til mandag.

const NY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export interface NyParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
}

export function nyParts(ms: number): NyParts {
  const parts = NY_FMT.formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour"), mm: get("minute") };
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Dato (UTC-midnat i ms) for handelsdagen som tidspunktet hører til, inkl. weekenddage. */
function shiftedDayMs(ms: number): number {
  const p = nyParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d + (p.hh >= 17 ? 1 : 0));
}

/** Handelsdag (YYYY-MM-DD) for et tidspunkt, eller null i weekenden. */
export function tradingDay(ms: number): string | null {
  const t = shiftedDayMs(ms);
  const wd = new Date(t).getUTCDay();
  if (wd === 0 || wd === 6) return null;
  return iso(t);
}

// Timebars kommer i lange sammenhængende rækker, så NY-opslaget caches pr. UTC-time.
interface Slot {
  day: string | null;
  /** Første time efter rollover (17:00–18:00 New York) */
  rollover: boolean;
}
const slotCache = new Map<number, Slot>();

export function tradingSlot(ms: number): Slot {
  const key = Math.floor(ms / 3600000);
  const hit = slotCache.get(key);
  if (hit) return hit;
  const t = key * 3600000;
  const v: Slot = { day: tradingDay(t), rollover: nyParts(t).hh === 17 };
  if (slotCache.size > 400000) slotCache.clear();
  slotCache.set(key, v);
  return v;
}

export function tradingDayCached(ms: number): string | null {
  return tradingSlot(ms).day;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return iso(Date.UTC(y, m - 1, d + n));
}

export function isWeekday(day: string): boolean {
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd !== 0 && wd !== 6;
}

export function prevWeekday(day: string): string {
  let x = addDays(day, -1);
  while (!isWeekday(x)) x = addDays(x, -1);
  return x;
}

export function nextWeekday(day: string): string {
  let x = addDays(day, 1);
  while (!isWeekday(x)) x = addDays(x, 1);
  return x;
}

/** Læg n handelsdage (hverdage) til en dag. */
export function addWeekdays(day: string, n: number): string {
  let x = day;
  for (let i = 0; i < n; i++) x = nextWeekday(x);
  return x;
}

/** Tidspunkt (ms) hvor handelsdagen lukker: 17:00 New York på selve datoen. */
export function closeTimeMs(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  for (const utcHour of [21, 22]) {
    const t = Date.UTC(y, m - 1, d, utcHour);
    if (nyParts(t).hh === 17) return t;
  }
  return Date.UTC(y, m - 1, d, 22);
}

/** Tidspunkt (ms) hvor handelsdagen åbner: 17:00 New York dagen før (søndag for mandag). */
export function openTimeMs(day: string): number {
  const prev = addDays(day, -1);
  return closeTimeMs(prev);
}

export interface SessionClock {
  /** Dagen der dannes lige nu (null i weekenden) */
  forming: string | null;
  /** Seneste lukkede handelsdag */
  lastClosed: string;
  /** Næste daglige close (ms) */
  nextCloseMs: number;
  /** Er FX-markedet åbent */
  open: boolean;
}

export function sessionClock(nowMs: number): SessionClock {
  const t = shiftedDayMs(nowMs);
  const label = iso(t);
  const wd = new Date(t).getUTCDay();
  if (wd !== 0 && wd !== 6) {
    return {
      forming: label,
      lastClosed: prevWeekday(label),
      nextCloseMs: closeTimeMs(label),
      open: true,
    };
  }
  const lastClosed = prevWeekday(label);
  const nextDay = nextWeekday(label);
  return { forming: null, lastClosed, nextCloseMs: closeTimeMs(nextDay), open: false };
}

// ── Hvornår man bør handle i MT5 ───────────────────────────────────────────
// Rollover-timen (17:00–18:00 New York) har spread-spikes: CADJPY-short 7. dec. 2026 blev lukket kl. 17:11 NY
// til 112.608, mens timebaren lå på 112.525–112.566 — ca. 5–8 pip dyrere, halvdelen af gevinsten.
// Swap trækkes kl. 17:00 NY (FTMO-servertid 00:00), så en lukning lige efter koster også en ekstra nat.

const DK_FMT = new Intl.DateTimeFormat("da-DK", { timeZone: "Europe/Copenhagen", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Klokkeslæt i dansk tid (HH.MM) — brugerne sidder i Danmark, MT5 viser servertid. */
export function dkClock(ms: number): string {
  return DK_FMT.format(new Date(ms)).replace(":", ".");
}

export interface ExecWindow {
  /** 17:00–18:00 New York: bredt spread, undgå at handle */
  rollover: boolean;
  /** Sidste time før 17:00 New York: luk nu, hvis exit udløses ved close */
  preClose: boolean;
  /** Dansk klokkeslæt for 17:00 og 18:00 New York i dag */
  closeDk: string;
  reopenDk: string;
}

export function execWindow(ms: number): ExecWindow {
  const p = nyParts(ms);
  const sec = Math.floor(ms / 1000) % 60;
  // Instant for 17:00 NY på samme NY-dato (DST-sikkert, fordi vi går ud fra NY-urets egne minutter)
  const close = ms - ((p.hh - 17) * 60 + p.mm) * 60000 - sec * 1000 - (ms % 1000);
  return {
    rollover: p.hh === 17,
    preClose: p.hh === 16,
    closeDk: dkClock(close),
    reopenDk: dkClock(close + 3600000),
  };
}

/** Kort råd til at lukke/åbne i MT5 nu, eller null når tidspunktet er fint. */
export function execAdvice(ms: number): string | null {
  const w = execWindow(ms);
  if (w.rollover) return `Rollover-timen (kl. ${w.closeDk}–${w.reopenDk} dansk tid): spreadet er bredt. Vent til efter kl. ${w.reopenDk}.`;
  if (w.preClose) return `Dagen lukker kl. ${w.closeDk} dansk tid. Handl før da, ellers efter kl. ${w.reopenDk} — ikke i rollover-timen.`;
  return null;
}

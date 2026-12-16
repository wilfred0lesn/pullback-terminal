// Hvilke aktier skal hentes nu? Ren logik (ingen I/O), så den kan enhedstestes.
import { nyClock, isFinalDay } from "./source";
import type { EqUniverseEntry } from "./universe";

/** Dagen før (YYYY-MM-DD) */
function prevDay(d: string): string {
  return new Date(Date.parse(d + "T12:00:00Z") - 86400000).toISOString().slice(0, 10);
}

function isWeekend(d: string): boolean {
  const wd = new Date(d + "T12:00:00Z").getUTCDay();
  return wd === 0 || wd === 6;
}

/**
 * Seneste hverdag hvis dagsbar burde være endelig nu (lukning i New York + margin).
 * Helligdage kendes ikke her; de klares af at hvert symbol højst forsøges én gang pr. dag med svar.
 */
export function expectedDay(nowMs: number): string {
  let d = nyClock(nowMs).day;
  if (!isFinalDay(d, nowMs)) d = prevDay(d);
  while (isWeekend(d)) d = prevDay(d);
  return d;
}

/**
 * Aktier der mangler `day`: først dem der ikke er forsøgt i dag, så dem uden data (backfill),
 * så dem der er længst bagud. Højst to forsøg pr. symbol pr. dag (helligdage koster derfor
 * højst 2 credits pr. symbol).
 */
export function pickDue(
  universe: readonly EqUniverseEntry[],
  lastDates: Record<string, string | undefined>,
  tries: Record<string, { day: string; n: number } | undefined>,
  day: string,
  max: number,
): EqUniverseEntry[] {
  const due = universe.filter((u) => {
    const last = lastDates[u.sym];
    if (last && last >= day) return false;
    const t = tries[u.sym];
    return !(t && t.day === day && t.n >= 2);
  });
  const triedToday = (s: string) => (tries[s]?.day === day ? tries[s]!.n : 0);
  due.sort((a, b) => triedToday(a.sym) - triedToday(b.sym) || (lastDates[a.sym] ?? "").localeCompare(lastDates[b.sym] ?? ""));
  return due.slice(0, max);
}

/** Ønsket historik pr. symbol: ~5 år handelsdage + margin (Quants analyser anbefaler 1260). */
export const DEEP_BARS = 1300;

/**
 * Symboler der endnu ikke har fået den dybe historik (5 år), og som ikke allerede er valgt eller forsøgt
 * i dag. Bruger kun ledig kapacitet efter de daglige opdateringer, så backfillet fordeles over flere nætter
 * og aldrig fortrænger den seneste handelsdag.
 */
export function pickDeep(
  universe: readonly EqUniverseEntry[],
  deep: Record<string, string | undefined>,
  deepTried: Record<string, string | undefined>,
  day: string,
  exclude: ReadonlySet<string>,
  max: number,
): EqUniverseEntry[] {
  if (max <= 0) return [];
  return universe.filter((u) => !deep[u.sym] && deepTried[u.sym] !== day && !exclude.has(u.sym)).slice(0, max);
}

/**
 * Er kildens kurser blevet omregnet bagud siden sidst (typisk et aktiesplit, som kilden justerer historikken for)?
 * Sammenligner lukkekurser på fælles datoer; medianafvigelse over 2 % betyder, at de gemte bars skal hentes
 * forfra, ellers opstår et falsk kursspring i serien.
 */
export function sourceRebased(stored: readonly { d: string; c: number }[], fetched: readonly { d: string; c: number }[]): boolean {
  const have = new Map(stored.map((b) => [b.d, b.c]));
  const dev: number[] = [];
  for (const b of fetched) {
    const c = have.get(b.d);
    if (c && c > 0 && b.c > 0) dev.push(Math.abs(b.c / c - 1));
  }
  if (dev.length < 3) return false;
  dev.sort((a, b) => a - b);
  return dev[Math.floor(dev.length / 2)] > 0.02;
}

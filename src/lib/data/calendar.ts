// Økonomisk kalender (ECO). Kilde: Forex Factorys offentlige ugeeksport (JSON, ingen nøgle).
// Svaret er eksterne data og behandles som utroværdigt: kun kendte felter, faste længder, kun vores valutaer.

import { CURRENCIES } from "../config";

export const CALENDAR_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
/** Kilden tillader kun få kald; kalenderen ændrer sig sjældent i løbet af dagen. */
export const CALENDAR_TTL_MS = 6 * 3600 * 1000;

/** 3 = høj, 2 = mellem, 1 = lav, 0 = helligdag */
export type Impact = 0 | 1 | 2 | 3;

export interface EcoEvent {
  /** Tidspunkt i ms (UTC) */
  t: number;
  ccy: string;
  title: string;
  impact: Impact;
  /** Forventning og forrige tal, som kilden skriver dem (fx "0.3%") */
  fc: string;
  prev: string;
}

export interface EcoData {
  /** Hvornår kalenderen blev hentet */
  asof: number;
  events: EcoEvent[];
}

const IMPACT: Record<string, Impact> = { high: 3, medium: 2, low: 1, holiday: 0 };
const CCY = new Set<string>(CURRENCIES);

const clean = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        // Kontroltegn og usynlige retningsmærker fjernes; resten vises som ren tekst af React
        .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, "")
        .trim()
        .slice(0, max)
    : "";

/** Gør kildens rå svar til en ren, sorteret liste. Ukendte eller ufuldstændige rækker droppes. */
export function parseCalendar(raw: unknown): EcoEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: EcoEvent[] = [];
  for (const row of raw.slice(0, 2000)) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const ccy = clean(r.country, 3).toUpperCase();
    if (!CCY.has(ccy)) continue;
    const title = clean(r.title, 80);
    const t = typeof r.date === "string" ? Date.parse(r.date) : NaN;
    const impact = IMPACT[clean(r.impact, 12).toLowerCase()];
    if (!title || !Number.isFinite(t) || impact === undefined) continue;
    out.push({ t, ccy, title, impact, fc: clean(r.forecast, 16), prev: clean(r.previous, 16) });
  }
  out.sort((a, b) => a.t - b.t || b.impact - a.impact || (a.ccy < b.ccy ? -1 : 1));
  return out.slice(0, 600);
}

export async function fetchCalendar(nowMs = Date.now()): Promise<EcoData> {
  const res = await fetch(CALENDAR_URL, {
    cache: "no-store",
    headers: { accept: "application/json", "user-agent": "calendar-client/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`calendar: HTTP ${res.status}`);
  const events = parseCalendar(await res.json());
  if (!events.length) throw new Error("calendar: empty answer");
  return { asof: nowMs, events };
}

/** Skal kalenderen hentes igen? (aldrig hentet, for gammel, eller alle begivenheder ligger i fortiden) */
export function calendarStale(eco: EcoData | null | undefined, nowMs: number): boolean {
  if (!eco) return true;
  const age = nowMs - eco.asof;
  if (age > CALENDAR_TTL_MS) return true;
  const allPast = !eco.events.length || eco.events[eco.events.length - 1].t < nowMs;
  return allPast && age > 3600 * 1000;
}

/**
 * Begivenheder der rammer en handel i et par: mellem nu og `hours` frem, mindst `minImpact`.
 * Bruges til advarsler på ordresedler og åbne positioner.
 */
export function eventsFor(eco: EcoData | null | undefined, ccys: string[], nowMs: number, hours: number, minImpact: Impact = 3): EcoEvent[] {
  if (!eco) return [];
  const set = new Set(ccys);
  const end = nowMs + hours * 3600 * 1000;
  return eco.events.filter((e) => e.impact >= minImpact && set.has(e.ccy) && e.t >= nowMs && e.t <= end);
}

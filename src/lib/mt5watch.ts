// MT5-vagten: scripts/mt5-watch.mjs på ejerens Mac melder hvert minut og ved hvert skift i MT5, om MT5 kan handle selv. Rene funktioner.
// Kun aflæsning: intet her kan slå Algo Trading til eller røre en ordre.

import type { AlertMessage } from "./alerts";
import type { Mt5Status } from "./labui/mt5";

export interface Mt5Watch {
  v: 1;
  /** Hvornår Mac'en meldte ind (ms) */
  at: number;
  /** Kører MT5-programmet */
  running: boolean;
  /** Er knappen Algo Trading slået til. null = kunne ikke aflæses */
  algo: boolean | null;
  /** Ligger FTMO-QS på et chart. null = kunne ikke aflæses */
  ea: boolean | null;
}

/** Ældre meldinger tæller ikke: Mac'en sover eller er slukket, og så handler MT5 heller ikke */
export const WATCH_FRESH_MS = 30 * 60_000;

const tri = (x: unknown) => x === null || typeof x === "boolean";

export function parseWatch(x: unknown): Mt5Watch | null {
  const w = x as Mt5Watch | null;
  return w && typeof w === "object" && w.v === 1 && Number.isFinite(w.at) && typeof w.running === "boolean" && tri(w.algo) && tri(w.ea) ? w : null;
}

/** Hvad forhindrer MT5 i at handle lige nu? null = intet kendt problem */
export function mt5Problem(w: Mt5Watch | null, now: number): { short: string; fix: string } | null {
  if (!w || now - w.at > WATCH_FRESH_MS) return { short: "Mac'en har ikke meldt ind", fix: "Tænd Mac'en, åbn MT5, og tjek at Algo Trading er grøn." };
  if (!w.running) return { short: "MT5 kører ikke", fix: "Åbn MT5 på Mac'en, og tjek at Algo Trading er grøn." };
  if (w.algo === false) return { short: "Algo Trading er slået fra", fix: "Tryk på Algo Trading i MT5, så knappen bliver grøn." };
  if (w.ea === false) return { short: "EA'en er ikke på et chart", fix: "Træk FTMO-QS ind på et chart i MT5." };
  return null;
}

/** Handelsdag i dansk tid: mandag-fredag, undtagen 25/12 og 1/1, hvor valutamarkedet er lukket. */
export function isTradingDay(now: number): boolean {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Copenhagen", weekday: "short", month: "numeric", day: "numeric" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]),
  );
  if (p.weekday === "Sat" || p.weekday === "Sun") return false;
  return !(p.month === "12" && p.day === "25") && !(p.month === "1" && p.day === "1");
}

/** Notifikationen til telefonen, eller null når der ikke er noget at gøre. */
export function composeMt5Alert(w: Mt5Watch | null, now: number): AlertMessage | null {
  if (!isTradingDay(now)) return null;
  const p = mt5Problem(w, now);
  return p && { title: "MT5 handler ikke automatisk", body: `${p.short}. ${p.fix}`, tag: "mt5-auto", actionable: true, url: "/" };
}

export function watchStatus(w: Mt5Watch, now: number): Mt5Status {
  const p = mt5Problem(w, now);
  const ageMs = Math.max(0, now - w.at);
  if (!p) {
    const unknown = w.algo === null || w.ea === null;
    return unknown
      ? { state: "stale", label: "STALE", ageMs, detail: "MT5 kører, men Algo Trading kunne ikke aflæses", halted: false }
      : { state: "live", label: "LIVE", ageMs, detail: "MT5 kører · Algo Trading er til · EA'en er på et chart", halted: false };
  }
  const off = ageMs > WATCH_FRESH_MS || !w.running;
  return { state: off ? "offline" : "signal", label: off ? "OFFLINE" : "SIGNAL-ONLY", ageMs, detail: `${p.short} · handler IKKE automatisk`, halted: false };
}

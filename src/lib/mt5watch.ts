// MT5-vagten: scripts/mt5-watch.mjs på ejerens Mac melder hvert minut og ved hvert skift i MT5, om MT5 kan handle selv. Rene funktioner.
// Kun aflæsning: intet her kan slå Algo Trading til eller røre en ordre.

import type { AlertMessage } from "./alerts";
import type { Mt5Status } from "./labui/mt5";
import type { TradeRow } from "./store";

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
  /** MT5's egen kurs og gevinst (inkl. swap) for åbne handler. at = hvornår MT5 skrev dem (ms) */
  quotes?: { at: number; rows: { id: string; px: number; pnl: number }[] };
}

/** Ældre meldinger tæller ikke: Mac'en sover eller er slukket, og så handler MT5 heller ikke */
export const WATCH_FRESH_MS = 30 * 60_000;

/** Så længe må MT5's kurs bruges. Servicen skriver hvert minut; er den ældre, bruges sidens egen kurs. */
export const QUOTE_FRESH_MS = 5 * 60_000;

const tri = (x: unknown) => x === null || typeof x === "boolean";

export function parseWatch(x: unknown): Mt5Watch | null {
  const w = x as Mt5Watch | null;
  return w && typeof w === "object" && w.v === 1 && Number.isFinite(w.at) && typeof w.running === "boolean" && tri(w.algo) && tri(w.ea) ? w : null;
}

/** Sætter MT5's kurs og gevinst på de åbne handler, når de er friske. Uden friske tal er listen uændret. */
export function withLive(trades: TradeRow[], w: Mt5Watch | null, now: number): TradeRow[] {
  const q = w?.quotes;
  if (!q || !Number.isFinite(q.at) || Math.abs(now - q.at) > QUOTE_FRESH_MS || !Array.isArray(q.rows)) return trades;
  const rows = new Map(q.rows.filter((r) => r && r.px > 0 && Number.isFinite(r.px) && Number.isFinite(r.pnl)).map((r) => [r.id, r]));
  return trades.map((t) => {
    const r = t.status === "open" ? rows.get(t.id) : undefined;
    return r ? { ...t, live: { px: r.px, pnl: r.pnl } } : t;
  });
}

/** Hvad forhindrer MT5 i at handle lige nu? null = intet kendt problem */
export function mt5Problem(w: Mt5Watch | null, now: number): { short: string; fix: string } | null {
  if (!w || now - w.at > WATCH_FRESH_MS) return { short: "The Mac has not checked in", fix: "Turn on the Mac, open MT5 and check that Algo Trading is green." };
  if (!w.running) return { short: "MT5 is not running", fix: "Open MT5 on the Mac and check that Algo Trading is green." };
  if (w.algo === false) return { short: "Algo Trading is off", fix: "Click Algo Trading in MT5 so the button turns green." };
  if (w.ea === false) return { short: "The EA is not on a chart", fix: "Drag FTMO-QS onto a chart in MT5." };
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
  return p && { title: "MT5 is not trading automatically", body: `${p.short}. ${p.fix}`, tag: "mt5-auto", actionable: true, url: "/" };
}

export function watchStatus(w: Mt5Watch, now: number): Mt5Status {
  const p = mt5Problem(w, now);
  const ageMs = Math.max(0, now - w.at);
  if (!p) {
    const unknown = w.algo === null || w.ea === null;
    return unknown
      ? { state: "stale", label: "STALE", ageMs, detail: "MT5 is running, but Algo Trading could not be read", halted: false }
      : { state: "live", label: "LIVE", ageMs, detail: "MT5 is running · Algo Trading is on · The EA is on a chart", halted: false };
  }
  const off = ageMs > WATCH_FRESH_MS || !w.running;
  return { state: off ? "offline" : "signal", label: off ? "OFFLINE" : "SIGNAL-ONLY", ageMs, detail: `${p.short} · NOT trading automatically`, halted: false };
}

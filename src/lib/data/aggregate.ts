import type { Bar } from "../quant/engine";
import { closeTimeMs, tradingSlot } from "../time";

export interface HourBar {
  /** Barens åbningstid i UTC (ms) */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface DayBar extends Bar {
  /** Antal timebars i dagen */
  nHours: number;
  /** Åbningstid for dagens sidste timebar (ms) */
  lastT: number;
}

export interface AggregateOptions {
  /**
   * Lad den første time efter rollover (17:00–18:00 New York) kun bidrage med sin krop
   * (open/close) til dagens high/low. I den time er spreadet meget bredt, og væger dér er
   * spread-støj — ikke kurser man kan handle på. Uden klipning sættes fx 38 % af EURGBP's
   * daglige yderpunkter i netop den time, og ATR bliver kunstigt høj i forhold til
   * mid-pris-data som OANDA på TradingView.
   */
  clipRollover?: boolean;
}

/** Saml timebars til handelsdage med close 17:00 New York. Weekend-bars droppes. */
export function aggregateDays(hours: HourBar[], opt: AggregateOptions = {}): DayBar[] {
  const clip = opt.clipRollover ?? true;
  const sorted = hours.length > 1 && hours[0].t > hours[hours.length - 1].t ? [...hours].reverse() : hours;
  const out: DayBar[] = [];
  let cur: DayBar | null = null;
  let lastT = -Infinity;
  for (const b of sorted) {
    if (b.t <= lastT) continue; // dubletter / uorden
    if (!(b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0)) continue;
    lastT = b.t;
    const slot = tradingSlot(b.t);
    const day = slot.day;
    if (!day) continue;
    const hi = clip && slot.rollover ? Math.max(b.o, b.c) : b.h;
    const lo = clip && slot.rollover ? Math.min(b.o, b.c) : b.l;
    if (!cur || cur.d !== day) {
      cur = { d: day, o: b.o, h: hi, l: lo, c: b.c, nHours: 1, lastT: b.t };
      out.push(cur);
    } else {
      if (hi > cur.h) cur.h = hi;
      if (lo < cur.l) cur.l = lo;
      cur.c = b.c;
      cur.nHours += 1;
      cur.lastT = b.t;
    }
  }
  return out;
}

export const FINAL_GRACE_MS = 3 * 60 * 1000;

/**
 * Er dagsbaren endelig? Kræver at dagen er lukket (17:00 NY passeret) OG at vi har
 * dagens sidste time (16:00–17:00 NY) — ellers kan close være en time forældet.
 * Efter 6 timer accepteres det der er (helligdage med kort session).
 */
export function isFinal(day: DayBar, nowMs: number): boolean {
  const close = closeTimeMs(day.d);
  // 3 minutters margin, så leverandørens sidste timebar når at blive færdig
  if (nowMs < close + FINAL_GRACE_MS) return false;
  if (day.lastT >= close - 3600000) return true;
  return nowMs >= close + 6 * 3600000;
}

// Hvad der skal tegnes i et par: din egen handel, dagens signal, modellens handel, ventetiden på et signal, eller ingenting.
// Alt er tal, terminalen allerede har. Her vælges kun, hvilke der hører sammen. Tegningen og målestokken bruger det samme valg.
import type { OpenPosition } from "./derive";
import type { SymSnap } from "./snapshot";
import { isWeekday, nextWeekday } from "./time";

export type CaseKind = "open" | "signal" | "model" | "wait" | "none";

export interface TradeCase {
  kind: CaseKind;
  /** 1 = køb, -1 = salg, 0 = intet */
  side: number;
  entry: number | null;
  stop: number | null;
  /** Hvor modellen går ud. Ved en handel, der skal lukkes nu, er det den seneste lukkekurs. */
  exit: number | null;
  /** Dagen i s.chart, hvor handlen begynder. Halve tal ligger mellem to dage. */
  from: number;
  /** Handelsdage frem fra i dag, som handlen fylder i tegningen */
  ahead: number;
  /** Tidsstoppets dag, når den er kendt. null = længden er ukendt, og kanten tegnes brudt. */
  until: string | null;
  /** Modellen er ude: luk handlen */
  closeNow: boolean;
  position: OpenPosition | null;
}

/** Så mange dage fylder en handel uden slutdato */
export const OPEN_AHEAD = 10;

/** Hverdage efter `from` til og med `to` */
export function weekdaysTo(from: string, to: string): number {
  let n = 0;
  let d = from;
  while (d < to && n < 400) {
    d = nextWeekday(d);
    if (d <= to && isWeekday(d)) n++;
  }
  return n;
}

export const trendOf = (score: number | null, thr: number) => (score == null || Math.abs(score) <= thr ? 0 : Math.sign(score));

export function tradeCase(s: SymSnap, lastClosed: string, regimeThr: number, mine: OpenPosition | null = null): TradeCase {
  const n = s.chart.d.length;
  const base: TradeCase = { kind: "none", side: 0, entry: null, stop: null, exit: null, from: n, ahead: OPEN_AHEAD, until: null, closeNow: false, position: null };
  const ahead = s.timeStopDay ? Math.max(1, weekdaysTo(lastClosed, s.timeStopDay)) : OPEN_AHEAD;
  if (mine) {
    const day = mine.t.opened_at.slice(0, 10);
    let from = n - 1;
    while (from > 0 && s.chart.d[from] > day) from--;
    const out = mine.status !== "hold";
    // Et stop på 0 betyder, at handlen ikke har noget
    const stop = mine.t.stop_px > 0 ? mine.t.stop_px : null;
    return { ...base, kind: "open", side: mine.t.side, entry: mine.t.entry_px, stop, exit: out ? s.close : s.exitTrig, from, closeNow: out, position: mine };
  }
  if (s.sig) return { ...base, kind: "signal", side: s.sig, entry: s.close, stop: s.stop, exit: s.exitTrig, from: n - 0.5, ahead, until: s.timeStopDay };
  if (s.pos) return { ...base, kind: "model", side: s.pos, entry: s.entryPx, stop: s.stop, exit: s.exitTrig, from: Math.max(0, n - s.barsIn), ahead, until: s.timeStopDay };
  const next = trendOf(s.score, regimeThr);
  const limit = next > 0 ? s.longTrig : next < 0 ? s.shortTrig : null;
  if (next && limit != null) return { ...base, kind: "wait", side: next, entry: limit, stop: limit - next * s.stopDistNext, from: n + 0.5 };
  return base;
}

/** Målestokken: hvor mange pips 1 R er i parret lige nu. null, når der ikke er et stop at måle til. */
export function scaleOf(s: SymSnap, c: TradeCase): number | null {
  if (c.entry != null && c.stop != null) return Math.abs(c.entry - c.stop) / s.pip;
  // En åben handel uden stop har ingen 1 R. Ellers er det afstanden, et nyt signal ville få.
  return c.kind !== "open" && s.stopDistNext > 0 ? s.stopDistNext / s.pip : null;
}

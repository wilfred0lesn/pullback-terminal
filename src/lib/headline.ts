// Dagens ene sætning: det vigtigste lige nu. Overblikket og velkomstskærmen bruger den samme, så de aldrig siger noget forskelligt.
import type { ExitItem, TicketGroup } from "@/components/panels";
import type { WatchItem } from "./derive";
import { lots } from "./format";

export type HeadTone = "up" | "dn" | "amber" | "idle";
export type HeadStep = "close" | "order" | "soon" | "wait" | "hot" | "none";
export interface Headline {
  title: string;
  tone: HeadTone;
  step: HeadStep;
}

const side = (s: number) => (s > 0 ? "buy in" : "sell in");
const more = (n: number) => (n > 1 ? ` + ${n - 1} more` : "");

export function headline(x: { exits: ExitItem[]; pending: TicketGroup[]; soon: ExitItem[]; hot: WatchItem[]; missing: boolean; refreshing: boolean; closeDk: string }): Headline {
  if (x.exits.length) {
    const { p } = x.exits[0];
    return { title: `${p.status === "stop" ? "Check stop on" : "Close"} ${side(p.t.side)} ${p.t.symbol}${more(x.exits.length)}`, tone: "amber", step: "close" };
  }
  if (x.pending.length) {
    const { t, sym } = x.pending[0];
    const size = t.sizing.ok ? `${lots(t.sizing.lots)} lots` : "too small for the smallest lot";
    return { title: `${t.side > 0 ? "Buy" : "Sell"} ${sym} · ${size}${more(x.pending.length)}`, tone: t.side > 0 ? "up" : "dn", step: "order" };
  }
  if (x.soon.length) return { title: `Consider closing ${x.soon[0].p.t.symbol} before ${x.closeDk}`, tone: "amber", step: "soon" };
  if (x.missing) return { title: x.refreshing ? "Loading today's close…" : "Waiting for today's close", tone: "amber", step: "wait" };
  if (x.hot.length) return { title: `Possible signal${x.hot.length > 1 ? "s" : ""} at the close: ${x.hot.map((w) => w.s.sym).join(", ")}`, tone: "amber", step: "hot" };
  return { title: "Nothing to do today", tone: "idle", step: "none" };
}

/** Hilsen efter klokken i København */
export const greeting = (hour: number) => (hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

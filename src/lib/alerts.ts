// ALRT: beskeden der sendes, når en ny handelsdag er lukket. Ren funktion af snapshot + konti + journal.

import { derive } from "./derive";
import { day, lots, px } from "./format";
import type { Snapshot } from "./snapshot";
import type { Account, TradeRow } from "./store";

export interface AlertMessage {
  title: string;
  body: string;
  /** Samme tag erstatter en tidligere besked for samme dag */
  tag: string;
  /** Er der noget at gøre (ordre eller exit) */
  actionable: boolean;
  url: string;
}

export function composeAlert(snap: Snapshot, accounts: Account[], trades: TradeRow[]): AlertMessage {
  const multi = accounts.length > 1;
  const lines: string[] = [];
  let actions = 0;
  for (const a of accounts) {
    const d = derive(
      snap,
      a.settings,
      trades.filter((t) => t.account_id === a.id),
    );
    const pre = multi ? `${a.name}: ` : "";
    for (const p of d.exits) {
      lines.push(`${pre}✕ LUK ${p.t.side > 0 ? "LONG" : "SHORT"} ${p.t.symbol}${p.why ? ` · ${p.why}` : ""}`);
      actions++;
    }
    const ranked = d.tickets.filter((t) => t.rank > 0).sort((x, y) => x.rank - y.rank);
    const free = Math.max(0, a.settings.maxOpen - d.slotsUsed);
    for (const t of ranked.slice(0, free)) {
      lines.push(`${pre}${t.side > 0 ? "▲ KØB" : "▼ SÆLG"} ${t.s.sym} · ${lots(t.sizing.lots)} lot · stop ${px(t.stop, t.s.digits)}`);
      actions++;
    }
    const extra = ranked.length - Math.min(ranked.length, free);
    if (extra > 0) lines.push(`${pre}+${extra} signal${extra === 1 ? "" : "er"} uden ledig plads`);
  }
  const actionable = actions > 0;
  return {
    title: actionable ? `FTMO-QS · ${actions} handling${actions === 1 ? "" : "er"}` : "FTMO-QS · intet at gøre",
    body: lines.length ? lines.join("\n") : `Close ${day(snap.lastClosed)}: ingen nye ordrer eller exits.`,
    tag: `close-${snap.lastClosed}`,
    actionable,
    url: "/",
  };
}

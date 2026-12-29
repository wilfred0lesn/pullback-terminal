// Dagens trin og advarsler, og hvem der er med i den valgte handel. Reglerne er dem, panelerne og headline() altid har brugt:
// luk først, så nye ordrer, så det, der måske skal lukkes. Her regnes intet nyt, kun hvad der hører sammen.
import type { Account } from "@/lib/store";
import type { AccountCol } from "@/lib/compare";
import type { AccountView, OpenPosition } from "@/lib/derive";
import type { SymSnap } from "@/lib/snapshot";
import type { DashboardV1, LossLimits } from "@/lib/dashboard-types";
import type { ExitItem, TicketGroup, TicketRow } from "../panels";
import { lots, usd } from "@/lib/format";
import { trendOf, type TradeCase } from "@/lib/tradeCase";

export type StepKind = "close" | "check" | "order" | "soon";
export interface Step {
  key: string;
  kind: StepKind;
  sym: string;
  title: string;
  exits: ExitItem[];
  group: TicketGroup | null;
}

const VERB: Record<StepKind, string> = { close: "Close", check: "Check stop on", order: "", soon: "Close before the daily close?" };
/** Et stop på 0 betyder, at handlen ikke har noget */
export const bare = (p: OpenPosition) => !(p.t.stop_px > 0);
/** Hvad der er at sige om en åben handel. Uden et stop kan det ikke være ramt, uanset hvad statussen siger. */
export const whyOf = (p: OpenPosition) => (bare(p) ? `The trade has no stop. Set one in MT5 now.${p.status === "stop" ? "" : ` ${p.why}`}` : p.why);

/** Trinene i den rækkefølge, de skal gøres. `soon` er kun med i den sidste time før close. */
export function steps(x: { exits: ExitItem[]; pending: TicketGroup[]; soon: ExitItem[] }): Step[] {
  const out: Step[] = [];
  const add = (kind: StepKind, e: ExitItem) => {
    const key = `${kind}-${e.p.t.symbol}`;
    const old = out.find((s) => s.key === key);
    if (old) old.exits.push(e);
    else out.push({ key, kind, sym: e.p.t.symbol, title: `${kind === "check" && bare(e.p) ? "Set a stop on" : VERB[kind]} ${e.p.t.symbol}`, exits: [e], group: null });
  };
  for (const e of x.exits) add(e.p.status === "stop" ? "check" : "close", e);
  for (const g of x.pending) out.push({ key: `order-${g.sym}`, kind: "order", sym: g.sym, title: `${g.t.side > 0 ? "Buy" : "Sell"} ${g.sym}`, exits: [], group: g });
  for (const e of x.soon) add("soon", e);
  return out;
}

/** Kontonavne uden det første ord, når de alle deler det: "TEST 10K" bliver "10K" */
export function shortNames(names: string[]): (name: string) => string {
  const head = names[0]?.split(" ")[0];
  const cut = names.length > 1 && head && names.every((n) => n.startsWith(`${head} `) && n.length > head.length + 1);
  return (n) => (cut && n.startsWith(`${head} `) ? n.slice(head.length + 1) : n);
}

/** Det, der skal til for at vide, om en konto har brudt sin tabsgrænse. Term har begge dele. */
export interface LimitSource {
  dash: DashboardV1 | null;
  cols: AccountCol[];
}
export const brokenOn = (x: LimitSource, id: string) => broken(limitsOf(x.dash, id), x.cols.find((c) => c.id === id));

/** Hvorfor en konto ikke tager signalet, i et par ord. null = klar. Lots og risiko er de samme, uanset hvad der ventes på. */
export function waitsFor(r: TicketRow, x: LimitSource): string | null {
  if (r.t.taken) return null;
  if (brokenOn(x, r.a.id)) return "limit broken";
  if (!r.t.sizing.ok) return "too small";
  if (r.full) return "full";
  return r.t.clash ? `wait, ${r.t.clash}` : null;
}

/** Er der flere signaler end ledige pladser på kontoen, tages det med lavest omkostning først. Svaret er parret, der skal tages før. */
export function takeFirst(r: TicketRow, view: AccountView | undefined): { free: number; sym: string } | null {
  if (!view || r.t.taken) return null;
  const ranked = view.d.tickets.filter((x) => x.rank > 0).sort((a, b) => a.rank - b.rank);
  const free = Math.max(0, view.a.settings.maxOpen - view.d.slotsUsed);
  return free > 0 && ranked.length > free && r.t.rank > free ? { free, sym: ranked[0].s.sym } : null;
}

export interface Notice {
  key: string;
  title: string;
  text: string;
  /** Rød: kun en brudt tabsgrænse eller en handel uden stop */
  alarm?: boolean;
  /** Handlen, advarslen gælder */
  p?: OpenPosition;
}

export const limitsOf = (dash: DashboardV1 | null, id: string): LossLimits | null => {
  const a = dash?.accounts.state === "ok" ? dash.accounts.data.find((x) => x.id === id) : null;
  return a?.limits.state === "ok" ? a.limits.data : null;
};

export type LimitName = "Today" | "In total";
/** Alle brudte tabsgrænser på kontoen, den alvorligste først. Serverens tal, og ellers kontoens egne. */
export function allBroken(lim: LossLimits | null, col: AccountCol | undefined): LimitName[] {
  const out: LimitName[] = [];
  if (lim ? lim.maxLossRoomUsd <= 0 : !!col && col.floorRoom <= 0) out.push("In total");
  if (lim && lim.dailyLossRoomUsd <= 0) out.push("Today");
  return out;
}
export const broken = (lim: LossLimits | null, col: AccountCol | undefined): LimitName | null => allBroken(lim, col)[0] ?? null;

/** Det, der skal siges, før nogen handler. Det alvorligste først. */
export function notices(x: {
  views: AccountView[];
  cols: AccountCol[];
  dash: DashboardV1 | null;
  missing: boolean;
  refreshing: boolean;
  missingText: string;
  sysErr: string | null;
  mt5: { short: string; fix: string } | null;
  win: { rollover: boolean; preClose: boolean; closeDk: string; reopenDk: string };
  busy: boolean;
  /** Kontoen har intet mål */
  funded: (a: Account) => boolean;
}): Notice[] {
  const out: Notice[] = [];
  for (const { a, d } of x.views) {
    const b = allBroken(limitsOf(x.dash, a.id), x.cols.find((c) => c.id === a.id));
    // Kort, så "Do not open new trades" altid kan stå i feltet
    const where = b.length > 1 ? "today or in total" : b[0] === "Today" ? "today" : "in total";
    if (b.length) out.push({ key: `limit-${a.id}`, title: b.length > 1 ? "Both loss limits are broken" : "The loss limit is broken", text: `${a.name}: no room left ${where}. Do not open new trades.`, alarm: true });
    for (const p of d.open) if (bare(p)) out.push({ key: `stop-${p.t.id}`, title: `No stop on ${p.t.symbol}`, text: `${a.name}: the trade of ${lots(p.t.lots)} lots has no stop. Set one in MT5 now.`, alarm: true, p });
  }
  if (x.missing) out.push({ key: "data", title: x.refreshing ? "Loading today's prices" : "Today's prices are missing", text: x.missingText });
  if (x.sysErr) out.push({ key: "err", title: "The prices were not updated", text: x.sysErr });
  if (x.win.rollover) out.push({ key: "roll", title: `Do not trade before ${x.win.reopenDk}`, text: "The day is changing right now, and the spread is wide." });
  if (x.mt5) out.push({ key: "mt5", title: x.mt5.short, text: x.mt5.fix });
  if (x.win.preClose && !x.win.rollover && x.busy) out.push({ key: "pre", title: `Trade before ${x.win.closeDk}`, text: `The day closes soon. Else wait until ${x.win.reopenDk}.` });
  for (const { a, d } of x.views)
    if (d.budget.cushion <= 0 && !out.some((n) => n.key === `limit-${a.id}`)) out.push({ key: `buf-${a.id}`, title: `The buffer is used on ${a.name}`, text: `There is ${usd(d.budget.cushion)} above the floor and the safety margin.` });
    else if (!x.busy && !x.funded(a) && d.budget.need <= 0) out.push({ key: `goal-${a.id}`, title: `The target is reached on ${a.name}`, text: d.slotsUsed ? "Close open trades in MT5, and change phase when FTMO has confirmed." : "Change phase when FTMO has confirmed." });
  return out;
}

/** En konto i snittet A–A: højderne er kurser, resten er teksten ved søjlen */
export interface Cut {
  id: string;
  name: string;
  side: number;
  entry: number;
  stop: number | null;
  exit: number | null;
  loss: number;
  gain: number | null;
  /** Gevinsten er målt på en åben handel og ikke forventet */
  real: boolean;
  lots: number;
  waits: string | null;
  taken: boolean;
}

/** Alle konti med en handel i parret, ellers alle konti med en ordre fra dagens signal */
export function cutsOf(c: TradeCase, s: SymSnap, views: AccountView[], group: TicketGroup | undefined, short: (n: string) => string, limits: LimitSource): Cut[] {
  if (c.kind === "open")
    return views.flatMap(({ a, d }) =>
      d.open
        .filter((p) => p.t.symbol === s.sym)
        .map((p) => ({
          id: p.t.id,
          name: short(a.name),
          side: p.t.side,
          entry: p.t.entry_px,
          stop: p.t.stop_px > 0 ? p.t.stop_px : null,
          exit: p.nowPx ?? s.close,
          loss: p.t.risk_usd,
          gain: p.pnlUsd,
          real: true,
          lots: p.t.lots,
          waits: null,
          taken: true,
        })),
    );
  if (c.kind !== "signal" || !group || c.stop == null || c.entry == null) return [];
  const r = Math.abs(c.entry - c.stop);
  return group.rows.map((x) => ({
    id: x.a.id,
    name: short(x.a.name),
    side: x.t.side,
    entry: c.entry as number,
    stop: c.stop,
    exit: c.exit,
    loss: x.t.sizing.riskUsd,
    // Samme regnestykke som målet i tegningen: gevinst i R gange kontoens risiko
    gain: c.exit == null || !r ? null : (x.t.sizing.riskUsd * (c.exit - (c.entry as number)) * c.side) / r,
    real: false,
    lots: x.t.sizing.lots,
    waits: waitsFor(x, limits),
    taken: x.t.taken,
  }));
}

export type Mark = { text: string; act?: boolean; side?: number };
/** Sidste kolonne i listen over par */
export function markOf(s: SymSnap, thr: number, x: { close: boolean; stop: boolean; naked: boolean; open: boolean; taken: boolean }): Mark {
  if (x.naked) return { text: "No stop", act: true };
  if (x.stop) return { text: "Stop?", act: true };
  if (x.close) return { text: "Close", act: true };
  if (x.open) return { text: "open" };
  if (s.sig) return { text: s.sig > 0 ? "Buy" : "Sell", act: !x.taken };
  if (s.pos) return { text: "model", side: s.pos };
  const next = trendOf(s.score, thr);
  const limit = next > 0 ? s.longTrig : next < 0 ? s.shortTrig : null;
  return next && limit != null ? { text: `${Math.round(Math.abs(s.close - limit) / s.pip)} pips` } : { text: "no trend" };
}

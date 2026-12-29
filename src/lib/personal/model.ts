// MIN KANT: brugerens handler ved siden af modellens (C1) i samme periode. KUN visning: intet her ændrer signal, parametre
// eller sizing, og tallene må ikke bruges til at tune modellen (perioden fra 14. nov. 2026 er dens forseglede forward-test).
// Modellens handler er dem i snapshottet, altså R efter spread, swap og slippage.
import { oneSlotTrades } from "../derive";
import { FEW_TRADES, welch, type AnalyzedTrade, type EdgeVerdict, type Est } from "../quant/personal";
import type { Snapshot } from "../snapshot";
import { nextWeekday, tradingDay } from "../time";

/**
 * follow: samme par og retning, åbnet modellens entrydag eller dagen efter · late: samme retning, mens modellen allerede lå i handlen ·
 * against: modsat retning af modellens åbne handel · alone: modellen havde ingen handel i parret · other: parret er ikke blandt modellens
 */
export type HowKind = "follow" | "late" | "against" | "alone" | "other";
export const HOW: HowKind[] = ["follow", "late", "against", "alone", "other"];

export interface ModelStats {
  /** Handler med R */
  n: number;
  expR: Est | null;
  /** Andel 0..1 med R over 0 */
  win: number | null;
  pf: number | null;
  sumR: number;
  /** Største fald i samlet R fra en top, der starter i 0. 0 eller derover */
  ddR: number;
}
export interface ModelRow {
  symbol: string;
  side: "buy" | "sell";
  /** Handelsdage, YYYY-MM-DD */
  entry: string;
  exit: string;
  r: number;
  /** Med i rækken, hvor kun én handel er åben ad gangen */
  one: boolean;
  /** Brugeren tog signalet (follow) */
  taken: boolean;
}
export interface ModelCompare {
  /** Handelsdage for brugerens første og sidste åbning. Modellens handler er dem med entry i samme spand */
  from: string;
  to: string;
  you: ModelStats;
  one: ModelStats;
  all: ModelStats;
  /** Dig minus modellen med én handel ad gangen, Welch 95 % */
  diff: { expR: Est | null; verdict: EdgeVerdict; nYou: number; nModel: number; minTrades: number; movedYou: number; withheld?: true };
  how: { kind: HowKind; n: number; nWithR: number; avgR: number | null; netUsd: number }[];
  /** Modellens signaler i perioden, som brugeren ikke fulgte */
  missed: { n: number; avgR: number | null };
  /** Modellens handler fra perioden, der stadig er åbne og derfor ikke tæller */
  open: number;
  /** Efter exit. Tom ved ?summary=1 */
  trades: ModelRow[];
}
export interface ModelTrading {
  /** Seneste lukkede handelsdag i modellens data */
  asof: string;
  journal: ModelCompare | null;
  /** Nøgle = kontoens id. null, når kontoen ingen lukkede handler har */
  accounts: Record<string, ModelCompare | null>;
}
export type ModelFeed = Pick<Snapshot, "model" | "syms" | "lastClosed">;

const mean = (x: number[]) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : null);

/** `r` i lukkerækkefølge */
function stats(r: number[], ci: (x: number[]) => Est | null): ModelStats {
  let sum = 0, top = 0, ddR = 0, won = 0, lost = 0;
  for (const x of r) {
    sum += x;
    top = Math.max(top, sum);
    ddR = Math.max(ddR, top - sum);
    if (x > 0) won += x;
    else lost -= x;
  }
  return { n: r.length, expR: ci(r), win: r.length ? r.filter((x) => x > 0).length / r.length : null, pf: lost > 0 ? won / lost : null, sumR: sum, ddR };
}
/** Snit med 95 % t-interval: Welch mod et kendt nul */
const est = (r: number[]) => welch(null, r);

/** Handelsdagen for et tidspunkt; i weekenden den næste, for dér kan modellen tidligst handle */
function dayOf(iso: string): string {
  const ms = Date.parse(iso);
  return tradingDay(ms) ?? nextWeekday(new Date(ms).toISOString().slice(0, 10));
}

export function compareModel(feed: ModelFeed, trades: AnalyzedTrade[]): ModelCompare | null {
  if (!trades.length) return null;
  const { syms, trades: model } = feed.model;
  const mine = trades.map((t) => ({ t, day: dayOf(t.openTime), sym: syms.indexOf(t.symbol.toUpperCase().slice(0, 6)), side: t.side === "buy" ? 1 : -1 }));
  const days = mine.map((m) => m.day).sort();
  const from = days[0];
  const to = days[days.length - 1];

  // Modellens positioner pr. par, også dem der stadig er åbne og endnu ikke står blandt handlerne
  type Pos = { i: number; side: number; entry: string; exit: string };
  const held = syms.map((): Pos[] => []);
  model.forEach((t, i) => held[t[0]]?.push({ i, side: t[1], entry: t[3], exit: t[4] }));
  let open = 0;
  for (const s of feed.syms) {
    const side = s.pos || s.pendingExit;
    const at = syms.indexOf(s.sym);
    if (!side || !s.signalDate || at < 0) continue;
    const entry = nextWeekday(s.signalDate);
    held[at].push({ i: -1, side, entry, exit: "9999" });
    if (entry >= from && entry <= to) open++;
  }

  const taken = new Set<number>();
  const kinds = mine.map(({ day, sym, side }): HowKind => {
    if (sym < 0) return "other";
    const hit = held[sym].find((p) => p.side === side && day >= p.entry && day <= nextWeekday(p.entry));
    if (hit) {
      taken.add(hit.i);
      return "follow";
    }
    // Et exit fyldes på dagens åbning, så exitdagen tæller ikke med
    const on = held[sym].find((p) => day >= p.entry && day < p.exit);
    return !on ? "alone" : on.side === side ? "late" : "against";
  });

  const inside = model.map((_, i) => i).filter((i) => model[i][3] >= from && model[i][3] <= to);
  const slot = new Set(oneSlotTrades(feed, from).filter((i) => model[i][3] <= to));
  const order = inside.sort((a, b) => (model[a][4] < model[b][4] ? -1 : model[a][4] > model[b][4] ? 1 : a - b));
  const rOf = (l: AnalyzedTrade[]) => l.flatMap((t) => (t.inR && t.r !== null ? [t.r] : []));
  const youR = rOf([...trades].sort((a, b) => Date.parse(a.closeTime) - Date.parse(b.closeTime)));
  const oneR = order.filter((i) => slot.has(i)).map((i) => model[i][7]);
  const missed = order.filter((i) => !taken.has(i)).map((i) => model[i][7]);

  // Journalens handler med SL flyttet til entry eller i plus har ingen R. De er ofte gevinster, så "dårligere" kan være falsk
  const movedYou = trades.filter((t) => t.flags.includes("sl-moved") && !t.flags.includes("scratch")).length;
  const expR = youR.length > 1 && oneR.length > 1 ? welch(oneR, youR) : null;
  const few = youR.length < FEW_TRADES || oneR.length < FEW_TRADES;
  const raw: EdgeVerdict = few ? "too-few" : !expR?.ci ? "no-clear-difference" : expR.ci[0] > 0 ? "better" : expR.ci[1] < 0 ? "worse" : "no-clear-difference";
  const withheld = raw === "worse" && movedYou > 0.02 * (youR.length + movedYou);

  return {
    from,
    to,
    you: stats(youR, est),
    one: stats(oneR, est),
    all: stats(order.map((i) => model[i][7]), est),
    diff: { expR, verdict: withheld ? "no-clear-difference" : raw, nYou: youR.length, nModel: oneR.length, minTrades: FEW_TRADES, movedYou, ...(withheld && { withheld: true as const }) },
    how: HOW.map((kind) => {
      const l = trades.filter((_, i) => kinds[i] === kind);
      const r = rOf(l);
      return { kind, n: l.length, nWithR: r.length, avgR: mean(r), netUsd: l.reduce((s, t) => s + t.profitUsd, 0) };
    }),
    missed: { n: missed.length, avgR: mean(missed) },
    open,
    trades: order.map((i) => {
      const t = model[i];
      return { symbol: syms[t[0]], side: t[1] > 0 ? "buy" : "sell", entry: t[3], exit: t[4], r: t[7], one: slot.has(i), taken: taken.has(i) };
    }),
  };
}

/** null = modellens handler kunne ikke læses. Resten af MIN KANT skal virke alligevel. */
export async function modelTrading(imported: AnalyzedTrade[], accounts: { id: string; trades: AnalyzedTrade[] }[], snapshot: () => Promise<ModelFeed | null>): Promise<ModelTrading | null> {
  try {
    const feed = await snapshot();
    if (!feed?.model?.trades.length) return null;
    return { asof: feed.lastClosed, journal: compareModel(feed, imported), accounts: Object.fromEntries(accounts.map((a) => [a.id, compareModel(feed, a.trades)])) };
  } catch (e) {
    console.error("min kant: modellens handler kunne ikke læses", e instanceof Error ? e.message : e);
    return null;
  }
}

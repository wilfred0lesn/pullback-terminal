// Afledte visninger: ordre-tickets, exit-handlinger, positioner og overvågningsliste.
// Rene funktioner — bruges af UI'et og kan testes uden browser.

import { COST_PIPS, LIVE_SYMBOLS, SYMBOL_MAP, type AccountSettings } from "./config";
import { currencyClash } from "./research/portfolio";
import { riskBudget, sizeLots, type LotSizing, type RiskBudget } from "./quant/sizing";
import { REASONS, type Snapshot, type SymSnap } from "./snapshot";
import type { Account, TradeRow } from "./store";

export interface Ticket {
  s: SymSnap;
  side: 1 | -1;
  /** Signalbarens close (entry-reference) */
  entryRef: number;
  stop: number;
  dist: number;
  sizing: LotSizing;
  /** Seneste kurs (live hvis tilgængelig) */
  nowPx: number;
  /** Bevægelse siden signalet i R (positiv = i handlens retning) */
  driftR: number;
  /** Forventet exit-zone = SMA5 */
  tpZone: number;
  tpZoneR: number;
  /** Kurs hvor kontoen rammer target med disse lots */
  passPx: number | null;
  passR: number | null;
  timeStopDay: string | null;
  /** Allerede registreret i journalen */
  taken: boolean;
  /** Valuta hvor en åben handel allerede har samme retning (valutaregel), ellers null */
  clash: string | null;
  /** Lots er sat ned, fordi kursen nu ligger længere fra stoppet end ved signalet (fx weekend-gap) */
  gapAdjusted: boolean;
  /** Faktisk afstand til stop fra kursen nu, i prisenheder (≥ dist) */
  effDist: number;
  /** Tur/retur-omkostning i R (spread + kommission) — lavest tages først, når der kun er plads til én */
  costR: number;
  /** Rækkefølge blandt dagens signaler, der kan tages på kontoen (1 = tag denne først), ellers 0 */
  rank: number;
}

export interface OpenPosition {
  t: TradeRow;
  s: SymSnap | undefined;
  nowPx: number | null;
  pnlUsd: number | null;
  r: number | null;
  /** Hvad modellen siger om positionen */
  status: "hold" | "exit" | "stop" | "flat";
  why: string;
  /** Modellen går ud ved dagens close, hvis kursen holder (live-baren giver exit-signal) */
  exitAtClose: boolean;
}

export interface WatchItem {
  s: SymSnap;
  side: 1 | -1;
  trigger: number;
  refPx: number;
  /** Afstand til trigger i ATR (≤ 0 = udløst på nuværende kurs) */
  distAtr: number;
  distPips: number;
  /** Signal hvis dagen lukkede nu */
  hot: boolean;
}

export interface Derived {
  budget: RiskBudget;
  openRisk: number;
  open: OpenPosition[];
  closed: TradeRow[];
  tickets: Ticket[];
  exits: OpenPosition[];
  watch: WatchItem[];
  slotsUsed: number;
  /** Urealiseret P/L på åbne positioner */
  floating: number;
}

export const livePx = (s: SymSnap): number => s.live?.c ?? s.close;

const PAIRS = Object.fromEntries(Object.values(SYMBOL_MAP).map((x) => [x.sym, { base: x.base, quote: x.quote }]));

export function derive(snap: Snapshot, account: AccountSettings, trades: TradeRow[]): Derived {
  const bySym = new Map(snap.syms.map((s) => [s.sym, s]));
  const openTrades = trades.filter((t) => t.status === "open");
  const closed = trades.filter((t) => t.status === "closed");
  const openRisk = openTrades.reduce((sum, t) => sum + (t.risk_usd > 0 ? t.risk_usd : 0), 0);
  const budget = riskBudget(account, openRisk);

  // ── Åbne positioner ─────────────────────────────────────────────────────
  const open: OpenPosition[] = openTrades.map((t) => {
    const s = bySym.get(t.symbol);
    if (!s) return { t, s, nowPx: null, pnlUsd: null, r: null, status: "hold", why: "No data", exitAtClose: false };
    // MT5's egne tal, når de er friske; ellers regnes gevinsten ud fra sidste hentede kurs, uden swap
    const nowPx = t.live?.px ?? livePx(s);
    const pnlUsd = t.live?.pnl ?? (nowPx - t.entry_px) * t.side * t.lots * account.lotUnits * s.usdPerUnit;
    const r = t.risk_usd > 0 ? pnlUsd / t.risk_usd : null;
    // Er handlens eget stop ramt (seneste lukkede bar eller i dag)?
    const lastBar = s.chart;
    const li = lastBar.c.length - 1;
    const openedDay = t.opened_at.slice(0, 10);
    const barHit =
      li >= 0 && s.day >= openedDay && (t.side > 0 ? lastBar.l[li] <= t.stop_px : lastBar.h[li] >= t.stop_px);
    const liveHit = s.live ? (t.side > 0 ? s.live.l <= t.stop_px : s.live.h >= t.stop_px) : false;
    let status: OpenPosition["status"] = "hold";
    let why = "";
    let exitAtClose = false;
    if (barHit || liveHit) {
      status = "stop";
      why = "The stop appears to have been hit. Check MT5.";
    } else if (s.pendingExit === t.side) {
      status = "exit";
      why = s.pendingReason === "time" ? `Time stop (${snap.params.maxBars} bars)` : `The price closed across its ${snap.params.exitLen}-day average.`;
    } else if (s.pos === t.side) {
      status = "hold";
      why = `Exit when close ${t.side > 0 ? ">" : "<"} ${s.exitTrig?.toFixed(s.digits) ?? "–"}`;
      exitAtClose = !liveHit && s.live?.wouldSig === 2 * t.side;
      if (exitAtClose) why += ". Triggers at today's close if the price holds.";
    } else {
      status = "flat";
      why = "The model is out of this trade. Close it.";
    }
    return { t, s, nowPx, pnlUsd, r, status, why, exitAtClose };
  });

  // ── Nye signaler fra seneste lukkede dag ────────────────────────────────
  const tickets: Ticket[] = [];
  for (const s of snap.syms) {
    if ((s.sig !== 1 && s.sig !== -1) || s.day !== snap.lastClosed || s.stop === null || s.dist === null) continue;
    const side = s.sig as 1 | -1;
    const taken = openTrades.some((t) => t.symbol === s.sym && t.side === side);
    const nowPx = livePx(s);
    const driftR = ((nowPx - s.close) * side) / s.dist;
    // Gap-justering: ligger kursen længere fra stoppet end ved signalet, regnes lots ud fra den faktiske
    // afstand, så tabet ved stop stadig er ≤ budgettet. Lots sættes aldrig op, hvis kursen ligger tættere på.
    const effDist = Math.max(s.dist, (nowPx - s.stop) * side);
    const gapAdjusted = effDist > s.dist * 1.02;
    // Ticket-størrelse beregnes uden at trække handlens egen risiko fra, hvis den allerede er taget
    const sizing = sizeLots(budget.riskUsd, gapAdjusted ? effDist : s.dist, s.usdPerUnit, account);
    const tpZoneR = ((s.sma5 - s.close) * side) / s.dist;
    let passPx: number | null = null;
    let passR: number | null = null;
    if (sizing.ok && Number.isFinite(budget.need)) {
      const need = budget.need + account.tpBufUsd;
      passPx = (gapAdjusted ? nowPx : s.close) + (side * need) / (sizing.lots * account.lotUnits * s.usdPerUnit);
      passR = need / sizing.riskUsd;
    }
    tickets.push({
      s,
      side,
      entryRef: s.close,
      stop: s.stop,
      dist: s.dist,
      sizing,
      nowPx,
      driftR,
      tpZone: s.sma5,
      tpZoneR,
      passPx,
      passR,
      timeStopDay: s.timeStopDay,
      taken,
      clash: taken ? null : currencyClash({ sym: s.sym, side }, openTrades.map((t) => ({ sym: t.symbol, side: t.side })), PAIRS),
      gapAdjusted,
      effDist,
      costR: (2 * (COST_PIPS[s.sym] ?? snap.params.costPips) * s.pip) / s.dist,
      rank: 0,
    });
  }
  // Flere signaler samme dag: billigst i R først (kendt omkostning, ingen parameter)
  tickets.sort((a, b) => a.costR - b.costR);
  let rank = 0;
  for (const t of tickets) if (!t.taken && !t.clash && t.sizing.ok) t.rank = ++rank;

  // ── Overvågning: par der er armeret til næste close ─────────────────────
  const thr = snap.params.regimeThr;
  const watch: WatchItem[] = [];
  for (const s of snap.syms) {
    if (s.pos !== 0 || s.score === null || !(s.atr > 0)) continue;
    const side = s.score > thr ? 1 : s.score < -thr ? -1 : 0;
    if (side === 0) continue;
    const trigger = side > 0 ? s.longTrig : s.shortTrig;
    if (trigger === null) continue;
    const refPx = livePx(s);
    const gap = side > 0 ? refPx - trigger : trigger - refPx;
    watch.push({
      s,
      side,
      trigger,
      refPx,
      distAtr: gap / s.atr,
      distPips: gap / s.pip,
      hot: s.live ? s.live.wouldSig === side : false,
    });
  }
  watch.sort((a, b) => a.distAtr - b.distAtr);

  const floating = open.reduce((sum, p) => sum + (p.pnlUsd ?? 0), 0);
  return {
    budget,
    openRisk,
    open,
    closed,
    tickets,
    exits: open.filter((p) => p.status !== "hold"),
    watch,
    slotsUsed: openTrades.length,
    floating,
  };
}

/** MT5-venlig ordretekst til udklipsholderen. */
export function ticketText(t: Ticket): string {
  const d = t.s.digits;
  return [
    `${t.side > 0 ? "BUY" : "SELL"} ${t.s.sym}`,
    `Volume: ${t.sizing.lots.toFixed(2)} lots`,
    `Entry: market (ref ${t.entryRef.toFixed(d)})`,
    `Stop Loss: ${t.stop.toFixed(d)}`,
    `Exit: daily close ${t.side > 0 ? ">" : "<"} SMA7 or time stop ${t.timeStopDay ?? ""}`.trim(),
    `Risk: $${t.sizing.riskUsd.toFixed(2)}`,
  ].join("\n");
}

/** En konto med dens afledte visning. */
export interface AccountView {
  a: Account;
  d: Derived;
}

/**
 * Monte Carlo-input: backtestens R-multipler med hvert pars nuværende USD-risiko pr. lot.
 * `shift` lægges til hver handel (bruges til at afprøve en anden edge-antagelse).
 */
export function mcSamples(snap: Snapshot, lotUnits: number, shift = 0): { r: number; rpl: number }[] {
  const bySym = new Map(snap.syms.map((s) => [s.sym, s.stopDistNext * s.usdPerUnit * lotUnits]));
  const known = [...bySym.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const fallback = known.length ? known[Math.floor(known.length / 2)] : 1500;
  return snap.mc.map(([r, i]) => ({ r: r + shift, rpl: bySym.get(LIVE_SYMBOLS[i]?.sym ?? "") || fallback }));
}

/** Uden kendt handelstakt i snapshot */
export const TPY_FALLBACK = 60;
/** Handelstakten for én plads måles over de seneste år, hvor alle par har data */
const SLOT_RATE_YEARS = 5;

/**
 * Indeks i `snap.model.trades` for de handler, en konto med ÉN åben plads kunne have taget.
 * Samme regler som `simulatePortfolio`: et exit på åbningen frigør pladsen samme dag, et stop først dagen efter,
 * og den billigste handel (omkostning i R) vælges, når flere signaler kommer samme dag.
 * `from`: kontoen åbnes den dag, så ældre handler optager ikke pladsen.
 */
export function oneSlotTrades(snap: Pick<Snapshot, "model" | "syms">, from = ""): number[] {
  const { syms, trades } = snap.model;
  const stopOf = new Map(snap.syms.map((s) => [s.sym, s.stopDistNext / s.pip]));
  const cost = syms.map((s) => (COST_PIPS[s] ?? 1) / (stopOf.get(s) || 100));
  const order = trades.map((_, i) => i).filter((i) => trades[i][3] >= from).sort((a, b) => {
    const x = trades[a];
    const y = trades[b];
    return x[3] < y[3] ? -1 : x[3] > y[3] ? 1 : cost[x[0]] - cost[y[0]] || x[0] - y[0];
  });
  const stop = REASONS.indexOf("stop");
  const out: number[] = [];
  let busyTo = "";
  let byStop = false;
  for (const i of order) {
    const t = trades[i];
    if (t[3] < busyTo || (byStop && t[3] === busyTo)) continue;
    out.push(i);
    busyTo = t[4];
    byStop = t[8] === stop;
  }
  return out;
}

/**
 * Handelspulje og takt til Monte Carlo for en konto.
 * Med én plads bruges kun de handler, der kunne tages efter hinanden. Ellers afspilles overlappende signaler,
 * der vinder og taber sammen, som om de kom på række, og chancen for at bestå bliver for høj.
 * Puljens gennemsnit flyttes til alle signalers gennemsnit: en bedre edge i netop de valgte handler er ikke bevist.
 * Med flere pladser er puljen uændret (alle signaler), og tallet er fortsat for højt.
 */
export function mcPool(snap: Snapshot, a: Pick<AccountSettings, "lotUnits" | "maxOpen">, shift = 0) {
  const raw = snap.portfolio?.all?.tradesPerYear;
  const all = { samples: mcSamples(snap, a.lotUnits, shift), tradesPerYear: Number.isFinite(raw) ? raw : TPY_FALLBACK, oneSlot: false };
  // Ældre snapshots uden modelhandler falder tilbage til alle signaler
  if (a.maxOpen !== 1 || !snap.model?.trades?.length || snap.model.trades.length !== snap.mc.length) return all;
  const idx = oneSlotTrades(snap);
  if (idx.length < 20) return all;
  const mean = (l: { r: number }[]) => l.reduce((s, x) => s + x.r, 0) / l.length;
  const own = idx.map((i) => all.samples[i]);
  const d = mean(all.samples) - mean(own);
  const from = `${Number(snap.lastClosed.slice(0, 4)) - SLOT_RATE_YEARS}${snap.lastClosed.slice(4)}`;
  const recent = idx.filter((i) => snap.model.trades[i][3] >= from).length;
  return { samples: own.map((x) => ({ ...x, r: x.r + d })), tradesPerYear: recent / SLOT_RATE_YEARS || all.tradesPerYear, oneSlot: true };
}

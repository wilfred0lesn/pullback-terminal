// Bygger det færdigberegnede øjebliksbillede som terminalen viser.
// Ren funktion: dagsbars ind → signaler, niveauer, backtest og Monte Carlo-input ud.

import { DEFAULT_PARAMS, LIVE_SYMBOLS, realisticParams, type EngineParams } from "./config";
import type { DayBar } from "./data/aggregate";
import type { EcoData } from "./data/calendar";
import { nextBarTriggers, runEngine, type Bar, type EngineResult, type ExitReason, type Sig, type Trade } from "./quant/engine";
import { usdPerQuoteUnit } from "./quant/sizing";
import {
  correlationMatrix,
  currencyStrength,
  equityR,
  histogram,
  perf,
  pooledTrades,
  yearly,
  type HistBin,
  type PerfStats,
  type YearRow,
} from "./quant/stats";
import { addWeekdays, sessionClock } from "./time";

export const SNAPSHOT_VERSION = 7;
const CHART_BARS = 260;
const SPARK_BARS = 90;

export interface LiveBar {
  day: string;
  o: number;
  h: number;
  l: number;
  c: number;
  /** Åbningstid for seneste timebar (ms) */
  t: number;
  /** z hvis dagen lukkede på seneste kurs */
  z: number | null;
  /** Signal hvis dagen lukkede på seneste kurs */
  wouldSig: Sig;
  /** Modelpositionens stop er ramt i dag */
  stopHit: boolean;
}

export interface ChartData {
  d: string[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  m10: (number | null)[];
  m5: (number | null)[];
  reg: (number | null)[];
  z: (number | null)[];
  /** [bar-indeks, sig] for signaler i vinduet */
  mk: [number, number][];
}

export interface SymSnap {
  sym: string;
  base: string;
  quote: string;
  pip: number;
  digits: number;
  /** Seneste lukkede handelsdag for parret */
  day: string;
  close: number;
  chgPct: number;
  atr: number;
  sma10: number;
  sma5: number;
  z: number | null;
  /** Regime brugt på seneste lukkede bar */
  regime: number | null;
  /** Dagens score = regime for næste bar */
  score: number | null;
  sig: Sig;
  pos: number;
  stop: number | null;
  dist: number | null;
  signalDate: string | null;
  entryPx: number | null;
  barsIn: number;
  /** Sidste dag hvor tidsstoppet udløses ved close */
  timeStopDay: string | null;
  pendingExit: number;
  pendingReason: ExitReason | null;
  stoppedOut: boolean;
  longTrig: number | null;
  shortTrig: number | null;
  exitTrig: number | null;
  live: LiveBar | null;
  /** USD-værdi af én enhed quote-valuta */
  usdPerUnit: number;
  /** Stopafstand hvis et signal udløses ved næste close (stopAtr × ATR) */
  stopDistNext: number;
  bt: { n: number; winPct: number; expR: number; pf: number; sumR: number; avgBars: number };
  spark: number[];
  chart: ChartData;
  histFrom: string;
}

export interface EventRow {
  d: string;
  sym: string;
  type: "BUY" | "SELL" | "EXIT" | "STOP";
  px: number;
  r?: number;
  reason?: ExitReason;
}

/** Exit-årsager i den rækkefølge de kodes i `ModelTrade` */
export const REASONS: ExitReason[] = ["mean", "time", "stop"];

/**
 * Én modelhandel, kompakt: [par-indeks i `Snapshot.model.syms`, retning, signaldato, entrydato, exitdato,
 * entrykurs, exitkurs, R efter omkostninger, årsag-indeks i REASONS, dage i handlen]
 */
export type ModelTrade = [number, 1 | -1, string, string, string, number, number, number, number, number];

export interface Snapshot {
  v: number;
  asof: number;
  lastClosed: string;
  forming: string | null;
  nextCloseMs: number;
  marketOpen: boolean;
  /** Har alle par en endelig bar for lastClosed */
  dataFinal: boolean;
  /** Par der mangler endelig bar */
  stale: string[];
  source: string;
  params: EngineParams;
  syms: SymSnap[];
  portfolio: {
    all: PerfStats;
    pre2020: PerfStats;
    post2020: PerfStats;
    last12m: PerfStats;
    long: PerfStats;
    short: PerfStats;
    reasons: { reason: ExitReason; n: number; expR: number }[];
    yearly: YearRow[];
    eq: [string, number][];
    hist: HistBin[];
    hold: number[];
    from: string;
    to: string;
  };
  /** [R, symbol-indeks] kronologisk — input til Monte Carlo */
  mc: [number, number][];
  corr: { syms: string[]; m: number[][] };
  strength: { ccy: string; v: number }[];
  events: EventRow[];
  recent: { sym: string; side: number; entry: string; exit: string; r: number; reason: ExitReason; bars: number }[];
  /** Alle modellens handler, kronologisk efter exit (til BTST og sammenligning med journalen) */
  model: { syms: string[]; trades: ModelTrade[] };
  /** Økonomisk kalender for ugen (null hvis den aldrig er hentet) */
  eco: EcoData | null;
  credits: number | null;
}

const nn = (x: number, digits = 6): number | null => (Number.isFinite(x) ? Number(x.toFixed(digits)) : null);
const round = (x: number, digits: number) => Number(x.toFixed(digits));

function brief(s: PerfStats) {
  return { n: s.n, winPct: s.winPct, expR: s.expR, pf: s.pf, sumR: s.sumR, avgBars: s.avgBars };
}

export interface BuildInput {
  series: Record<string, Bar[]>;
  /** Dagen der dannes lige nu, pr. symbol (fra timebars) */
  forming: Record<string, DayBar | null>;
  nowMs: number;
  params?: EngineParams;
  source: string;
  credits?: number | null;
  /** Økonomisk kalender; hentes af refresh og bæres videre, når snapshot genopbygges */
  eco?: EcoData | null;
}

export function buildSnapshot(inp: BuildInput): Snapshot {
  const p = inp.params ?? DEFAULT_PARAMS;
  const clock = sessionClock(inp.nowMs);
  const results: EngineResult[] = [];
  const syms: SymSnap[] = [];
  const stale: string[] = [];

  // Seneste lukkede kurser til USD-omregning
  const px: Record<string, number> = {};
  for (const spec of LIVE_SYMBOLS) {
    const bars = inp.series[spec.sym];
    if (bars?.length) px[spec.sym] = bars[bars.length - 1].c;
  }

  for (const spec of LIVE_SYMBOLS) {
    const bars = inp.series[spec.sym] ?? [];
    if (bars.length < 5) {
      stale.push(spec.sym);
      continue;
    }
    // Realistiske omkostninger (pr. par, swap, stop-slippage) påvirker kun statistikken, ikke signalerne
    const res = runEngine(spec.sym, bars, spec.pip, realisticParams(p, spec.sym));
    results.push(res);
    const n = bars.length;
    const last = n - 1;
    const b = bars[last];
    if (b.d !== clock.lastClosed) stale.push(spec.sym);
    const trg = nextBarTriggers(bars, res, p);
    const st = res.state;

    // Live: kør motoren med den dannende bar som om den lukkede nu
    let live: LiveBar | null = null;
    const f = inp.forming[spec.sym];
    if (f && f.d > b.d) {
      const withLive = runEngine(spec.sym, [...bars, f], spec.pip, realisticParams(p, spec.sym));
      const li = withLive.n - 1;
      live = {
        day: f.d,
        o: f.o,
        h: f.h,
        l: f.l,
        c: f.c,
        t: f.lastT,
        z: nn(withLive.z[li], 3),
        wouldSig: withLive.state.sig,
        stopHit: st.pos !== 0 && (st.pos > 0 ? f.l <= st.stop : f.h >= st.stop),
      };
    }

    const from = Math.max(0, n - CHART_BARS);
    const chart: ChartData = { d: [], o: [], h: [], l: [], c: [], m10: [], m5: [], reg: [], z: [], mk: [] };
    for (let i = from; i < n; i++) {
      chart.d.push(bars[i].d);
      chart.o.push(bars[i].o);
      chart.h.push(bars[i].h);
      chart.l.push(bars[i].l);
      chart.c.push(bars[i].c);
      chart.m10.push(nn(res.mean[i], spec.digits));
      chart.m5.push(nn(res.exitMa[i], spec.digits));
      chart.reg.push(nn(res.regime[i], 3));
      chart.z.push(nn(res.z[i], 3));
      if (res.sig[i] !== 0) chart.mk.push([i - from, res.sig[i]]);
    }

    const counted = res.trades.filter((t) => t.counted);
    const inTrade = st.pos !== 0;
    // Tidsstop: exit-signal ved close på bar fill + maxBars
    let timeStopDay: string | null = null;
    if (inTrade) {
      const fillDay = st.fill <= last ? bars[st.fill].d : addWeekdays(b.d, st.fill - last);
      timeStopDay = addWeekdays(fillDay, p.maxBars);
    }

    syms.push({
      sym: spec.sym,
      base: spec.base,
      quote: spec.quote,
      pip: spec.pip,
      digits: spec.digits,
      day: b.d,
      close: b.c,
      chgPct: last > 0 ? round((b.c / bars[last - 1].c - 1) * 100, 3) : 0,
      atr: round(res.atr[last], spec.digits + 1),
      sma10: round(res.mean[last], spec.digits),
      sma5: round(res.exitMa[last], spec.digits),
      z: nn(res.z[last], 3),
      regime: nn(res.regime[last], 3),
      score: nn(res.score[last], 3),
      sig: st.sig,
      pos: st.pos,
      stop: inTrade ? round(st.stop, spec.digits) : null,
      dist: inTrade ? round(st.dist, spec.digits + 1) : null,
      signalDate: st.signalDate,
      entryPx: nn(st.entryPx, spec.digits),
      barsIn: st.barsIn,
      timeStopDay,
      pendingExit: st.pendingExit,
      pendingReason: st.pendingReason,
      stoppedOut: st.stoppedOut,
      longTrig: nn(trg.longTrig, spec.digits),
      shortTrig: nn(trg.shortTrig, spec.digits),
      exitTrig: nn(trg.exitTrig, spec.digits),
      live,
      usdPerUnit: usdPerQuoteUnit(spec.quote, px),
      stopDistNext: round(p.stopAtr * res.atr[last], spec.digits + 1),
      bt: brief(perf(counted)),
      spark: bars.slice(-SPARK_BARS).map((x) => x.c),
      chart,
      histFrom: bars[0].d,
    });
  }

  // ── Portefølje ───────────────────────────────────────────────────────────
  const all = pooledTrades(results);
  const lastDay = clock.lastClosed;
  const y1 = `${Number(lastDay.slice(0, 4)) - 1}${lastDay.slice(4)}`;
  const reasons: ExitReason[] = ["mean", "time", "stop"];
  const hold = new Array(p.maxBars + 2).fill(0) as number[];
  for (const t of all) hold[Math.min(hold.length - 1, t.bars)]++;
  const symIdx = new Map(LIVE_SYMBOLS.map((s, i) => [s.sym, i]));

  // ── Hændelseslog ─────────────────────────────────────────────────────────
  const events: EventRow[] = [];
  const pushTrade = (t: Trade) => {
    events.push({ d: t.signalDate, sym: t.sym, type: t.side > 0 ? "BUY" : "SELL", px: t.entryPx });
    events.push({
      d: t.exitDate,
      sym: t.sym,
      type: t.reason === "stop" ? "STOP" : "EXIT",
      px: t.exitPx,
      r: round(t.r, 3),
      reason: t.reason,
    });
  };
  for (const r of results) for (const t of r.trades.slice(-6)) pushTrade(t);
  for (const s of syms) {
    // Åbne modelpositioner har endnu ingen handel i listen
    if (s.pos !== 0 && s.signalDate) {
      events.push({ d: s.signalDate, sym: s.sym, type: s.pos > 0 ? "BUY" : "SELL", px: s.entryPx ?? s.close });
    }
  }
  events.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.sym < b.sym ? -1 : 1));

  const recentTrades = [...all].slice(-14).reverse();

  return {
    v: SNAPSHOT_VERSION,
    asof: inp.nowMs,
    lastClosed: clock.lastClosed,
    forming: clock.forming,
    nextCloseMs: clock.nextCloseMs,
    marketOpen: clock.open,
    dataFinal: stale.length === 0,
    stale,
    source: inp.source,
    params: p,
    syms,
    portfolio: {
      all: perf(all),
      pre2020: perf(all.filter((t) => t.exitDate < "2020-01-01")),
      post2020: perf(all.filter((t) => t.exitDate >= "2020-01-01")),
      last12m: perf(all.filter((t) => t.exitDate >= y1)),
      long: perf(all.filter((t) => t.side > 0)),
      short: perf(all.filter((t) => t.side < 0)),
      reasons: reasons.map((reason) => {
        const sub = all.filter((t) => t.reason === reason);
        return { reason, n: sub.length, expR: sub.length ? sub.reduce((s, t) => s + t.r, 0) / sub.length : NaN };
      }),
      yearly: yearly(all),
      eq: equityR(all),
      hist: histogram(
        all.map((t) => t.r),
        -1.5,
        1.5,
        30,
      ),
      hold,
      from: all[0]?.entryDate ?? "",
      to: all[all.length - 1]?.exitDate ?? "",
    },
    mc: all.map((t) => [round(t.r, 4), symIdx.get(t.sym) ?? 0] as [number, number]),
    corr: {
      syms: syms.map((s) => s.sym),
      m: syms.length > 1 ? correlationMatrix(inp.series, syms.map((s) => s.sym), 60) : [],
    },
    strength: currencyStrength(Object.fromEntries(syms.map((s) => [s.sym, s.score ?? NaN]))),
    events: events.slice(0, 40),
    recent: recentTrades.map((t) => ({
      sym: t.sym,
      side: t.side,
      entry: t.entryDate,
      exit: t.exitDate,
      r: round(t.r, 3),
      reason: t.reason,
      bars: t.bars,
    })),
    model: {
      syms: LIVE_SYMBOLS.map((s) => s.sym),
      trades: all.map((t) => {
        const dg = LIVE_SYMBOLS[symIdx.get(t.sym) ?? 0].digits;
        return [symIdx.get(t.sym) ?? 0, t.side, t.signalDate, t.entryDate, t.exitDate, round(t.entryPx, dg), round(t.exitPx, dg), round(t.r, 4), REASONS.indexOf(t.reason), t.bars];
      }),
    },
    eco: inp.eco ?? null,
    credits: inp.credits ?? null,
  };
}

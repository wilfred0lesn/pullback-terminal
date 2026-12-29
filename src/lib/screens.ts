// Beregninger bag funktionsskærmene (FXC, WCRS, HP, BTST, PORT, ECO) og CSV-eksport.
// Rene funktioner på snapshot + journal — ingen netværk, kan testes uden browser.

import { CURRENCIES, SYMBOL_MAP } from "./config";
import type { EcoEvent } from "./data/calendar";
import { REASONS, type Snapshot, type SymSnap } from "./snapshot";
import type { ExitReason } from "./quant/engine";
import type { TradeRow } from "./store";

// ── Perioder ───────────────────────────────────────────────────────────────
export type Period = "1D" | "1U" | "1M" | "3M" | "1Å";
export const PERIODS: { id: Period; bars: number; label: string }[] = [
  { id: "1D", bars: 1, label: "1 day" },
  { id: "1U", bars: 5, label: "1 week" },
  { id: "1M", bars: 21, label: "1 month" },
  { id: "3M", bars: 63, label: "3 months" },
  { id: "1Å", bars: 252, label: "1 year" },
];
export const barsOf = (p: Period) => PERIODS.find((x) => x.id === p)?.bars ?? 1;

// ── USD-værdi af hver valuta over tid ──────────────────────────────────────
/** Par der fastlægger hver valutas USD-værdi: [par, er USD basisvaluta] */
const USD_LEG: Record<string, [string, boolean]> = {
  EUR: ["EURUSD", false],
  GBP: ["GBPUSD", false],
  AUD: ["AUDUSD", false],
  NZD: ["NZDUSD", false],
  JPY: ["USDJPY", true],
  CAD: ["USDCAD", true],
  CHF: ["USDCHF", true],
};

export interface UsdSeries {
  /** Dato pr. punkt; sidste punkt er "nu", hvis der findes en dannende bar */
  dates: string[];
  hasLive: boolean;
  /** USD pr. 1 enhed af valutaen */
  v: Record<string, number[]>;
}

export function usdSeries(snap: Snapshot): UsdSeries {
  const by = new Map(snap.syms.map((s) => [s.sym, s]));
  const legs = Object.entries(USD_LEG).filter(([, [sym]]) => by.has(sym));
  // Fælles datoer: den længste række blandt USD-parrene bruges som tidsakse
  let dates: string[] = [];
  for (const [, [sym]] of legs) if (by.get(sym)!.chart.d.length > dates.length) dates = by.get(sym)!.chart.d;
  const hasLive = legs.some(([, [sym]]) => by.get(sym)!.live !== null);
  const v: Record<string, number[]> = { USD: new Array(dates.length + (hasLive ? 1 : 0)).fill(1) };
  for (const [ccy, [sym, usdBase]] of legs) {
    const s = by.get(sym)!;
    const close = new Map(s.chart.d.map((d, i) => [d, s.chart.c[i]]));
    const out: number[] = [];
    let last = s.chart.c[0];
    for (const d of dates) {
      last = close.get(d) ?? last; // manglende dag (helligdag) → seneste kendte kurs
      out.push(usdBase ? 1 / last : last);
    }
    if (hasLive) {
      const now = s.live?.c ?? s.close;
      out.push(usdBase ? 1 / now : now);
    }
    v[ccy] = out;
  }
  return { dates: hasLive ? [...dates, "nu"] : dates, hasLive, v };
}

/** Ændring i kursen base/quote over de seneste `bars` punkter (0,01 = 1 %). */
export function crossChange(u: UsdSeries, base: string, quote: string, bars: number): number {
  const a = u.v[base];
  const b = u.v[quote];
  if (!a || !b) return NaN;
  const n = a.length - 1;
  const k = n - bars;
  if (k < 0) return NaN;
  return a[n] / b[n] / (a[k] / b[k]) - 1;
}

export interface CrossCell {
  /** Kurs: hvor mange quote for 1 base */
  rate: number;
  chg: number;
  /** Handlet par i terminalen, hvis krydset findes (evt. omvendt noteret) */
  sym: string | null;
  inverted: boolean;
}

/** Krydskursmatrix (FXC): række = basisvaluta, kolonne = quote-valuta. */
export function crossMatrix(snap: Snapshot, bars: number): { ccys: string[]; cells: (CrossCell | null)[][] } {
  const u = usdSeries(snap);
  const by = new Map(snap.syms.map((s) => [s.sym, s]));
  const ccys = CURRENCIES.filter((c) => u.v[c]);
  const cells = ccys.map((base) =>
    ccys.map((quote): CrossCell | null => {
      if (base === quote) return null;
      const direct = by.get(base + quote);
      const inverse = by.get(quote + base);
      const n = u.v[base].length - 1;
      const derived = u.v[base][n] / u.v[quote][n];
      const rate = direct ? (direct.live?.c ?? direct.close) : inverse ? 1 / (inverse.live?.c ?? inverse.close) : derived;
      return { rate, chg: crossChange(u, base, quote, bars), sym: direct?.sym ?? inverse?.sym ?? null, inverted: !direct && !!inverse };
    }),
  );
  return { ccys: [...ccys], cells };
}

/** Kursformat til matricen: nok decimaler til at skelne, uanset størrelsesorden. */
export function rateText(x: number): string {
  if (!Number.isFinite(x)) return "–";
  return x >= 20 ? x.toFixed(2) : x >= 0.1 ? x.toFixed(4) : x.toFixed(5);
}

/** Valutaer rangeret efter afkast (WCRS). `base` er en valuta eller "KURV" = gennemsnit mod alle de andre. */
export function rankedReturns(snap: Snapshot, base: string, bars: number): { ccy: string; ret: number }[] {
  const u = usdSeries(snap);
  const ccys = CURRENCIES.filter((c) => u.v[c]);
  const out: { ccy: string; ret: number }[] = [];
  for (const c of ccys) {
    if (base === "KURV") {
      const others = ccys.filter((o) => o !== c).map((o) => crossChange(u, c, o, bars));
      out.push({ ccy: c, ret: others.reduce((a, b) => a + b, 0) / others.length });
    } else if (c !== base) {
      out.push({ ccy: c, ret: crossChange(u, c, base, bars) });
    }
  }
  return out.filter((x) => Number.isFinite(x.ret)).sort((a, b) => b.ret - a.ret);
}

// ── HP: kurshistorik for ét par ────────────────────────────────────────────
export interface HpRow {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
  chgPct: number | null;
  rangePips: number;
  z: number | null;
  reg: number | null;
  /** 1 køb, -1 sælg, 2/-2 exit, 0 intet */
  sig: number;
}

export function hpRows(s: SymSnap): HpRow[] {
  const ch = s.chart;
  const sig = new Map(ch.mk);
  return ch.d.map((d, i) => ({
    d,
    o: ch.o[i],
    h: ch.h[i],
    l: ch.l[i],
    c: ch.c[i],
    chgPct: i > 0 ? (100 * (ch.c[i] - ch.c[i - 1])) / ch.c[i - 1] : null,
    rangePips: (ch.h[i] - ch.l[i]) / s.pip,
    z: ch.z[i],
    reg: ch.reg[i],
    sig: sig.get(i) ?? 0,
  }));
}

// ── BTST: modellens handler ────────────────────────────────────────────────
export interface ModelRow {
  sym: string;
  side: 1 | -1;
  signal: string;
  entry: string;
  exit: string;
  entryPx: number;
  exitPx: number;
  r: number;
  reason: ExitReason;
  bars: number;
}

export function modelRows(snap: Snapshot): ModelRow[] {
  const { syms, trades } = snap.model ?? { syms: [], trades: [] };
  return trades.map((t) => ({
    sym: syms[t[0]],
    side: t[1],
    signal: t[2],
    entry: t[3],
    exit: t[4],
    entryPx: t[5],
    exitPx: t[6],
    r: t[7],
    reason: REASONS[t[8]] ?? "mean",
    bars: t[9],
  }));
}

export interface RStats {
  n: number;
  winPct: number;
  expR: number;
  pf: number;
  sumR: number;
  best: number;
  worst: number;
  /** Største fald fra top i kumulativ R */
  maxDdR: number;
}

export function rStats(rs: number[]): RStats {
  const n = rs.length;
  if (!n) return { n: 0, winPct: NaN, expR: NaN, pf: NaN, sumR: 0, best: NaN, worst: NaN, maxDdR: 0 };
  let w = 0;
  let gw = 0;
  let gl = 0;
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const r of rs) {
    if (r > 0) {
      w++;
      gw += r;
    } else gl -= r;
    cum += r;
    if (cum > peak) peak = cum;
    if (peak - cum > dd) dd = peak - cum;
  }
  return { n, winPct: (100 * w) / n, expR: cum / n, pf: gl > 0 ? gw / gl : NaN, sumR: cum, best: Math.max(...rs), worst: Math.min(...rs), maxDdR: dd };
}

// ── PORT: journalen mod modellen ───────────────────────────────────────────
export interface PortRow {
  t: TradeRow;
  /** Modellens handel for samme par, retning og signaldato (null = egen/manuel handel) */
  model: ModelRow | null;
  /** Din R minus modellens R */
  diffR: number | null;
  /** Entry dårligere end modellens åbningskurs, i pips (positiv = dårligere) */
  entrySlipPips: number | null;
  /** Exit dårligere end modellens, i pips (positiv = dårligere) */
  exitSlipPips: number | null;
}

export interface PortReport {
  rows: PortRow[];
  n: number;
  pnl: number;
  winPct: number;
  avgR: number;
  /** Profit factor i dollar */
  pf: number;
  best: number;
  worst: number;
  bySym: { sym: string; n: number; pnl: number; avgR: number }[];
  byMonth: { m: string; n: number; pnl: number }[];
  vsModel: { n: number; yourR: number; modelR: number; avgDiffR: number; avgEntrySlip: number; avgExitSlip: number };
}

export function portReport(closed: TradeRow[], snap: Snapshot): PortReport {
  const model = modelRows(snap);
  const key = (sym: string, side: number, signal: string) => `${sym}|${side}|${signal}`;
  const byKey = new Map(model.map((m) => [key(m.sym, m.side, m.signal), m]));
  const sorted = [...closed].sort((a, b) => ((a.closed_at ?? "") < (b.closed_at ?? "") ? -1 : 1));
  const rows: PortRow[] = sorted.map((t) => {
    const m = t.signal_date ? (byKey.get(key(t.symbol, t.side, t.signal_date.slice(0, 10))) ?? null) : null;
    const pip = SYMBOL_MAP[t.symbol]?.pip ?? 0.0001;
    const hasR = typeof t.r_mult === "number" && Number.isFinite(t.r_mult);
    return {
      t,
      model: m,
      diffR: m && hasR ? (t.r_mult as number) - m.r : null,
      entrySlipPips: m ? ((t.entry_px - m.entryPx) * t.side) / pip : null,
      exitSlipPips: m && t.exit_px !== null ? ((m.exitPx - t.exit_px) * t.side) / pip : null,
    };
  });
  const pnls = sorted.map((t) => t.pnl_usd ?? 0);
  const rs = sorted.map((t) => t.r_mult).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const gw = pnls.filter((x) => x > 0).reduce((a, b) => a + b, 0);
  const gl = -pnls.filter((x) => x <= 0).reduce((a, b) => a + b, 0);
  const group = <K extends string>(keyOf: (t: TradeRow) => K) => {
    const m = new Map<K, { n: number; pnl: number; r: number; rn: number }>();
    for (const t of sorted) {
      const e = m.get(keyOf(t)) ?? { n: 0, pnl: 0, r: 0, rn: 0 };
      e.n++;
      e.pnl += t.pnl_usd ?? 0;
      if (typeof t.r_mult === "number" && Number.isFinite(t.r_mult)) {
        e.r += t.r_mult;
        e.rn++;
      }
      m.set(keyOf(t), e);
    }
    return m;
  };
  const matched = rows.filter((r) => r.model && r.diffR !== null);
  const avg = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
  return {
    rows,
    n: sorted.length,
    pnl: pnls.reduce((a, b) => a + b, 0),
    winPct: sorted.length ? (100 * pnls.filter((x) => x > 0).length) / sorted.length : NaN,
    avgR: avg(rs),
    pf: gl > 0 ? gw / gl : NaN,
    best: pnls.length ? Math.max(...pnls) : NaN,
    worst: pnls.length ? Math.min(...pnls) : NaN,
    bySym: [...group((t) => t.symbol)].map(([sym, e]) => ({ sym, n: e.n, pnl: e.pnl, avgR: e.rn ? e.r / e.rn : NaN })).sort((a, b) => b.pnl - a.pnl),
    byMonth: [...group((t) => (t.closed_at ?? "").slice(0, 7))].map(([m, e]) => ({ m, n: e.n, pnl: e.pnl })).sort((a, b) => (a.m < b.m ? -1 : 1)),
    vsModel: {
      n: matched.length,
      yourR: matched.reduce((s, r) => s + (r.t.r_mult as number), 0),
      modelR: matched.reduce((s, r) => s + r.model!.r, 0),
      avgDiffR: avg(matched.map((r) => r.diffR as number)),
      avgEntrySlip: avg(matched.map((r) => r.entrySlipPips as number)),
      avgExitSlip: avg(matched.filter((r) => r.exitSlipPips !== null).map((r) => r.exitSlipPips as number)),
    },
  };
}

// ── ECO: kalender grupperet pr. dag i dansk tid ────────────────────────────
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Copenhagen", hour: "2-digit", minute: "2-digit", hour12: false });

/** Dansk dato (YYYY-MM-DD) og klokkeslæt (HH:MM) for et tidspunkt. */
export function dkDay(ms: number): string {
  return dayFmt.format(ms);
}
export function dkTime(ms: number): string {
  return timeFmt.format(ms);
}

export function groupByDay(events: EcoEvent[]): { d: string; events: EcoEvent[] }[] {
  const out: { d: string; events: EcoEvent[] }[] = [];
  for (const e of events) {
    const d = dkDay(e.t);
    const last = out[out.length - 1];
    if (last && last.d === d) last.events.push(e);
    else out.push({ d, events: [e] });
  }
  return out;
}

// ── CSV (til Excel på dansk: semikolon mellem felter, komma som decimaltegn) ─
export type CsvCell = string | number | null | undefined;

function csvCell(v: CsvCell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
  // Tekst der ligner en formel uskadeliggøres, så et regneark ikke udfører den
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: CsvCell[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

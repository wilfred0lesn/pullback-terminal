// Byg aktie-snapshot ud fra dagsbars. Ren funktion (ingen I/O), så den kan enhedstestes.
import { EQ_SECTORS, type EqBar, type EqChg, type EqRow, type EqSectorAgg, type EqSnapshot } from "./types";
import type { EqUniverseEntry } from "./universe";

/** Handelsdage tilbage for hver periode (ytd regnes fra sidste lukkekurs året før) */
const OFFSETS = { d1: 1, w1: 5, m1: 21, m3: 63, y1: 252 } as const;
const MIN_BARS = 30;
/** En aktie hvis seneste bar er mere end så mange kalenderdage bag lastClosed, regnes for forældet */
const STALE_DAYS = 7;
const SPARK = 30;
const PERIODS: (keyof EqChg)[] = ["d1", "w1", "m1", "m3", "ytd", "y1"];

export interface EqMeta {
  exchange?: string;
  ccy?: string;
}

export interface BuildEqInput {
  universe: readonly EqUniverseEntry[];
  /** Dagsbars pr. symbol (rækkefølge er ligegyldig) */
  series: Record<string, EqBar[] | undefined>;
  nowMs: number;
  source: string;
  /** Børs/valuta som kilden har oplyst (vinder over universets bud) */
  meta?: Record<string, EqMeta | undefined>;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const pct = (now: number, then: number | undefined) => (then && then > 0 ? r2((now / then - 1) * 100) : null);

function daysBetween(a: string, b: string): number {
  return (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000;
}

function sma(c: number[], n: number): number | null {
  if (c.length < n) return null;
  let s = 0;
  for (let i = c.length - n; i < c.length; i++) s += c[i];
  return r4(s / n);
}

/** RSI(14) med Wilders udglatning over hele den tilgængelige serie */
export function rsiWilder(c: number[], n = 14): number | null {
  if (c.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let ag = gain / n;
  let al = loss / n;
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    ag = (ag * (n - 1) + (d > 0 ? d : 0)) / n;
    al = (al * (n - 1) + (d < 0 ? -d : 0)) / n;
  }
  if (al === 0) return ag === 0 ? 50 : 100;
  return r2(100 - 100 / (1 + ag / al));
}

/** Gyldige bars: kendt datoformat, endelige positive priser, sorteret ældste først, ingen dubletter */
export function cleanBars(bars: EqBar[] | undefined): EqBar[] {
  if (!bars?.length) return [];
  const byDay = new Map<string, EqBar>();
  for (const b of bars) {
    if (!b || typeof b.d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.d)) continue;
    const ok = [b.o, b.h, b.l, b.c].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0);
    if (!ok) continue;
    const v = typeof b.v === "number" && Number.isFinite(b.v) && b.v >= 0 ? b.v : null;
    byDay.set(b.d, { d: b.d, o: b.o, h: b.h, l: b.l, c: b.c, v });
  }
  return [...byDay.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}

/** Seneste dag som mindst halvdelen af aktierne med data har en bar for */
export function pickLastClosed(lastDates: string[]): string {
  if (!lastDates.length) return "";
  const sorted = [...lastDates].sort();
  // Medianen af sidste-datoer: den seneste dag hvor mindst halvdelen er nået frem
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function changes(bars: EqBar[]): EqChg {
  const c = bars.map((b) => b.c);
  const n = c.length;
  const last = c[n - 1];
  const out: EqChg = { d1: null, w1: null, m1: null, m3: null, ytd: null, y1: null };
  for (const [k, off] of Object.entries(OFFSETS) as [keyof typeof OFFSETS, number][]) {
    out[k] = n > off ? pct(last, c[n - 1 - off]) : null;
  }
  // YTD: mod sidste lukkekurs i året før seneste bar
  const year = bars[n - 1].d.slice(0, 4);
  for (let i = n - 1; i >= 0; i--) {
    if (bars[i].d.slice(0, 4) < year) {
      out.ytd = pct(last, c[i]);
      break;
    }
  }
  return out;
}

function buildRow(u: EqUniverseEntry, bars: EqBar[], meta: EqMeta | undefined): EqRow {
  const n = bars.length;
  const c = bars.map((b) => b.c);
  const last = bars[n - 1];
  const yr = bars.slice(-252);
  const vols = bars.slice(-20).map((b) => b.v).filter((v): v is number => v !== null);
  return {
    sym: u.sym,
    name: u.name,
    sector: u.sector,
    industry: u.industry,
    exchange: meta?.exchange || u.exchange,
    ccy: meta?.ccy || u.ccy,
    px: last.c,
    prevClose: n > 1 ? c[n - 2] : last.c,
    chg: changes(bars),
    // Kun et skøn (antal aktier × kurs); kun meningsfuldt i USD
    mcapUsd: u.sharesOut > 0 && (meta?.ccy || u.ccy) === "USD" ? Math.round(u.sharesOut * last.c) : null,
    pe: null,
    divYieldPct: null,
    vol: last.v,
    avgVol20: vols.length === 20 ? Math.round(vols.reduce((a, b) => a + b, 0) / 20) : null,
    hi52: Math.max(...yr.map((b) => b.h)),
    lo52: Math.min(...yr.map((b) => b.l)),
    rsi14: rsiWilder(c.slice(-300)),
    sma50: sma(c, 50),
    sma200: sma(c, 200),
    spark: c.slice(-SPARK),
  };
}

function aggregate(rows: EqRow[]): EqSectorAgg[] {
  const out: EqSectorAgg[] = [];
  for (const sector of EQ_SECTORS) {
    const rs = rows.filter((r) => r.sector === sector);
    if (!rs.length) continue;
    const anyCap = rs.some((r) => r.mcapUsd !== null && r.mcapUsd > 0);
    const w = (r: EqRow) => (anyCap ? (r.mcapUsd ?? 0) : 1);
    const chg: EqChg = { d1: null, w1: null, m1: null, m3: null, ytd: null, y1: null };
    for (const p of PERIODS) {
      let sw = 0;
      let s = 0;
      for (const r of rs) {
        const x = r.chg[p];
        if (x === null) continue;
        sw += w(r);
        s += w(r) * x;
      }
      chg[p] = sw > 0 ? r2(s / sw) : null;
    }
    out.push({ sector, n: rs.length, mcapUsd: rs.reduce((a, r) => a + (r.mcapUsd ?? 0), 0), chg });
  }
  return out;
}

export function buildEquitySnapshot(input: BuildEqInput): EqSnapshot {
  const clean = new Map<string, EqBar[]>();
  for (const u of input.universe) clean.set(u.sym, cleanBars(input.series[u.sym]));

  const lastDates = [...clean.values()].filter((b) => b.length >= MIN_BARS).map((b) => b[b.length - 1].d);
  const lastClosed = pickLastClosed(lastDates);

  const rows: EqRow[] = [];
  const missing: string[] = [];
  for (const u of input.universe) {
    const bars = clean.get(u.sym) ?? [];
    const stale = bars.length > 0 && lastClosed !== "" && daysBetween(bars[bars.length - 1].d, lastClosed) > STALE_DAYS;
    if (bars.length < MIN_BARS || stale) {
      missing.push(u.sym);
      continue;
    }
    rows.push(buildRow(u, bars, input.meta?.[u.sym]));
  }

  return {
    v: 1,
    asof: input.nowMs,
    lastClosed,
    source: input.source,
    rows,
    sectors: aggregate(rows),
    missing,
  };
}

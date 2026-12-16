// Round 4 · TD 1day bars: cleaning rules R1–R6 from research/protocol-round4.json.
// Pure functions (no I/O). Applied mechanically and identically to in-sample and hold-out.

export interface DBar {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
}
export type Panel = Record<string, DBar[]>;

export const CCYS = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"] as const;
export type Ccy = (typeof CCYS)[number];

export const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10);

/** R1: h := max(h, o, c), l := min(l, o, c). */
export function fixOhlc(bars: DBar[]): { bars: DBar[]; n: number } {
  let n = 0;
  const out = bars.map((b) => {
    const h = Math.max(b.h, b.o, b.c);
    const l = Math.min(b.l, b.o, b.c);
    if (h !== b.h || l !== b.l) n++;
    return { ...b, h, l };
  });
  return { bars: out, n };
}

/**
 * R2c (primary, head-master's rule): per pair and CALENDAR YEAR, if median|c − o| < 10 % of median(h − l), every bar of
 * that year gets c := open of the next bar (UTC-midnight bar); a bar without a following open is dropped.
 * For normal bars c ≈ next open, so a flagged partial year is nearly a no-op on its normal bars.
 */
export function repairDefectYearly(bars: DBar[]): { bars: DBar[]; repaired: number; years: string[] } {
  const byYear = new Map<string, DBar[]>();
  for (const b of bars) {
    const y = b.d.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(b);
  }
  const med = (v: number[]) => {
    const s = [...v].sort((p, q) => p - q);
    return s.length ? s[s.length >> 1] : NaN;
  };
  const years = [...byYear.entries()]
    .filter(([, arr]) => arr.length >= 20 && med(arr.map((b) => Math.abs(b.c - b.o))) < 0.1 * med(arr.map((b) => b.h - b.l)))
    .map(([y]) => y);
  const flagged = new Set(years);
  const out: DBar[] = [];
  let repaired = 0;
  for (let i = 0; i < bars.length; i++) {
    if (!flagged.has(bars[i].d.slice(0, 4))) {
      out.push(bars[i]);
      continue;
    }
    if (i + 1 >= bars.length) continue;
    out.push({ ...bars[i], c: bars[i + 1].o });
    repaired++;
  }
  return { bars: out, repaired, years };
}

/** Merge `a` (earlier) into `b` (later): open from a, extremes, close from b. */
const mergeInto = (a: DBar, b: DBar): DBar => ({ d: b.d, o: a.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: b.c });
/** Merge `b` (later) into `a` (earlier): open from a, extremes, close from b, date of a. */
const mergeBack = (a: DBar, b: DBar): DBar => ({ d: a.d, o: a.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: b.c });

/**
 * R2 (weekend fold). Mode is fixed in the protocol after backend's verification:
 * "satToFriSunToMon": Saturday folded back into the preceding Friday (same window as a weekday: the Friday tail),
 * Sunday folded forward into the following Monday. "allToNext": every weekend bar folded into the next weekday.
 * A weekend bar without a target weekday within 3 days is dropped.
 */
export type WeekendMode = "satToFriSunToMon" | "allToNext";
export function foldWeekends(bars: DBar[], mode: WeekendMode): { bars: DBar[]; folded: number; dropped: number } {
  const out: DBar[] = [];
  let folded = 0;
  let dropped = 0;
  let carry: DBar | null = null; // pending bar(s) to fold forward
  for (const b of bars) {
    const w = weekday(b.d);
    const isWeekend = w === 0 || w === 6;
    if (isWeekend) {
      const back = mode === "satToFriSunToMon" && w === 6;
      if (back) {
        const prev = out[out.length - 1];
        if (prev && weekday(prev.d) === 5 && Date.parse(b.d) - Date.parse(prev.d) === 86400000) {
          out[out.length - 1] = mergeBack(prev, b);
          folded++;
        } else dropped++;
        continue;
      }
      carry = carry ? mergeBack(carry, b) : b;
      continue;
    }
    if (carry) {
      if (Date.parse(b.d) - Date.parse(carry.d) <= 3 * 86400000) {
        out.push(mergeInto(carry, b));
        folded++;
      } else {
        dropped++;
        out.push(b);
      }
      carry = null;
      continue;
    }
    out.push(b);
  }
  if (carry) dropped++;
  return { bars: out, folded, dropped };
}

/** R3: bars dated 1 Jan or 25 Dec are folded into the following weekday bar (within 3 days), otherwise dropped. */
export function foldHolidays(bars: DBar[]): { bars: DBar[]; folded: number; dropped: number } {
  const out: DBar[] = [];
  let folded = 0;
  let dropped = 0;
  let carry: DBar | null = null;
  for (const b of bars) {
    const md = b.d.slice(5);
    if (md === "01-01" || md === "12-25") {
      carry = carry ? mergeBack(carry, b) : b;
      continue;
    }
    if (carry) {
      if (Date.parse(b.d) - Date.parse(carry.d) <= 3 * 86400000) {
        out.push(mergeInto(carry, b));
        folded++;
      } else {
        dropped++;
        out.push(b);
      }
      carry = null;
      continue;
    }
    out.push(b);
  }
  if (carry) dropped++;
  return { bars: out, folded, dropped };
}

/** Price of currency A in units of B on date d using the panel's closes (direct or inverse pair). */
function crossClose(idx: Record<string, Map<string, DBar>>, A: string, B: string, d: string, k: "c" | "o" = "c"): number {
  const p = idx[A + B]?.get(d);
  if (p) return p[k];
  const q = idx[B + A]?.get(d);
  if (q) return 1 / q[k];
  return NaN;
}

/** Median |ln(close / implied)| over the pair's available triangles on date d, plus the median implied close. */
export function triangleResidual(idx: Record<string, Map<string, DBar>>, sym: string, d: string): { resid: number; implied: number; n: number } {
  const X = sym.slice(0, 3);
  const Y = sym.slice(3);
  const own = idx[sym]?.get(d);
  if (!own) return { resid: NaN, implied: NaN, n: 0 };
  const imps: number[] = [];
  for (const Z of CCYS) {
    if (Z === X || Z === Y) continue;
    const v = crossClose(idx, X, Z, d) * crossClose(idx, Z, Y, d);
    if (Number.isFinite(v) && v > 0) imps.push(v);
  }
  if (!imps.length) return { resid: NaN, implied: NaN, n: 0 };
  const res = imps.map((v) => Math.abs(Math.log(own.c / v))).sort((a, b) => a - b);
  const sortedImp = [...imps].sort((a, b) => a - b);
  const mid = (a: number[]) => (a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
  return { resid: mid(res), implied: mid(sortedImp), n: imps.length };
}

const median = (a: number[]) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Simple ATR20: mean true range over the 20 bars BEFORE index i (NaN if fewer). */
export function atrPrev(bars: DBar[], i: number, len = 20): number {
  if (i < len + 1) return NaN;
  let s = 0;
  for (let k = i - len; k < i; k++) {
    const b = bars[k];
    const pc = bars[k - 1].c;
    s += Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
  }
  return s / len;
}

/** R4: bad closes (spike-and-revert AND adaptive triangle residual). Mutates a copy; returns the number replaced per pair. */
export function fixBadCloses(panel: Panel): { panel: Panel; counts: Record<string, number> } {
  const syms = Object.keys(panel);
  const idx = Object.fromEntries(syms.map((s) => [s, new Map(panel[s].map((b) => [b.d, b]))]));
  const counts: Record<string, number> = Object.fromEntries(syms.map((s) => [s, 0]));
  const fixes: { sym: string; i: number; c: number }[] = [];
  for (const sym of syms) {
    const b = panel[sym];
    const r = b.map((x, i) => (i ? Math.log(x.c / b[i - 1].c) : NaN));
    const resid = b.map((x) => triangleResidual(idx, sym, x.d));
    for (let i = 61; i < b.length - 1; i++) {
      const sig = 1.4826 * median(r.slice(i - 60, i).map(Math.abs));
      if (!(sig > 0)) continue;
      const r0 = r[i];
      const r1 = r[i + 1];
      const spike = Math.abs(r0) > 5 * sig && Math.abs(r1) > 5 * sig && Math.sign(r0) !== Math.sign(r1) && Math.abs(r0 + r1) < 0.3 * Math.abs(r0);
      if (!spike) continue;
      const own = resid[i];
      const base = median(resid.slice(i - 60, i).map((x) => x.resid).filter(Number.isFinite));
      const thr = Math.max(0.005, 5 * (Number.isFinite(base) ? base : 0));
      if (!(own.resid > thr)) continue;
      const repl = own.n >= 3 ? own.implied : Math.sqrt(b[i - 1].c * b[i + 1].c);
      fixes.push({ sym, i, c: repl });
    }
  }
  const out: Panel = Object.fromEntries(syms.map((s) => [s, panel[s].map((x) => ({ ...x }))]));
  for (const f of fixes) {
    const arr = out[f.sym];
    const bad = arr[f.i].c;
    arr[f.i].c = f.c;
    arr[f.i].h = Math.max(arr[f.i].h, f.c);
    arr[f.i].l = Math.min(arr[f.i].l, f.c);
    // Next open usually equals the previous close: move it if it sat closer to the bad close
    const nx = arr[f.i + 1];
    if (nx && Math.abs(Math.log(nx.o / bad)) < Math.abs(Math.log(nx.o / f.c))) {
      nx.o = f.c;
      nx.h = Math.max(nx.h, nx.o);
      nx.l = Math.min(nx.l, nx.o);
    }
    counts[f.sym]++;
  }
  return { panel: out, counts };
}

/** R5: clip unconfirmed extreme ranges (> 8 × ATR20 without a related pair > 3 × ATR20 on d−1..d+1). */
export function clipExtremes(panel: Panel): { panel: Panel; counts: Record<string, number> } {
  const syms = Object.keys(panel);
  const ratio: Record<string, Map<string, number>> = {};
  for (const s of syms) {
    const b = panel[s];
    const m = new Map<string, number>();
    for (let i = 0; i < b.length; i++) {
      const a = atrPrev(b, i);
      if (Number.isFinite(a) && a > 0) m.set(b[i].d, (b[i].h - b[i].l) / a);
    }
    ratio[s] = m;
  }
  const related = (s: string) => syms.filter((o) => o !== s && (o.includes(s.slice(0, 3)) || o.includes(s.slice(3))));
  const counts: Record<string, number> = Object.fromEntries(syms.map((s) => [s, 0]));
  const out: Panel = {};
  for (const s of syms) {
    const b = panel[s];
    const rel = related(s);
    out[s] = b.map((x, i) => {
      const rr = ratio[s].get(x.d);
      if (!(rr !== undefined && rr > 8)) return { ...x };
      const days = [addDays(x.d, -1), x.d, addDays(x.d, 1)];
      // also accept the neighbouring trading days (weekends between)
      if (i > 0) days.push(b[i - 1].d);
      if (i + 1 < b.length) days.push(b[i + 1].d);
      const confirmed = rel.some((o) => days.some((d) => (ratio[o].get(d) ?? 0) > 3));
      if (confirmed) return { ...x };
      const a = atrPrev(b, i);
      counts[s]++;
      return { ...x, h: Math.min(x.h, Math.max(x.o, x.c) + a), l: Math.max(x.l, Math.min(x.o, x.c) - a) };
    });
  }
  return { panel: out, counts };
}

/** Count weekday gaps longer than 3 weekdays (R6 reporting). */
export function longGaps(bars: DBar[]): number {
  let n = 0;
  for (let i = 1; i < bars.length; i++) {
    let wd = 0;
    for (let d = addDays(bars[i - 1].d, 1); d < bars[i].d; d = addDays(d, 1)) if (![0, 6].includes(weekday(d))) wd++;
    if (wd > 3) n++;
  }
  return n;
}

export interface TdCounts {
  defectYears: string[];
  defectRepaired: number;
  ohlc: number;
  weekendFolded: number;
  weekendDropped: number;
  holidayFolded: number;
  holidayDropped: number;
}

/** TD 1day structure rules (both halves): R2c defect (per year) → R1 → R2d weekend fold → R3 holiday fold. */
export function cleanTd(raw: Panel): { panel: Panel; counts: Record<string, TdCounts> } {
  const panel: Panel = {};
  const counts: Record<string, TdCounts> = {};
  for (const [s, bars] of Object.entries(raw)) {
    const sorted = [...bars].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).map((b) => ({ d: b.d, o: b.o, h: b.h, l: b.l, c: b.c }));
    const r2c = repairDefectYearly(sorted);
    const r1 = fixOhlc(r2c.bars);
    const r2d = foldWeekends(r1.bars, "satToFriSunToMon");
    const r3 = foldHolidays(r2d.bars);
    panel[s] = r3.bars;
    counts[s] = { defectYears: r2c.years, defectRepaired: r2c.repaired, ohlc: r1.n, weekendFolded: r2d.folded, weekendDropped: r2d.dropped, holidayFolded: r3.folded, holidayDropped: r3.dropped };
  }
  return { panel, counts };
}

/**
 * In-sample source splice (R2a/b): TD (cleaned) before `cut`, NY-17 bars from `cut`; pairs in `nyFrom` use NY bars from
 * that date. Junction check: |ln(close_NY / close_TD)| on the last date where both exist before/at the cut.
 */
export function splice(td: Panel, ny: Panel, cut = "2020-01-30", nyFrom: Record<string, string> = { EURUSD: "2012-11-16", GBPUSD: "2012-11-16" }): { panel: Panel; junction: Record<string, { date: string; absLogDiff: number }> } {
  const panel: Panel = {};
  const junction: Record<string, { date: string; absLogDiff: number }> = {};
  for (const s of Object.keys(td)) {
    const from = nyFrom[s] ?? cut;
    const nyb = (ny[s] ?? []).map((b) => ({ d: b.d, o: b.o, h: b.h, l: b.l, c: b.c }));
    const nyStart = nyb.find((b) => b.d >= from)?.d ?? "9999-12-31";
    panel[s] = [...td[s].filter((b) => b.d < nyStart), ...nyb.filter((b) => b.d >= nyStart)];
    const tdMap = new Map(td[s].map((b) => [b.d, b.c]));
    const both = nyb.filter((b) => b.d <= nyStart && tdMap.has(b.d)).at(-1) ?? nyb.filter((b) => tdMap.has(b.d))[0];
    junction[s] = both ? { date: both.d, absLogDiff: Math.abs(Math.log(both.c / tdMap.get(both.d)!)) } : { date: "", absLogDiff: NaN };
  }
  return { panel, junction };
}

export interface FinalCounts {
  ohlc: number;
  badClose: number;
  extremeClipped: number;
  gapsOver3: number;
}

/** Whole-series rules (R1 again, R4, R5, R6 reporting) on a (spliced or hold-out) panel. */
export function finalize(panel: Panel): { panel: Panel; counts: Record<string, FinalCounts> } {
  const r1: Panel = {};
  const counts: Record<string, FinalCounts> = {};
  for (const [s, b] of Object.entries(panel)) {
    const x = fixOhlc(b);
    r1[s] = x.bars;
    counts[s] = { ohlc: x.n, badClose: 0, extremeClipped: 0, gapsOver3: 0 };
  }
  const r4 = fixBadCloses(r1);
  const r5 = clipExtremes(r4.panel);
  for (const s of Object.keys(r5.panel)) {
    counts[s].badClose = r4.counts[s];
    counts[s].extremeClipped = r5.counts[s];
    counts[s].gapsOver3 = longGaps(r5.panel[s]);
  }
  return { panel: r5.panel, counts };
}

/** Per-pair daily triangle residual series (median across triangles) for dates in [from, to]. */
export function residualSeries(panel: Panel, sym: string, from = "0000", to = "9999"): number[] {
  const idx = Object.fromEntries(Object.keys(panel).map((s) => [s, new Map(panel[s].map((b) => [b.d, b]))]));
  return panel[sym].filter((b) => b.d >= from && b.d <= to).map((b) => triangleResidual(idx, sym, b.d).resid).filter(Number.isFinite);
}

/**
 * Data-quality stop (R2h): a hold-out pair is excluded if its triangle residual exceeds max(50 bp, 3 × L_p) on more than
 * 20 % of its days, where L_p = median residual of the pair in the in-sample TD part (2012-01-02 → 2020-01-29) after the rules.
 */
export function dataQualityStop(holdout: Panel, levels: Record<string, number>): Record<string, { share: number; threshold: number; excluded: boolean }> {
  const out: Record<string, { share: number; threshold: number; excluded: boolean }> = {};
  for (const s of Object.keys(holdout)) {
    const thr = Math.max(0.005, 3 * (levels[s] ?? 0));
    const r = residualSeries(holdout, s);
    const share = r.length ? r.filter((x) => x > thr).length / r.length : 0;
    out[s] = { share, threshold: thr, excluded: share > 0.2 };
  }
  return out;
}

/** Common calendar: weekdays where at least half of the pairs available on that day (within their first..last) have a bar. */
export function commonCalendar(panel: Panel): string[] {
  const syms = Object.keys(panel);
  const span = Object.fromEntries(syms.map((s) => [s, [panel[s][0]?.d ?? "9999", panel[s].at(-1)?.d ?? "0000"]]));
  const count = new Map<string, number>();
  for (const s of syms) for (const b of panel[s]) count.set(b.d, (count.get(b.d) ?? 0) + 1);
  return [...count.keys()]
    .filter((d) => ![0, 6].includes(weekday(d)))
    .filter((d) => {
      const avail = syms.filter((s) => span[s][0] <= d && d <= span[s][1]).length;
      return (count.get(d) ?? 0) >= Math.max(1, avail / 2);
    })
    .sort();
}

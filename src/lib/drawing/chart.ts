// Hvor alt står i kurstegningen: vinduet i dage, prisen som højde og dagene som bredde.
import { clamp, scale, type Scale } from "./scale";

export interface Ohlc {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** Vinduerne, en handel prøver, og dem man selv kan vælge med + og − */
export const AUTO_DAYS = [60, 40, 25] as const;
export const DAYS = [25, 40, 60, 90, 130] as const;
/** Fra indgang til stop skal fylde mindst så meget af højden */
export const MIN_SHARE = 1 / 6;
/** Luft over og under, som andel af udslaget */
const TOP = 0.07;
const BOTTOM = 0.12;

/** Laveste og højeste pris i de sidste n dage, med handlens linjer og luft til kanterne */
export function priceRange(bars: Ohlc[], n: number, levels: (number | null | undefined)[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of bars.slice(-n)) {
    lo = Math.min(lo, b.l);
    hi = Math.max(hi, b.h);
  }
  for (const v of levels)
    if (v != null && Number.isFinite(v)) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  if (!Number.isFinite(lo)) return [0, 1];
  const span = hi - lo || Math.abs(hi) * 0.01 || 1;
  return [lo - span * BOTTOM, hi + span * TOP];
}

/** Det længste vindue, hvor handlen stadig er stor nok at se. Uden en handel er det længste vindue rigtigt. */
export function chooseDays(bars: Ohlc[], entry: number | null, stop: number | null, others: (number | null | undefined)[] = [], sizes: readonly number[] = AUTO_DAYS, share = MIN_SHARE): number {
  if (entry == null || stop == null) return sizes[0];
  for (const n of sizes) {
    const [lo, hi] = priceRange(bars, n, [entry, stop, ...others]);
    if (Math.abs(entry - stop) / (hi - lo) >= share) return n;
  }
  return sizes[sizes.length - 1];
}

/** + viser færre dage (større), − viser flere */
export function zoomDays(now: number, dir: 1 | -1): number {
  const next = dir > 0 ? [...DAYS].reverse().find((n) => n < now) : DAYS.find((n) => n > now);
  return next ?? now;
}

export interface ChartGeo {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Bredden af én dag */
  slot: number;
  /** Første viste dag i rækken */
  first: number;
  count: number;
  /** Midten af dag i (samme nummer som i rækken) */
  X: (i: number) => number;
  Y: Scale;
  /** Dagen under musen, eller null ude i fremtiden */
  dayAt: (x: number) => number | null;
}

/**
 * Bredden af tegningen ændrer sig aldrig med parret: den fremtidige del (`ahead` dage) og pladsen til mål (`gutter` px) er altid regnet med.
 */
export function chartGeo(o: { bars: Ohlc[]; days: number; ahead: number; levels: (number | null | undefined)[]; x0: number; x1: number; y0: number; y1: number; gutter?: number }): ChartGeo {
  const { bars, x0, x1, y0, y1 } = o;
  const count = Math.min(o.days, bars.length);
  const first = bars.length - count;
  const slot = Math.max(0.5, (x1 - x0 - (o.gutter ?? 0)) / Math.max(1, count + o.ahead));
  const [lo, hi] = priceRange(bars, count, o.levels);
  const X = (i: number) => x0 + (i - first + 0.5) * slot;
  return {
    x0,
    x1,
    y0,
    y1,
    slot,
    first,
    count,
    X,
    Y: scale(lo, hi, y1, y0),
    dayAt: (x) => {
      const i = Math.floor((x - x0) / slot) + first;
      return i >= first && i < bars.length ? i : null;
    },
  };
}

/** Gennemsnit af de sidste n lukkekurser for hver dag. null, til der er nok dage. */
export function sma(closes: number[], n: number): (number | null)[] {
  let sum = 0;
  return closes.map((c, i) => {
    sum += c - (i >= n ? closes[i - n] : 0);
    return i >= n - 1 ? sum / n : null;
  });
}

/** Skift af måned blandt de viste dage: (nummer i rækken, måned 0–11) */
export function months(bars: Ohlc[], first: number): { i: number; m: number }[] {
  const out: { i: number; m: number }[] = [];
  for (let i = Math.max(1, first + 1); i < bars.length; i++) if (bars[i].d.slice(5, 7) !== bars[i - 1].d.slice(5, 7)) out.push({ i, m: Number(bars[i].d.slice(5, 7)) - 1 });
  return out;
}

/** Bredden af et kurslegeme: et ulige antal pixels, så vægen står midt i */
export const bodyWidth = (slot: number) => {
  const w = Math.max(1, Math.round(slot * 0.64));
  return w % 2 ? w : w - 1 || 1;
};

export const share = (v: number, lo: number, hi: number) => (hi === lo ? 0 : clamp((v - lo) / (hi - lo)));

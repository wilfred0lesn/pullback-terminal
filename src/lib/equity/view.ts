// Aktieskærmenes rene logik (ingen React, ingen server): sortering, farver og treemap-layout.
import type { EqPeriod, EqRow } from "./types";

export const EQ_PERIODS: readonly (readonly [EqPeriod, string])[] = [
  ["d1", "1D"],
  ["w1", "1W"],
  ["m1", "1M"],
  ["m3", "3M"],
  ["ytd", "YTD"],
  ["y1", "1Y"],
];

/** Farveskalaens yderpunkt i procent for hver periode */
export const HEAT_MAX: Record<EqPeriod, number> = { d1: 3, w1: 6, m1: 12, m3: 20, ytd: 30, y1: 40 };

/** Navnet på en branche. Nøglen er allerede det engelske navn. */
export const sectorName = (s: string) => s;

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Afledte nøgletal til screeneren */
export const relVol = (r: EqRow) => (isNum(r.vol) && isNum(r.avgVol20) && r.avgVol20 > 0 ? r.vol / r.avgVol20 : null);
export const vsSma200 = (r: EqRow) => (isNum(r.sma200) && r.sma200 > 0 ? (r.px / r.sma200 - 1) * 100 : null);
/** Hvor i 52-ugers intervallet kursen ligger: 0 = lav, 100 = høj */
export const pos52 = (r: EqRow) => (isNum(r.hi52) && isNum(r.lo52) && r.hi52 > r.lo52 ? ((r.px - r.lo52) / (r.hi52 - r.lo52)) * 100 : null);

export type SortKey = "sym" | "name" | "sector" | "px" | EqPeriod | "mcap" | "relVol" | "rsi" | "vs200" | "pos52" | "pe" | "div";

export function sortValue(r: EqRow, k: SortKey): number | string | null {
  switch (k) {
    case "sym":
      return r.sym;
    case "name":
      return r.name;
    case "sector":
      return sectorName(r.sector);
    case "px":
      return r.px;
    case "mcap":
      return r.mcapUsd;
    case "relVol":
      return relVol(r);
    case "rsi":
      return r.rsi14;
    case "vs200":
      return vsSma200(r);
    case "pos52":
      return pos52(r);
    case "pe":
      return r.pe;
    case "div":
      return r.divYieldPct;
    default:
      return r.chg[k];
  }
}

/** Sortér med manglende tal sidst uanset retning. */
export function sortRows(rows: EqRow[], k: SortKey, dir: 1 | -1): EqRow[] {
  return [...rows].sort((a, b) => {
    const x = sortValue(a, k);
    const y = sortValue(b, k);
    if (x === null && y === null) return a.sym.localeCompare(b.sym);
    if (x === null) return 1;
    if (y === null) return -1;
    if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y), "en") * dir;
    return (x - y) * dir || a.sym.localeCompare(b.sym);
  });
}

// ── Treemap (squarified, Bruls/Huizing/van Wijk) ───────────────────────────
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fordel et rektangel mellem elementer efter vægt, så felterne bliver så kvadratiske som muligt. */
export function squarify<T>(items: { item: T; value: number }[], box: Rect): { item: T; rect: Rect }[] {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((s, i) => s + i.value, 0);
  const out: { item: T; rect: Rect }[] = [];
  if (!list.length || total <= 0 || box.w <= 0 || box.h <= 0) return out;
  const scale = (box.w * box.h) / total;
  let { x, y, w, h } = box;
  let row: { item: T; area: number }[] = [];
  let rowSum = 0;
  const worst = (sum: number, min: number, max: number, side: number) => {
    const s2 = side * side;
    return Math.max((s2 * max) / (sum * sum), (sum * sum) / (s2 * min));
  };
  const flush = () => {
    const side = Math.min(w, h);
    const thick = rowSum / side;
    let off = 0;
    for (const r of row) {
      const len = r.area / thick;
      out.push({ item: r.item, rect: w >= h ? { x, y: y + off, w: thick, h: len } : { x: x + off, y, w: len, h: thick } });
      off += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
    row = [];
    rowSum = 0;
  };
  for (const it of list) {
    const area = it.value * scale;
    const side = Math.min(w, h);
    if (row.length) {
      const areas = row.map((r) => r.area);
      const cur = worst(rowSum, Math.min(...areas), Math.max(...areas), side);
      const next = worst(rowSum + area, Math.min(...areas, area), Math.max(...areas, area), side);
      if (next > cur) flush();
    }
    row.push({ item: it.item, area });
    rowSum += area;
  }
  if (row.length) flush();
  return out;
}

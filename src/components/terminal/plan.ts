// Målene for kurstegningen: hvor kurser, skala og snit står, og hvor der er plads til tekst. Ren regning.
import { chartGeo, chooseDays, clamp, sma, type Bar, type ChartGeo, type Ohlc, type Zone } from "@/lib/drawing";
import type { SymSnap } from "@/lib/snapshot";
import { OPEN_AHEAD, trendOf, type TradeCase } from "@/lib/tradeCase";

export const barsOf = (s: SymSnap): Ohlc[] => s.chart.d.map((d, i) => ({ d, o: s.chart.o[i], h: s.chart.h[i], l: s.chart.l[i], c: s.chart.c[i] }));

/** Signalgrænsen, kursen er tættest på: trendens side, og uden en trend den side, kursen ligger på */
export function limitOf(s: SymSnap, thr: number): number | null {
  const t = trendOf(s.score, thr);
  if (t) return t > 0 ? s.longTrig : s.shortTrig;
  return (s.z ?? 0) < 0 ? s.longTrig : s.shortTrig;
}

/** Resultatet i R. En handel, der skal lukkes, har sit eget tal fra pengene. Ellers regnes det af kurserne. */
export function resultR(c: TradeCase): number | null {
  if (c.kind === "open" && c.closeNow && c.position?.r != null && Number.isFinite(c.position.r)) return c.position.r;
  if (c.entry == null || c.stop == null || c.exit == null || c.entry === c.stop) return null;
  return ((c.exit - c.entry) * c.side) / Math.abs(c.entry - c.stop);
}

export interface Plan {
  w: number;
  h: number;
  small: boolean;
  g: ChartGeo;
  bars: Ohlc[];
  avg: (number | null)[];
  days: number;
  /** Prisskalaens og snittets bredde */
  scaleW: number;
  cutW: number;
  /** Handlen: venstre og højre kant, og hvor målene står */
  hx0: number;
  hx1: number;
  dimX: number;
  /** Målet til udgangen. Ligger den på tabssiden, har det sin egen spalte, så det ikke dækker målet til stoppet. */
  dimX2: number;
  /** Udsnittet, der er forstørret i detalje B */
  b: { x: number; y: number; rx: number; ry: number; by: number };
}

const SMALL = 640;
/** Dage i detalje B */
export const LAST = 5;

export function planOf(o: { s: SymSnap; c: TradeCase; w: number; h: number; meanLen: number; /** Antal konti. Spalten til snittet har altid samme bredde. */ accounts: number; days: number | null; levels: (number | null)[]; plain?: boolean }): Plan {
  const { s, c, w, h } = o;
  const bars = barsOf(s);
  const small = w < SMALL;
  const scaleW = small ? 98 : 142;
  const cutW = small || o.plain ? 0 : Math.max(190, 26 + Math.min(o.accounts, 5) * clamp(w * 0.066, 58, 84));
  const x0 = small ? 10 : 14;
  const x1 = w - scaleW - cutW - 8;
  const y0 = o.plain ? 14 : small ? 104 : 72;
  // På en smal tegning står teksten og knapperne under kurserne: måneder, tre linjer og knapper
  const y1 = h - (o.plain ? 26 : small ? 106 : 46);
  const ahead = Math.max(OPEN_AHEAD, c.ahead) + 1;
  const losing = c.entry != null && c.stop != null && c.exit != null && (c.exit - c.entry) * c.side < 0;
  const gutter = small ? 6 : losing ? 156 : 92;
  // Alle handler i parret skal kunne ses, også når de ikke er den valgte
  const levels = [c.entry, c.stop, c.exit, ...o.levels];
  const auto = chooseDays(bars, c.entry, c.stop, [c.exit, ...o.levels]);
  // På en telefon er der ikke plads til 60 dage i en læselig bredde
  const fits = Math.max(24, Math.floor((x1 - x0 - gutter) / 5.5 - ahead));
  const days = o.days ?? Math.min(auto, fits);
  const g = chartGeo({ bars, days, ahead, levels, x0, x1, y0, y1, gutter });
  const n = bars.length;
  const hx0 = c.from >= n - 0.5 ? g.X(n - 1) + g.slot * (c.kind === "wait" ? 1.5 : 0.5) : Math.max(x0, g.X(c.from) - g.slot * 0.5);
  const hx1 = g.X(n - 1) + g.slot * (0.5 + c.ahead);

  let lo = Infinity;
  let hi = -Infinity;
  for (const b of bars.slice(-LAST)) {
    lo = Math.min(lo, b.l);
    hi = Math.max(hi, b.h);
  }
  const bx = (g.X(n - LAST) + g.X(n - 1)) / 2;
  const by = (g.Y(hi) + g.Y(lo)) / 2;
  const rx = g.slot * LAST * 0.72;
  const ry = Math.max(22, (g.Y(lo) - g.Y(hi)) / 2 + 10);
  // Mærket B sættes ved siden af cirklen, hvor der ingen kurser er
  const tx = bx - rx - 9;
  const near = bars.map((b, i) => [g.X(i), b] as const).filter(([x]) => Math.abs(x - tx) < 9 + g.slot / 2);
  const free = [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2, -1.6, 1.6].map((k) => by + ry * k).find((y) => !near.some(([, b]) => g.Y(b.h) < y + 9 && g.Y(b.l) > y - 9));
  return { w, h, small, g, bars, avg: sma(s.chart.c, o.meanLen), days, scaleW, cutW, hx0, hx1, dimX: hx1 + 48, dimX2: hx1 + (losing ? 112 : 48), b: { x: bx, y: by, rx, ry, by: free ?? by } };
}

/** Kurslys og snit som optaget plads for henvisninger */
export function busy(p: Plan): Bar[] {
  const out: Bar[] = [];
  for (let i = p.g.first; i < p.bars.length; i++) {
    const m = p.avg[i];
    const ys = [p.g.Y(p.bars[i].h), p.g.Y(p.bars[i].l), ...(m == null ? [] : [p.g.Y(m)])];
    out.push({ x: p.g.X(i), top: Math.min(...ys), bottom: Math.max(...ys) });
  }
  return out;
}

export function zonesOf(p: Plan, c: TradeCase, s: SymSnap): Zone[] {
  const { g, b } = p;
  const right = g.x1 + 1;
  const n = p.bars.length;
  const z: Zone[] = [
    { x: b.x - b.rx, y: b.y - b.ry, w: b.rx * 2, h: b.ry * 2, soft: true },
    { x: b.x - b.rx - 16, y: b.by - 9, w: 14, h: 18 },
    { x: g.X(n - 1) + g.slot / 2, y: g.Y(s.close) - 1, w: right - g.X(n - 1), h: 2, soft: true },
    // Snitlinjen A
    { x: g.X(n - 1) + g.slot / 2 - 2, y: g.y0 - 8, w: 34, h: 24, soft: true },
  ];
  if (!c.side || c.entry == null) {
    for (const v of [s.longTrig, s.shortTrig]) if (v != null) z.push({ x: right - 160, y: g.Y(v) - 18, w: 160, h: 22, soft: true });
    return z;
  }
  const ys = [c.entry, c.stop, c.exit, c.kind === "wait" ? s.close : null].filter((v): v is number => v != null).map((v) => g.Y(v));
  if (c.stop == null) ys.push(c.side > 0 ? g.y1 : g.y0);
  const a = Math.min(...ys);
  const e = Math.max(...ys);
  z.push({ x: p.hx0, y: a, w: p.hx1 - p.hx0, h: e - a }, { x: p.hx1, y: a - 56, w: p.dimX2 + 44 - p.hx1, h: e - a + 112, soft: true });
  if (c.until) z.push({ x: p.hx0, y: a - 30, w: p.hx1 - p.hx0, h: e - a + 60, soft: true });
  return z;
}

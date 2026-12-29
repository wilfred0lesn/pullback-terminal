// Mållinjer: en streg med pile, og tallet på stregen. Er der ikke plads, kommer pilene udefra, og tallet står ved siden af.
import { textWidth } from "./scale";

export type Seg = [x1: number, y1: number, x2: number, y2: number];
export type Dir = "up" | "down" | "left" | "right";
export interface Dimension {
  segs: Seg[];
  arrows: { x: number; y: number; dir: Dir }[];
  text: { x: number; y: number; anchor: "start" | "middle" | "end" };
  /** Står tallet mellem pilene */
  inside: boolean;
}

/** Afstand mellem to linjer tekst */
export const LEAD = 1.22;

/** Lodret mål i x fra y1 til y2. `rows` er antal linjer tekst. `below`: et kort måls tal står under i stedet for over. */
export function dimV(x: number, y1: number, y2: number, rows: number, size: number, below = false): Dimension {
  const [a, b] = y1 <= y2 ? [y1, y2] : [y2, y1];
  const mid = (a + b) / 2;
  const h = Math.max(1, rows) * size * LEAD;
  if (b - a > (rows ? h + 26 : 18)) {
    const half = rows ? h / 2 + 2 : 0;
    return {
      segs: rows ? [[x, mid - half, x, a], [x, mid + half, x, b]] : [[x, a, x, b]],
      arrows: [{ x, y: a, dir: "up" }, { x, y: b, dir: "down" }],
      text: { x, y: mid, anchor: "middle" },
      inside: true,
    };
  }
  return {
    segs: [[x, a - 18, x, a], [x, a, x, b], [x, b + 18, x, b]],
    arrows: [{ x, y: a, dir: "down" }, { x, y: b, dir: "up" }],
    text: { x, y: below ? b + 20 + h / 2 : a - 20 - h / 2, anchor: "middle" },
    inside: false,
  };
}

/** Vandret mål i y fra x1 til x2. `before`: et kort måls tal står til venstre i stedet for højre. */
export function dimH(y: number, x1: number, x2: number, label: string, size: number, before = false): Dimension {
  const [a, b] = x1 <= x2 ? [x1, x2] : [x2, x1];
  const mid = (a + b) / 2;
  const w = textWidth(label, size);
  const roomy = b - a > 18;
  const inside = !!label && b - a > w + 34;
  const side = before ? a - (roomy ? 6 : 20) : b + (roomy ? 6 : 20);
  const text = inside ? { x: mid, y, anchor: "middle" as const } : { x: side, y, anchor: before ? ("end" as const) : ("start" as const) };
  if (!roomy)
    return {
      segs: [[a - 14, y, a, y], [a, y, b, y], [b + 14, y, b, y]],
      arrows: [{ x: a, y, dir: "right" }, { x: b, y, dir: "left" }],
      text,
      inside,
    };
  const half = w / 2 + 5;
  return {
    segs: inside ? [[mid - half, y, a, y], [mid + half, y, b, y]] : [[a, y, b, y]],
    arrows: [{ x: a, y, dir: "left" }, { x: b, y, dir: "right" }],
    text,
    inside,
  };
}

/** Pilespids som tre punkter. Spidsen står præcis på målet. */
export function arrowPoints(x: number, y: number, dir: Dir, len = 8, half = 2.5): string {
  const back = dir === "left" || dir === "up" ? len : -len;
  return dir === "left" || dir === "right" ? `${x},${y} ${x + back},${y - half} ${x + back},${y + half}` : `${x},${y} ${x - half},${y + back} ${x + half},${y + back}`;
}

/** Brudt kant: længden er ikke kendt. Lodret streg i x fra y1 til y2 med et zigzag på midten. */
export function breakPath(x: number, y1: number, y2: number, size = 5): string {
  const [a, b] = y1 <= y2 ? [y1, y2] : [y2, y1];
  const m = (a + b) / 2;
  const k = Math.min(size, Math.max(1, (b - a) / 6));
  return `M${x},${a}V${m - k * 1.4}L${x - k},${m - k * 0.6}L${x + k},${m + k * 0.6}L${x},${m + k * 1.4}V${b}`;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
export const linePath = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${r1(x)},${r1(y)}`).join("");

/** Trappe: værdien holder, til den næste kommer. `end` er x, hvor det sidste trin slutter. */
export function stepPath(pts: [number, number][], end?: number): string {
  if (!pts.length) return "";
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (const [x, y] of pts.slice(1)) d += `H${r1(x)}V${r1(y)}`;
  return end === undefined ? d : `${d}H${r1(end)}`;
}

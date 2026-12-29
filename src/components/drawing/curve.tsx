// En kontos eller et resultats forløb: tyk streg, med faldet fra toppen skraveret. Bruges af tidsmaskinen, heldmaskinen og papirrobotterne.
import { linePath, stepPath } from "@/lib/drawing";
import { Hatch, Path } from "./strokes";

export interface Fall {
  /** Indeks for toppen og bunden */
  top: number;
  low: number;
  /** Hvor langt ned, i samme enhed som værdierne. Nul eller negativt. */
  by: number;
}
/** Det største fald fra en tidligere top. null, når der ikke er noget fald. */
export function deepest(v: number[]): Fall | null {
  let top = 0;
  let best: Fall | null = null;
  v.forEach((x, i) => {
    if (x > v[top]) top = i;
    const by = x - v[top];
    if (by < (best?.by ?? 0)) best = { top, low: i, by };
  });
  return best;
}

/** `steps`: værdien holder, til den næste kommer (en konto mellem to handler). `end` er x, hvor det sidste trin slutter. */
export function Curve({ values, X, Y, steps, end, hatch = true, className }: { values: number[]; X: (i: number) => number; Y: (v: number) => number; steps?: boolean; end?: number; hatch?: boolean; className?: string }) {
  if (!values.length) return null;
  const pts = values.map((v, i): [number, number] => [X(i), Y(v)]);
  let peak = values[0];
  const tops = values.map((v, i): [number, number] => [X(i), Y((peak = Math.max(peak, v)))]);
  const draw = (p: [number, number][]) => (steps ? stepPath(p, end) : linePath(p));
  // Tilbage ad kurven selv, så kun fladen mellem toppen og kurven er skraveret
  const back = steps
    ? [...pts].reverse().map(([, y], k, a) => (k === 0 ? `V${y}` : `H${a[k - 1][0]}V${y}`)).join("") + `H${pts[0][0]}`
    : [...pts].reverse().map(([x, y]) => `L${x},${y}`).join("");
  return (
    <g className={className}>
      {hatch && values.length > 1 && <Hatch d={`${draw(tops)}${back}Z`} soft />}
      <Path d={draw(pts)} kind="trade" />
    </g>
  );
}

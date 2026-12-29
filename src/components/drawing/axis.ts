// Det rene regnestykke bag profilens tidsakse og navne: hvilke tekster der er plads til, og hvor et navn står frit.
import { textWidth } from "@/lib/drawing";
import { dayYear } from "@/lib/format";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** "2026-11" og "2026-11-17" → "Nov 2026" */
export const monthYear = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** Datoerne på en kort akse (under cirka tre måneder) skrives med dag. Lange akser får måneder. Andet end datoer røres ikke. */
export function axisDays(x: string[]): string[] {
  const span = Date.parse(x[x.length - 1]) - Date.parse(x[0]);
  return span <= 100 * 864e5 ? x.map((d) => (DATE.test(d) ? dayYear(d) : d)) : x;
}
/** Teksten ved hvert punkt: dage, måneder eller det, der stod */
export const axisText = (x: string[]) => axisDays(x).map((t) => (/^\d{4}-\d{2}(-\d{2})?$/.test(t) ? monthYear(t) : t));

export interface AxisLabel {
  i: number;
  /** Midten af teksten */
  x: number;
}
/** De tekster, der er plads til. En tekst står, hvor den begynder at gælde, og springes over, hvis den ville ramme den forrige. */
export function axisLabels(text: string[], X: (i: number) => number, x0: number, x1: number, gap = 14): AxisLabel[] {
  const starts = text.flatMap((t, i) => (i === 0 || t !== text[i - 1] ? [i] : []));
  const widest = Math.max(0, ...starts.map((i) => textWidth(text[i], 12))) + gap;
  const every = Math.max(1, Math.ceil((widest * (starts.length - 1)) / Math.max(1, x1 - x0)));
  const out: AxisLabel[] = [];
  let right = -Infinity;
  for (let k = 0; k < starts.length; ) {
    const i = starts[k];
    const half = textWidth(text[i], 12) / 2;
    const x = Math.max(x0 + half - 6, Math.min(x1 - half + 2, X(i)));
    if (x - half < right + gap) {
      k++;
      continue;
    }
    out.push({ i, x });
    right = x + half;
    k += every;
  }
  return out;
}

/** Højden tættest på `y`, hvor en tekst fra `a` til `b` ikke rammer en kurve eller en streg. Er intet frit, den med færrest træf. */
export function freeY(y: number, a: number, b: number, top: number, bottom: number, curves: [number, number][][], half = 9): number {
  const hits = (at: number) => {
    let n = 0;
    for (const c of curves)
      for (let k = 1; k < c.length; k++) {
        const [xa, ya] = c[k - 1];
        const [xb, yb] = c[k];
        if (xb >= a && xa <= b && Math.max(ya, yb) >= at - half && Math.min(ya, yb) <= at + half) n++;
      }
    return n;
  };
  let best = Math.max(top, Math.min(bottom, y));
  let least = hits(best);
  for (let d = 4; least && d <= bottom - top; d += 4)
    for (const at of [y - d, y + d]) {
      if (at < top || at > bottom) continue;
      const n = hits(at);
      if (n < least) [best, least] = [at, n];
    }
  return best;
}

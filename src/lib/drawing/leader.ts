// Henvisninger: en prik på stedet, en tynd streg og en kort tekst. Teksten finder selv en fri plads.
// Den må ikke ligge oven i en kurs, et mål eller en anden tekst, og stregen må ikke krydse en kurs. Findes der ingen plads, er svaret null.
import { hits, mix, type Box } from "./scale";

/** Et kurslys (eller anden smal søjle) som optaget plads */
export interface Bar {
  x: number;
  top: number;
  bottom: number;
}
/** Optaget felt. `soft`: stregen må gå igennem, men teksten må ikke ligge der. */
export interface Zone extends Box {
  soft?: boolean;
}
export interface Field extends Box {
  /** Hvor skarpt der må stå op ad kurserne */
  gap?: number;
}
export interface LeaderBox extends Box {
  /** Prikken */
  ax: number;
  ay: number;
  /** Teksten står til venstre for prikken */
  left: boolean;
}

const KNEE = 14;
/** Den længde, en henvisning helst har */
const WANT = 46;
const MAX = 210;

/** `anchors` er de steder, prikken må stå, bedst først. `w` og `h` er tekstens størrelse, `line` højden på første linje. */
export function placeLeader(o: { anchors: [number, number][]; w: number; h: number; line: number; field: Field; bars: Bar[]; zones: Zone[]; step?: number }): LeaderBox | null {
  const { w, h, line, field, bars, zones } = o;
  const gap = field.gap ?? 9;
  const step = o.step ?? 9;
  const blocked = (box: Box) =>
    zones.some((z) => hits(box, z, gap)) || bars.some((b) => b.x > box.x - gap - 4 && b.x < box.x + box.w + gap + 4 && b.bottom > box.y - gap && b.top < box.y + box.h + gap);
  const half = bars.length > 1 ? Math.abs(bars[1].x - bars[0].x) / 2 : 3;
  const clear = (ax: number, ay: number, bx: number, by: number) => {
    for (let k = 1; k <= 40; k++) {
      const x = mix(ax, bx, k / 40);
      const y = mix(ay, by, k / 40);
      if (Math.hypot(x - ax, y - ay) < 5) continue;
      if (bars.some((b) => Math.abs(b.x - x) <= half && y > b.top - 2 && y < b.bottom + 2)) return false;
      if (zones.some((z) => !z.soft && x > z.x + 1 && x < z.x + z.w - 1 && y > z.y + 1 && y < z.y + z.h - 1)) return false;
    }
    return true;
  };
  let best: LeaderBox | null = null;
  let score = 900;
  o.anchors.forEach(([ax, ay], n) => {
    for (let x = field.x; x <= field.x + field.w - w; x += step)
      for (let y = field.y; y <= field.y + field.h - h; y += step) {
        const left = ax > x + w;
        if (left ? ax < x + w + 24 : ax > x - 24) continue;
        const kx = left ? x + w + KNEE : x - KNEE;
        const ky = y + line / 2;
        const d = Math.hypot(kx - ax, ky - ay);
        if (d > MAX) continue;
        // Næsten vandrette streger er svære at skelne fra mål. Et senere sted tæller lidt dårligere.
        const q = Math.abs(d - WANT) + (Math.abs(ky - ay) < 14 ? 30 : 0) + n * 4;
        if (q >= score || blocked({ x, y, w, h }) || !clear(ax, ay, kx, ky)) continue;
        score = q;
        best = { x, y, w, h, ax, ay, left };
      }
  });
  return best;
}

/** Placerer flere henvisninger i rækkefølge, højst `max`. Resten kommer i `rest` og skal stå under tegningen. */
export function placeLeaders<T extends { anchors: [number, number][]; w: number; h: number; line: number }>(items: T[], ctx: { field: Field; bars: Bar[]; zones: Zone[] }, max = 2): { placed: { item: T; box: LeaderBox }[]; rest: T[] } {
  const zones = [...ctx.zones];
  const placed: { item: T; box: LeaderBox }[] = [];
  const rest: T[] = [];
  for (const item of items) {
    const box = placed.length < max ? placeLeader({ ...item, field: ctx.field, bars: ctx.bars, zones }) : null;
    if (!box) {
      rest.push(item);
      continue;
    }
    zones.push(box);
    placed.push({ item, box });
  }
  return { placed, rest };
}

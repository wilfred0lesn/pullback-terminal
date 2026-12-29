// HELDMASKINEN: tilfældige strategier på rigtige kurser, og hvor flot den bedste ser ud alene ved held. Ren regning.
import { COST_PIPS } from "./config";

export interface Px {
  sym: string;
  pip: number;
  /** Lukkekurser, ældst først */
  c: number[];
}
export interface Strat {
  id: number;
  p: number;
  kind: "ma" | "fade" | "break";
  a: number;
  b: number;
  inv: 1 | -1;
  /** Ugedage, der handles (bit 0–4) */
  wd: number;
}
const DAYNAMES = ["Mon", "Tue", "Wed", "Thu", "Fri"];
/** Så mange dage bruges til at varme reglerne op */
export const WARM = 45;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeStrat(id: number, seed: number, pairs: number): Strat {
  const u = rng(seed * 100003 + id * 7919);
  u();
  const int = (lo: number, hi: number) => lo + Math.floor(u() * (hi - lo + 1));
  const kind = (["ma", "fade", "break"] as const)[int(0, 2)];
  const a = kind === "ma" ? int(2, 12) : int(4, 30);
  const b = kind === "ma" ? a + int(4, 30) : int(8, 22) / 10;
  const wd = u() < 0.5 ? 31 : [30, 15, 14, 28, 7, 27, 23, 29][int(0, 7)];
  return { id, p: int(0, pairs - 1), kind, a, b, inv: u() < 0.5 ? 1 : -1, wd };
}

export function describe(s: Strat, sym: string): string {
  const buy = s.inv > 0 ? "Buy" : "Sell";
  const opp = s.inv > 0 ? "sell" : "buy";
  const rule =
    s.kind === "ma"
      ? `${buy} ${sym} when the ${s.a}-day average is above the ${s.b}-day average, otherwise ${opp}`
      : s.kind === "fade"
        ? `${buy} ${sym} when the price is ${s.b.toFixed(1)} swings below its ${s.a}-day average, and ${opp} when it is just as far above`
        : `${buy} ${sym} at a new ${s.a}-day high, and ${opp} at a new ${s.a}-day low`;
  return s.wd === 31 ? rule : `${rule}, only ${DAYNAMES.filter((_, i) => s.wd & (1 << i)).join(", ")}`;
}

/** Dagligt udbytte i R (1R = to gange parrets typiske dagsudsving) for hver dag fra WARM. Positionen kendes dagen før. */
export function dailyR(s: Strat, px: Px, weekdays: number[]): Float64Array {
  const c = px.c;
  const n = c.length;
  const out = new Float64Array(Math.max(0, n - WARM));
  let sd = 0;
  for (let i = 1; i < WARM; i++) sd += Math.abs(c[i] / c[i - 1] - 1);
  const unit = (2 * sd) / (WARM - 1) || 1;
  const cost = ((COST_PIPS[px.sym] ?? 1.2) * px.pip) / c[0] / unit;
  const avg = (end: number, k: number) => {
    let x = 0;
    for (let j = end - k + 1; j <= end; j++) x += c[j];
    return x / k;
  };
  let pos = 0;
  let hold = 0;
  for (let i = WARM; i < n; i++) {
    const y = i - 1;
    if (s.kind === "ma") hold = avg(y, s.a) > avg(y, s.b) ? 1 : -1;
    else if (s.kind === "fade") {
      const m = avg(y, s.a);
      let v = 0;
      for (let j = y - s.a + 1; j <= y; j++) v += (c[j] - m) ** 2;
      const z = (c[y] - m) / (Math.sqrt(v / s.a) || 1);
      hold = z < -s.b ? 1 : z > s.b ? -1 : Math.sign(z) === hold ? 0 : hold;
    } else {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = y - s.a; j < y; j++) {
        if (c[j] > hi) hi = c[j];
        if (c[j] < lo) lo = c[j];
      }
      hold = c[y] > hi ? 1 : c[y] < lo ? -1 : hold;
    }
    const want = s.wd & (1 << weekdays[i]) ? hold * s.inv : 0;
    out[i - WARM] = (want * (c[i] / c[i - 1] - 1)) / unit - Math.abs(want - pos) * cost;
    pos = want;
  }
  return out;
}

const sum = (x: Float64Array, a: number, b: number) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i];
  return s;
};
/** t-værdi af det daglige gennemsnit over [a, b) */
export function tOf(x: Float64Array, a: number, b: number): number {
  const n = b - a;
  const m = sum(x, a, b) / n;
  let v = 0;
  for (let i = a; i < b; i++) v += (x[i] - m) ** 2;
  return v > 0 ? (m / Math.sqrt(v / (n - 1))) * Math.sqrt(n) : 0;
}
export interface Found {
  s: Strat;
  /** Før og efter skillelinjen */
  t: number;
  before: number;
  after: number;
}
/** Prøv strategierne [from, to). `cut` er skillelinjen i dage efter WARM; valget bruger kun tiden før den. */
export function search(px: Px[], weekdays: number[], seed: number, from: number, to: number, cut: number): Found[] {
  const out: Found[] = [];
  for (let id = from; id < to; id++) {
    const s = makeStrat(id, seed, px.length);
    const x = dailyR(s, px[s.p], weekdays);
    out.push({ s, t: tOf(x, 0, cut), before: sum(x, 0, cut), after: sum(x, cut, x.length) });
  }
  return out;
}

// ── Held-tjekket ───────────────────────────────────────────────────────────
/** Øvre hale af normalfordelingen (Numerical Recipes erfcc, fejl under 1,2e-7 relativt) */
export function upper(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const e = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return z >= 0 ? e / 2 : 1 - e / 2;
}
export function zFor(p: number): number {
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (upper(m) > p) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
export interface Check {
  /** Gennemsnit og spredning i R */
  mean: number;
  sd: number;
  t: number;
  /** Chancen for et så godt resultat ved rent held i ét forsøg, og når den bedste af `tries` er valgt */
  p1: number;
  pN: number;
  /** Så godt et gennemsnit får den bedste af `tries` værdiløse strategier typisk (median) */
  luck: number;
  /** Handler, der skal til, før resultatet ville være stærkt nok med så mange forsøg */
  need: number | null;
  verdict: "loss" | "luck" | "weak" | "strong";
}
/** Vinderprocent 0–1, gevinst og tab i R (positive tal), antal handler og antal forsøg, den er valgt blandt */
export function check(win: number, gain: number, loss: number, n: number, tries: number): Check {
  const mean = win * gain - (1 - win) * loss;
  const sd = Math.sqrt(win * (1 - win)) * (gain + loss);
  const t = sd > 0 ? (mean / sd) * Math.sqrt(n) : 0;
  const N = Math.max(1, tries);
  const p1 = upper(t);
  const pN = -Math.expm1(N * Math.log1p(-Math.min(p1, 1 - 1e-12)));
  const luck = (zFor(-Math.expm1(Math.log(0.5) / N)) * sd) / Math.sqrt(n);
  const need = mean > 0 ? Math.ceil(((zFor(-Math.expm1(Math.log(0.95) / N)) * sd) / mean) ** 2) : null;
  return { mean, sd, t, p1, pN, luck, need, verdict: mean <= 0 ? "loss" : pN > 0.2 ? "luck" : pN > 0.05 ? "weak" : "strong" };
}

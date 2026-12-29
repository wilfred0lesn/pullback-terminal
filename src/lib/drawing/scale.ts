// Skalaer og små regler, som alle tegninger bruger. Ren regning uden browser, så det kan testes.

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Flytter en vandret eller lodret streg til hele pixels, så den står skarpt. Ulige bredder ligger midt i en pixel. */
export const snap = (v: number, width = 1) => (Math.round(width) % 2 ? Math.round(v - 0.5) + 0.5 : Math.round(v));

export interface Scale {
  (v: number): number;
  /** Fra pixel tilbage til værdi */
  inv: (px: number) => number;
  lo: number;
  hi: number;
}

/** Lineær skala. Er de to værdier ens, lægges alt i midten i stedet for at dele med nul. */
export function scale(v0: number, v1: number, px0: number, px1: number): Scale {
  const span = v1 - v0;
  const f = ((v: number) => (span === 0 ? (px0 + px1) / 2 : px0 + ((v - v0) / span) * (px1 - px0))) as Scale;
  f.inv = (px) => (px1 === px0 ? v0 : v0 + ((px - px0) / (px1 - px0)) * span);
  f.lo = Math.min(v0, v1);
  f.hi = Math.max(v0, v1);
  return f;
}

/** Et rundt trin (1, 2 eller 5 gange en tierpotens), så der bliver cirka n mærker */
export function niceStep(span: number, n: number): number {
  if (!(span > 0) || !(n > 0)) return 1;
  const raw = span / n;
  const e = 10 ** Math.floor(Math.log10(raw));
  const m = raw / e;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e;
}

/** Alle hele trin fra lo til hi. Regnet fra heltal, så 0,3 ikke bliver til 0,30000000000000004. */
export function ticks(lo: number, hi: number, step: number): number[] {
  if (!(step > 0) || !(hi >= lo)) return [];
  const out: number[] = [];
  const d = decimals(step);
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9 && out.length < 500; k++) out.push(Number((k * step).toFixed(d)) || 0);
  return out;
}

/** Hvor mange decimaler et trin kræver */
export const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));

/** Skriften har faste bredder: hvert tegn fylder en halv skriftstørrelse. Så kan en tekst måles uden browser. */
export const textWidth = (text: string, size: number) => [...text].length * size * 0.5;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Rører to felter hinanden, når der skal være `gap` imellem? */
export const hits = (a: Box, b: Box, gap = 0) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/** Skubber mærker fra hinanden, så hvert får `gap`. De bliver så tæt på deres rigtige sted som muligt, og inden for lo–hi. */
export function spread(ys: number[], gap: number, lo = -Infinity, hi = Infinity): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  // Grupper, der rører hinanden, samles om deres fælles midte
  const groups: { n: number; mid: number }[] = [];
  const fit = (g: { n: number; mid: number }) => {
    const half = ((g.n - 1) * gap) / 2;
    g.mid = Math.max(lo + half, Math.min(hi - half, g.mid));
    return g;
  };
  for (const o of order) {
    groups.push(fit({ n: 1, mid: o.y }));
    while (groups.length > 1) {
      const b = groups[groups.length - 1];
      const a = groups[groups.length - 2];
      if (b.mid - ((b.n - 1) * gap) / 2 - (a.mid + ((a.n - 1) * gap) / 2) >= gap - 1e-9) break;
      groups.splice(-2, 2, fit({ n: a.n + b.n, mid: (a.mid * a.n + b.mid * b.n) / (a.n + b.n) }));
    }
  }
  const out = new Array<number>(ys.length);
  let k = 0;
  for (const g of groups) for (let j = 0; j < g.n; j++) out[order[k++].i] = g.mid - ((g.n - 1) * gap) / 2 + j * gap;
  return out;
}

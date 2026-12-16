// LAB · 3D-overflade uden biblioteker: kamera, projektion og "painter's algorithm" over firkanter.
// Ren logik (ingen DOM), så matematikken kan enhedstestes. Tegningen sker i Surface3D.tsx.
//
// Verden: x ∈ [-0.5, 0.5] (første akse), y ∈ [-0.5, 0.5] (anden akse), z ∈ [-H/2, H/2] (værdi).
// Kamera: drej om lodret akse (yaw), hæld (pitch: 0 = fra siden, π/2 = lige ovenfra), zoom og panorering.

export const H = 0.55;

export interface Cam {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  /** Perspektiv (fra) giver en ren ortografisk projektion; "Flad" bruger altid ortografisk ovenfra */
  persp: boolean;
}

export const DEFAULT_CAM: Cam = { yaw: -0.62, pitch: 0.55, zoom: 1, panX: 0, panY: 0, persp: true };
export const FLAT_CAM: Cam = { yaw: 0, pitch: Math.PI / 2, zoom: 1, panX: 0, panY: 0, persp: false };

export const PITCH_MIN = 0.05;
export const PITCH_MAX = Math.PI / 2;
export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 4;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export function rotateCam(c: Cam, dx: number, dy: number): Cam {
  return { ...c, yaw: c.yaw + dx * 0.01, pitch: clamp(c.pitch + dy * 0.01, PITCH_MIN, PITCH_MAX) };
}

export function zoomCam(c: Cam, factor: number): Cam {
  return { ...c, zoom: clamp(c.zoom * factor, ZOOM_MIN, ZOOM_MAX) };
}

export function panCam(c: Cam, dx: number, dy: number): Cam {
  return { ...c, panX: c.panX + dx, panY: c.panY + dy };
}

export interface P2 {
  x: number;
  y: number;
  /** Større = tættere på kameraet */
  depth: number;
}

const PERSP_D = 2.4;

/** Skala (px pr. verdensenhed ved zoom 1) og midten af boksen på skærmen, før skalering. */
export interface Fit {
  s: number;
  mx: number;
  my: number;
  /** Midten af det frie område på lærredet */
  cx: number;
  cy: number;
}

/** Plads til titel (øverst) og aksetal (sider og bund), i px */
export const FIT_MARGIN = { l: 34, r: 34, t: 38, b: 20 } as const;

function raw(x: number, y: number, z: number, c: Cam): P2 {
  const cy = Math.cos(c.yaw);
  const sy = Math.sin(c.yaw);
  const xr = x * cy - y * sy;
  const yr = x * sy + y * cy;
  const cp = Math.cos(c.pitch);
  const sp = Math.sin(c.pitch);
  const sv = yr * sp - z * cp;
  const depth = yr * cp + z * sp;
  const f = c.persp ? PERSP_D / (PERSP_D - depth) : 1;
  return { x: xr * f, y: sv * f, depth };
}

/**
 * Den skala og midte, hvor hele boksen (inkl. gulvets aksetal) kan ses ved zoom 1 uden panorering, uanset drejning.
 * Aldrig større end min(0.55·w, 0.8·h), så en visning, der allerede passer, ikke forstørres.
 */
export function fitView(c: Cam, w: number, h: number): Fit {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number, z: number) => {
    const p = raw(x, y, z, c);
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  };
  for (const x of [-0.5, 0.5])
    for (const y of [-0.5, 0.5]) {
      add(x, y, -H / 2);
      add(x, y, H / 2);
      // Aksetallene står lidt uden for gulvet (faktor 1.08 og 1.1 i Surface3D)
      add(x, y * 1.08, -H / 2);
      add(x * 1.1, y, -H / 2);
    }
  const m = FIT_MARGIN;
  const fw = Math.max(1, w - m.l - m.r);
  const fh = Math.max(1, h - m.t - m.b);
  return {
    s: Math.min(w * 0.55, h * 0.8, fw / (x1 - x0), fh / (y1 - y0)),
    mx: (x0 + x1) / 2,
    my: (y0 + y1) / 2,
    cx: m.l + fw / 2,
    cy: m.t + fh / 2,
  };
}

/** Verdenspunkt → skærm (CSS-pixels i et lærred på w × h). Giv `fit` med, når mange punkter projiceres. */
export function project(x: number, y: number, z: number, c: Cam, w: number, h: number, fit: Fit = fitView(c, w, h)): P2 {
  const p = raw(x, y, z, c);
  const s = fit.s * c.zoom;
  return { x: fit.cx + c.panX + (p.x - fit.mx) * s, y: fit.cy + c.panY + (p.y - fit.my) * s, depth: p.depth };
}

// ── Farver ─────────────────────────────────────────────────────────────────
type RGB = [number, number, number];
const RED: RGB = [255, 73, 99];
const AMBER: RGB = [255, 159, 28];
const GREEN: RGB = [34, 214, 127];

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;

/** Divergerende skala: -1 rød → 0 rav → +1 grøn (terminalens egne farver). */
export function divergingRgb(t: number): RGB {
  const u = clamp(Number.isFinite(t) ? t : 0, -1, 1);
  return u < 0 ? mix(AMBER, RED, -u) : mix(AMBER, GREEN, u);
}

// v2 (monokrom terminal): rød/grøn kun som fortegn med neutral grå midte; "mono" er en ren gråskala til
// størrelser uden fortegn (fx år til afgørelse). divergingRgb ovenfor er bevaret uændret.
const V2_RED: RGB = [248, 113, 113];
const V2_MID: RGB = [92, 92, 99];
const V2_GREEN: RGB = [74, 222, 128];
const V2_LO: RGB = [44, 44, 48];
const V2_HI: RGB = [244, 244, 245];
export type SurfaceRamp = "sign" | "mono";
export function surfaceRgb(t: number, ramp: SurfaceRamp = "sign"): RGB {
  const u = clamp(Number.isFinite(t) ? t : 0, -1, 1);
  if (ramp === "mono") return mix(V2_LO, V2_HI, (u + 1) / 2);
  return u < 0 ? mix(V2_MID, V2_RED, -u) : mix(V2_MID, V2_GREEN, u);
}

export const rgb = (c: RGB, a = 1) => (a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);

/** Lysere/mørkere efter hældningen, så formen kan ses uden lyskilde: k ∈ [-1, 1]. */
export function shade(c: RGB, k: number): RGB {
  const t = clamp(k, -1, 1);
  return t >= 0 ? mix(c, [255, 255, 255], t * 0.35) : mix(c, [0, 0, 0], -t * 0.45);
}

// ── Overflade → tegneelementer ─────────────────────────────────────────────
export interface Grid {
  /** z[j][i]: række j (anden akse), kolonne i (første akse); null = intet tal */
  z: (number | null)[][];
  /** Værdiområdet, der kortlægges til højden [-H/2, H/2] */
  lo: number;
  hi: number;
}

export type Item =
  | { kind: "quad"; pts: P2[]; depth: number; fill: string; stroke: string }
  | { kind: "line"; pts: P2[]; depth: number; color: string; width: number }
  | { kind: "point"; p: P2; depth: number; color: string; label?: string };

export const wx = (i: number, n: number) => (n <= 1 ? 0 : i / (n - 1) - 0.5);
export const wz = (v: number, g: Pick<Grid, "lo" | "hi">) => (g.hi > g.lo ? ((clamp(v, g.lo, g.hi) - g.lo) / (g.hi - g.lo) - 0.5) * H : 0);

export interface BuildOpts {
  /** Farve-t ∈ [-1, 1] for en værdi */
  tone: (v: number) => number;
  /** Farveskala (v2): "sign" = rød/grå/grøn efter fortegn (standard), "mono" = gråskala */
  ramp?: SurfaceRamp;
  /** Tegn et vandret plan ved denne værdi (fx Sharpe 0) */
  plane?: number | null;
  /** Tværsnitslinjer langs første akse ved række j */
  rows?: { j: number; color: string; width?: number }[];
  /** Punkter i verdenskoordinater (værdi i z) */
  points?: { x: number; y: number; v: number; color: string; label?: string }[];
  /** Tværsnitslinjer langs første akse ved en (brøk-)række, fx en kandidats handelsrate */
  rowsAt?: { yw: number; values: number[]; color: string }[];
  gridLines?: boolean;
}

/**
 * Værdier, som ingen firkant dækker (en firkant kræver fire tal): linjestykker langs første akse til nabotallet,
 * og et punkt, hvis der heller ikke er et nabotal. Så forsvinder et rigtigt tal ikke, fordi naborækken mangler.
 */
function uncovered(g: Grid, o: BuildOpts, P: (i: number, j: number, v: number) => P2): Item[] {
  const at = (i: number, j: number): number | null => g.z[j]?.[i] ?? null;
  const quad = (i: number, j: number) => at(i, j) !== null && at(i + 1, j) !== null && at(i + 1, j + 1) !== null && at(i, j + 1) !== null;
  const covered = (i: number, j: number) => quad(i - 1, j - 1) || quad(i, j - 1) || quad(i - 1, j) || quad(i, j);
  const color = (v: number) => rgb(surfaceRgb(o.tone(v), o.ramp));
  const out: Item[] = [];
  g.z.forEach((row, j) => {
    row.forEach((v, i) => {
      if (v === null) return;
      const next = at(i + 1, j);
      const open = !covered(i, j);
      if (next !== null && (open || !covered(i + 1, j))) {
        const pts = [P(i, j, v), P(i + 1, j, next)];
        out.push({ kind: "line", pts, depth: Math.max(pts[0].depth, pts[1].depth) + 1e-3, color: color((v + next) / 2), width: 2 });
      } else if (open && next === null && at(i - 1, j) === null) {
        const p = P(i, j, v);
        out.push({ kind: "point", p, depth: p.depth + 1e-3, color: color(v) });
      }
    });
  });
  return out;
}

/** Alle firkanter, planet, linjer og punkter, sorteret bagfra og frem (painter's algorithm). */
export function buildItems(g: Grid, c: Cam, w: number, h: number, o: BuildOpts): Item[] {
  const ny = g.z.length;
  const nx = ny ? g.z[0].length : 0;
  const items: Item[] = [];
  const fit = fitView(c, w, h);
  const P = (i: number, j: number, v: number) => project(wx(i, nx), wx(j, ny), wz(v, g), c, w, h, fit);
  const span = g.hi - g.lo || 1;
  for (let j = 0; j + 1 < ny; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = g.z[j][i];
      const b = g.z[j][i + 1];
      const d = g.z[j + 1][i + 1];
      const e = g.z[j + 1][i];
      if (a === null || b === null || d === null || e === null) continue;
      const pts = [P(i, j, a), P(i + 1, j, b), P(i + 1, j + 1, d), P(i, j + 1, e)];
      const v = (a + b + d + e) / 4;
      // Hældning langs første akse giver lys/skygge, så relieffet kan ses
      const slope = ((b + d - a - e) / 2 / span) * 4;
      const col = shade(surfaceRgb(o.tone(v), o.ramp), slope);
      items.push({
        kind: "quad",
        pts,
        depth: (pts[0].depth + pts[1].depth + pts[2].depth + pts[3].depth) / 4,
        fill: rgb(col),
        stroke: o.gridLines === false ? rgb(col) : "rgba(0,0,0,0.35)",
      });
    }
  items.push(...uncovered(g, o, P));
  if (o.plane !== undefined && o.plane !== null && o.plane > g.lo && o.plane < g.hi && nx > 1 && ny > 1) {
    // Planet deles i samme celler som overfladen, så sorteringen virker lokalt
    const step = Math.max(1, Math.round(nx / 24));
    const stepY = Math.max(1, Math.round(ny / 24));
    for (let j = 0; j + 1 < ny; j += stepY)
      for (let i = 0; i + 1 < nx; i += step) {
        const i2 = Math.min(nx - 1, i + step);
        const j2 = Math.min(ny - 1, j + stepY);
        const pts = [P(i, j, o.plane), P(i2, j, o.plane), P(i2, j2, o.plane), P(i, j2, o.plane)];
        items.push({
          kind: "quad",
          pts,
          depth: (pts[0].depth + pts[1].depth + pts[2].depth + pts[3].depth) / 4 - 1e-4,
          fill: "rgba(201,212,232,0.10)",
          stroke: "rgba(201,212,232,0.18)",
        });
      }
  }
  for (const r of o.rows ?? []) {
    if (r.j < 0 || r.j >= ny) continue;
    for (let i = 0; i + 1 < nx; i++) {
      const a = g.z[r.j][i];
      const b = g.z[r.j][i + 1];
      if (a === null || b === null) continue;
      const pts = [P(i, r.j, a), P(i + 1, r.j, b)];
      items.push({ kind: "line", pts, depth: Math.max(pts[0].depth, pts[1].depth) + 2e-3, color: r.color, width: r.width ?? 2 });
    }
  }
  for (const r of o.rowsAt ?? []) {
    const n = r.values.length;
    for (let i = 0; i + 1 < n; i++) {
      const pts = [project(wx(i, n), r.yw, wz(r.values[i], g), c, w, h, fit), project(wx(i + 1, n), r.yw, wz(r.values[i + 1], g), c, w, h, fit)];
      items.push({ kind: "line", pts, depth: Math.max(pts[0].depth, pts[1].depth) + 2e-3, color: r.color, width: 2 });
    }
  }
  for (const p of o.points ?? []) {
    const q = project(p.x, p.y, wz(p.v, g), c, w, h, fit);
    items.push({ kind: "point", p: q, depth: q.depth + 4e-3, color: p.color, label: p.label });
  }
  return items.sort((a, b) => a.depth - b.depth);
}

/** De to bagvægge (den af hver akse, der ligger længst væk) og gulvet: hjørner til gitterlinjer. */
export function backWalls(c: Cam): { xWall: number; yWall: number } {
  const dx = (x: number) => project(x, 0, 0, c, 1, 1).depth;
  const dy = (y: number) => project(0, y, 0, c, 1, 1).depth;
  return { xWall: dx(-0.5) < dx(0.5) ? -0.5 : 0.5, yWall: dy(-0.5) < dy(0.5) ? -0.5 : 0.5 };
}

/** Pæne aksetal mellem lo og hi (cirka n stk). */
export function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, n);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const count = (s: number) => Math.floor(hi / s + 1e-9) - Math.ceil(lo / s - 1e-9) + 1;
  // Det pæne trin, der giver tættest på n + 1 tal (ved lighed det fineste)
  const step = [0.5, 1, 2, 2.5, 5, 10]
    .map((k) => k * mag)
    .reduce((best, s) => (Math.abs(count(s) - (n + 1)) < Math.abs(count(best) - (n + 1)) ? s : best));
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toFixed(10));
  return out;
}

/** Nærmeste gitterpunkt til skærmpunktet (inden for maxPx), til mus/"Track". */
export function pick(pts: { p: P2; i: number; j: number }[], x: number, y: number, maxPx = 16): { i: number; j: number } | null {
  let best: { i: number; j: number } | null = null;
  let bd = maxPx * maxPx;
  let bz = -Infinity;
  for (const q of pts) {
    const d = (q.p.x - x) ** 2 + (q.p.y - y) ** 2;
    // Ved næsten samme afstand vinder punktet tættest på kameraet
    if (d < bd - 4 || (d <= bd + 4 && q.p.depth > bz && d <= maxPx * maxPx)) {
      bd = Math.min(bd, d);
      bz = q.p.depth;
      best = { i: q.i, j: q.j };
    }
  }
  return best;
}

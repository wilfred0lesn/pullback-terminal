// Velkomstens tegning: tyve plader i dybden, sorteret efter trend. Ved afgang vender dagens plade sig og bliver til kurstegningen.
// Tegnes på et lærred, fordi alt flytter sig i hver ramme.
import { bodyWidth, clamp, mix, snap } from "@/lib/drawing";
import type { TradeCase } from "@/lib/tradeCase";
import type { Plan } from "./plan";

export interface Plate {
  sym: string;
  /** Lukkekurserne, der er tegnet på pladen. Tom: kun omridset. */
  closes: number[];
  /** Dagens trin: pladen er løftet og har nummer og tekst */
  step: { n: number; text: string } | null;
  /** Kurstegningens mål, når pladen viser kurslys */
  plan: Plan | null;
  c: TradeCase | null;
}

type Pt = [number, number];
const WHITE = "#f4f4f4";
const TXT = "#b4b4b4";
const DIM = "#969696";
const EDGE = "#5c5c5c";
const BG = "#060606";
const DASH = [5, 4];
const CENTRE = [9, 3, 2, 3];

const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const out = (t: number) => 1 - (1 - t) ** 3;
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Pladernes plads på skærmen */
function room(W: number, H: number) {
  const sm = W < 900;
  return sm
    ? { sm, kx: (W - 110) / 19, ux: 74, uy: 34, hh: 150, ky: -5, ox: 14, oy: H * 0.54, lift: 110 }
    : { sm, kx: (W * 0.815 - 114) / 19, ux: W * 0.125, uy: H * 0.085, hh: H * 0.215, ky: -H * 0.0125, ox: W * 0.06, oy: H * (H < 800 ? 0.545 : 0.585), lift: H * 0.15 };
}

export function drawPlates(
  c: CanvasRenderingContext2D,
  o: {
    W: number;
    H: number;
    font: string;
    plates: Plate[];
    /** Fremkomst 0–1 */
    p: number;
    /** Afgang 0–1 */
    leave: number;
    /** Pladen, der bliver til kurstegningen, og hvor tegningen står */
    sel: string | null;
    at: { x: number; y: number };
    axis?: [string, string, string];
  },
) {
  const { W, H, plates, p, leave } = o;
  const { sm, kx, ux, uy, hh, ky, ox, oy, lift } = room(W, H);
  const n = plates.length;
  const e = inOut(leave);
  const left = 1 - seg(leave, 0, 0.2);
  const pL = inOut(seg(p, 0.4, 0.8));
  const pT = seg(p, 0.75, 1);

  const path = (pts: Pt[], x: { stroke?: string; fill?: string; dash?: number[]; w?: number; close?: boolean }) => {
    if (pts.length < 2) return;
    c.beginPath();
    pts.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b)));
    if (x.close) c.closePath();
    if (x.fill) {
      c.fillStyle = x.fill;
      c.fill();
    }
    if (!x.stroke) return;
    c.setLineDash(x.dash ?? []);
    c.lineWidth = x.w ?? 1;
    c.strokeStyle = x.stroke;
    c.stroke();
    c.setLineDash([]);
  };
  const text = (s: string, x: number, y: number, k: { size?: number; tone?: string; align?: CanvasTextAlign; clear?: boolean } = {}) => {
    c.font = `400 ${k.size ?? 12}px ${o.font}`;
    c.textAlign = k.align ?? "left";
    c.textBaseline = "middle";
    if (k.clear) {
      const w = c.measureText(s).width;
      c.fillStyle = BG;
      c.fillRect(k.align === "right" ? x - w - 4 : x - 4, y - 9, w + 8, 18);
    }
    c.fillStyle = k.tone ?? TXT;
    c.fillText(s, x, y);
  };
  const fade = (a: number, draw: () => void) => {
    if (a <= 0) return;
    c.save();
    c.globalAlpha *= a;
    draw();
    c.restore();
  };

  c.clearRect(0, 0, W, H);

  // Aksen under pladerne: rækkefølgen er trend
  if (o.axis && !sm)
    fade(left, () => {
      const [a, m, z] = o.axis!;
      const x0 = ox + ux + 6;
      const y0 = oy + uy + 34;
      const x1 = x0 + kx * (n - 1);
      const y1 = y0 + ky * (n - 1);
      const t = out(seg(p, 0, 0.5));
      path([[x0, y0], [mix(x0, x1, t), mix(y0, y1, t)]], { stroke: EDGE });
      fade(pT, () => {
        const v = Math.atan2(y1 - y0, x1 - x0);
        for (const [x, y, r] of [[x0, y0, v + Math.PI], [x1, y1, v]]) {
          const tip = (l: number, h: number): Pt => [x - l * Math.cos(r) - h * Math.sin(r), y - l * Math.sin(r) + h * Math.cos(r)];
          path([[x, y], tip(9, 2.6), tip(9, -2.6)], { fill: DIM, close: true });
        }
        // Til venstre for pilen, ikke under den: dér står dagens tekst på et lavt vindue
        text(a, x0 - 8, y0, { tone: DIM, align: "right" });
        text(m, (x0 + x1) / 2, (y0 + y1) / 2 + 16, { tone: DIM, align: "center" });
        text(z, x1, y1 + 30, { tone: DIM, align: "right" });
      });
    });

  // Tætte naboer løftes forskudt, så de ikke dækker hinanden
  const up = plates.map((q, k) => (q.step ? k : -1)).filter((k) => k >= 0);
  const height = (k: number) => {
    const next = up[up.indexOf(k) + 1];
    const close = next !== undefined && next - k < 4;
    // På et lavt vindue stopper loftet dem begge. Den forreste holdes lidt lavere, så de to navne ikke står på samme linje.
    return Math.min(lift * (close ? 0.6 : 1.05), oy + ky * k - hh - (sm ? 190 : close ? 84 : 58));
  };
  // Tegn bagfra: den forreste plade er nederst til venstre, og de løftede ligger øverst
  const order = plates.map((_, k) => k).sort((a, b) => Number(!!plates[a].step) - Number(!!plates[b].step) || b - a);
  const me = plates.findIndex((q) => q.sym === o.sel);
  if (leave > 0 && me >= 0) order.push(...order.splice(order.indexOf(me), 1));

  for (const k of order) {
    const q = plates[k];
    const mine = leave > 0 && k === me;
    if (leave > 0 && !mine && left <= 0) continue;
    const t = out(seg(p, ((n - k) / n) * 0.35, ((n - k) / n) * 0.35 + 0.2));
    if (t <= 0) continue;
    const g = q.plan?.g ?? null;
    const [gx0, gx1, gy0, gy1] = g ? [g.x0, g.x1, g.y0, g.y1] : [0, 1, 0, 1];
    const bx = ox + kx * k;
    const foot = oy + ky * k;
    const by = foot - (q.step ? Math.max(0, height(k)) * pL : 0);
    const iso = (x: number, y: number): Pt => {
      const u = (x - gx0) / (gx1 - gx0);
      const v = (gy1 - y) / (gy1 - gy0);
      return [bx + ux * u, by + uy * u - hh * v * t];
    };
    const pr = (x: number, y: number): Pt => {
      const a = iso(x, y);
      return mine && g ? [mix(a[0], o.at.x + x, e), mix(a[1], o.at.y + y, e)] : a;
    };
    const alpha = mine ? 1 : left;

    // Fodaftrykket: hvor pladen stod, før den blev løftet
    if (q.step && pL > 0)
      fade(left, () => {
        const f = (u: number, v: number): Pt => [bx + ux * u, foot + uy * u - hh * v];
        for (const u of [0, 1]) path([f(u, 1), iso(u ? gx1 : gx0, gy1)], { stroke: EDGE, dash: CENTRE });
        path([f(0, 0), f(1, 0), f(1, 1), f(0, 1)], { stroke: EDGE, dash: DASH, close: true });
      });

    const frame = [pr(gx0, gy1), pr(gx1, gy1), pr(gx1, gy0), pr(gx0, gy0)];
    fade(alpha, () => path(frame, { fill: BG, close: true }));
    fade(alpha * (mine ? 1 - seg(e, 0.6, 1) : 1), () => path(frame, { stroke: q.step ? WHITE : EDGE, w: q.step ? 1.3 : 1, close: true }));

    fade(alpha, () => {
      if (g && q.plan && (q.step || mine)) candles(q.plan, q.c, pr);
      else if (q.closes.length > 1) {
        const lo = Math.min(...q.closes);
        const hi = Math.max(...q.closes);
        const shown = Math.ceil(q.closes.length * out(seg(p, 0.2 + (k / n) * 0.2, 0.6 + (k / n) * 0.2)));
        path(
          q.closes.slice(0, shown).map((v, i) => iso(gx0 + ((gx1 - gx0) * (i + 1)) / (q.closes.length + 1), gy1 - (gy1 - gy0) * (0.1 + (0.8 * (v - lo)) / (hi - lo || 1)))),
          { stroke: TXT },
        );
      }
    });

    if (sm && !q.step) continue;
    fade(left * (q.step ? pT : seg(p, 0.4, 0.7)), () => {
      if (!sm && q.sym) text(q.sym, bx + ux + 4, foot + uy + 11, { align: "center", tone: q.step ? WHITE : DIM });
      if (!q.step) return;
      const [x, y] = iso(gx0, gy0);
      const cx = x - (sm ? 6 : 14);
      const r = sm ? 10 : 11;
      const first = q.step.n === 1;
      c.beginPath();
      c.arc(cx, y - 4, r, 0, Math.PI * 2);
      c.fillStyle = first ? WHITE : BG;
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = first ? WHITE : DIM;
      c.stroke();
      text(String(q.step.n), cx, y - 3.5, { align: "center", tone: first ? BG : WHITE });
      if (!sm) text(q.step.text, cx - 18, y - 4, { size: 13, align: "right", tone: first ? WHITE : TXT, clear: true });
    });
  }

  function candles(plan: Plan, tc: TradeCase | null, pr: (x: number, y: number) => Pt) {
    const { g, bars } = plan;
    const w = bodyWidth(g.slot);
    const last = g.first + Math.ceil((bars.length - g.first) * seg(p, 0.5, 0.95));
    for (let i = g.first; i < last; i++) {
      const b = bars[i];
      const x = snap(g.X(i));
      const rise = b.c >= b.o;
      const tone = rise ? WHITE : DIM;
      const top = Math.round(g.Y(Math.max(b.o, b.c)));
      const bot = Math.max(top + 1, Math.round(g.Y(Math.min(b.o, b.c))));
      path([pr(x, Math.round(g.Y(b.h))), pr(x, Math.round(g.Y(b.l)))], { stroke: tone });
      // Et fald er hult. Omridset trækkes en halv pixel ind, som i kurstegningen.
      const d = rise ? 0 : 0.5;
      const [l, r] = [x - w / 2 + d, x + w / 2 - d];
      path([pr(l, top + d), pr(r, top + d), pr(r, bot - d), pr(l, bot - d)], { fill: rise ? WHITE : BG, stroke: rise ? undefined : tone, close: true });
    }
    if (!tc?.side || tc.entry == null || tc.stop == null) return;
    const ye = g.Y(tc.entry);
    const ys = g.Y(tc.stop);
    const box = [pr(plan.hx0, ye), pr(plan.hx1, ye), pr(plan.hx1, ys), pr(plan.hx0, ys)];
    fade(pT, () => {
      c.save();
      c.beginPath();
      box.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b)));
      c.closePath();
      c.clip();
      const xs = box.map((q) => q[0]);
      const yy = box.map((q) => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...yy), Math.max(...yy)];
      c.beginPath();
      for (let v = x0 + y0; v < x1 + y1; v += 7) {
        c.moveTo(v - y0, y0);
        c.lineTo(v - y1, y1);
      }
      c.lineWidth = 1;
      c.strokeStyle = TXT;
      c.stroke();
      c.restore();
      // En plan, ingen har handlet på endnu, er stiplet som i kurstegningen
      path(box, { stroke: WHITE, w: 1 + e, dash: tc.kind === "wait" ? DASH : undefined, close: true });
    });
  }
}

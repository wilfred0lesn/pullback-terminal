"use client";

import { useEffect, useRef } from "react";
import { still } from "../timeluck/bits";

/** Sekunder: nålen når bristepunktet, og hvornår det sidste skår er væk */
const BOOM = 2.7;
const END = 4.5;
const MAX = 320;
const A0 = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;
const FULL = Math.PI * 2;
const TICKS = 64;

/** Fart ved tiden t: tre gear med et lille dyk ved hvert skift, så et sidste ryk forbi skalaen */
export function speedAt(t: number): number {
  const legs = [
    [0.15, 0.85, 0, 95],
    [0.95, 1.6, 86, 205],
    [1.7, 2.3, 192, 305],
    [2.36, BOOM, 296, 352],
  ];
  let v = 0;
  for (const [a, b, from, to] of legs) {
    if (t < a) break;
    const k = Math.min(1, (t - a) / (b - a));
    v = from + (to - from) * (1 - (1 - k) ** 2.2);
  }
  return v;
}

interface Shard {
  pts: [number, number][];
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  spin: number;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  c: string;
  w: number;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Skiven deles i ringe og felter med skæve hjørner, der passer sammen som knust glas */
function shatter(R: number): Shard[] {
  const rings = [0, 0.22, 0.5, 0.78, 1.04];
  const n = 13;
  const at = rings.map((r, i) => Array.from({ length: n }, (_, j) => {
    const a = ((j + (i % 2) * 0.5) / n) * FULL + (i ? rnd(-0.13, 0.13) : 0);
    const q = r * R * (i && i < rings.length - 1 ? rnd(0.86, 1.14) : 1);
    return [Math.cos(a) * q, Math.sin(a) * q] as [number, number];
  }));
  const out: Shard[] = [];
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const pts = [at[i][j], at[i + 1][j], at[i + 1][k], at[i][k]];
      const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
      const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
      const a = Math.atan2(cy, cx) + rnd(-0.25, 0.25);
      const v = R * rnd(2.2, 5.4) * (1.25 - i * 0.12);
      out.push({ pts, cx, cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - R * 0.7, spin: rnd(-9, 9) });
    }
  return out;
}
function sparks(R: number, cols: string[]): Spark[] {
  return Array.from({ length: 340 }, () => {
    const a = rnd(0, FULL);
    const v = R * rnd(1.2, 11) ** 1.05;
    const r = R * rnd(0, 0.5);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(0.45, 1.6), c: cols[Math.floor(rnd(0, cols.length))], w: rnd(1, 3.2) };
  });
}
/** Revner fra midten, som vokser de sidste øjeblikke før braget */
function cracks(): [number, number][][] {
  return Array.from({ length: 11 }, (_, i) => {
    let a = (i / 11) * FULL + rnd(-0.2, 0.2);
    const line: [number, number][] = [[0.1 * Math.cos(a), 0.1 * Math.sin(a)]];
    for (let r = 0.24; r < 1; r += rnd(0.1, 0.2)) {
      a += rnd(-0.16, 0.16);
      line.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    return line;
  });
}

/** Speedometeret, der eksploderer, når TURBO tændes. Klik eller en tast springer det over. */
export function TurboIgnition({ gear, onBoom, onDone }: { gear: number; onBoom: () => void; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cb = useRef({ onBoom, onDone });
  useEffect(() => {
    cb.current = { onBoom, onDone };
  });

  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    let boomed = false;
    let over = false;
    const boom = () => {
      if (boomed) return;
      boomed = true;
      cb.current.onBoom();
    };
    const finish = () => {
      if (over) return;
      over = true;
      boom();
      cb.current.onDone();
    };
    // Ingen animation for dem, der har slået bevægelse fra
    if (!c || !g || still()) {
      const t = window.setTimeout(finish, 0);
      return () => window.clearTimeout(t);
    }
    const css = getComputedStyle(c);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const INK = v("--ob-ink");
    const MUTE = v("--ob-mute");
    const LIVE = v("--ob-live");
    const AMBER = v("--ob-amber");
    const BAD = v("--ob-bad");
    const OFF = v("--ob-off");
    const FONT = css.fontFamily;
    const heat = (k: number) => (k > 0.82 ? BAD : k > 0.55 ? AMBER : LIVE);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 0;
    let h = 0;
    let R = 0;
    const size = () => {
      w = c.clientWidth;
      h = c.clientHeight;
      R = Math.min(w * 0.42, h * 0.36, 330);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    };
    size();
    window.addEventListener("resize", size);

    const crack = cracks();
    let bits: Shard[] = [];
    let fire: Spark[] = [];
    let snap: HTMLCanvasElement | null = null;
    const trail: number[] = [];

    const dial = (x: CanvasRenderingContext2D, t: number, speed: number) => {
      const k = speed / MAX;
      const a = A0 + SWEEP * Math.min(1.07, k);
      const col = heat(k);
      // Glød bag skiven
      const glow = x.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.7);
      glow.addColorStop(0, col);
      glow.addColorStop(1, "transparent");
      x.globalAlpha = 0.07 + 0.25 * k ** 3;
      x.fillStyle = glow;
      x.fillRect(-R * 2, -R * 2, R * 4, R * 4);
      x.globalAlpha = 1;
      x.fillStyle = "#050607";
      x.beginPath();
      x.arc(0, 0, R * 1.02, 0, FULL);
      x.fill();
      x.strokeStyle = OFF;
      x.lineWidth = R * 0.012;
      x.stroke();
      // Skalaen er terminalens firkantede segmenter; de tændes, når nålen passerer
      for (let i = 0; i < TICKS; i++) {
        const q = i / (TICKS - 1);
        const on = q <= k;
        x.save();
        x.rotate(A0 + SWEEP * q);
        x.fillStyle = on ? heat(q) : OFF;
        if (on) {
          x.shadowColor = heat(q);
          x.shadowBlur = R * 0.05;
        }
        x.fillRect(R * 0.84, -R * 0.016, R * 0.115, R * 0.032);
        x.restore();
      }
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.font = `500 ${R * 0.085}px ${FONT}`;
      for (let s = 0; s <= MAX; s += 40) {
        const b = A0 + (SWEEP * s) / MAX;
        x.fillStyle = s <= speed ? INK : MUTE;
        x.fillText(String(s), Math.cos(b) * R * 0.7, Math.sin(b) * R * 0.7);
      }
      // Nålens efterglød
      trail.forEach((b, i) => {
        x.save();
        x.rotate(b);
        x.globalAlpha = (0.22 * (i + 1)) / trail.length;
        x.fillStyle = col;
        x.fillRect(R * 0.14, -R * 0.01, R * 0.66, R * 0.02);
        x.restore();
      });
      x.save();
      x.rotate(a);
      x.shadowColor = col;
      x.shadowBlur = R * 0.12;
      x.fillStyle = INK;
      x.beginPath();
      x.moveTo(-R * 0.12, -R * 0.022);
      x.lineTo(R * 0.8, -R * 0.005);
      x.lineTo(R * 0.8, R * 0.005);
      x.lineTo(-R * 0.12, R * 0.022);
      x.fill();
      x.restore();
      x.fillStyle = "#050607";
      x.strokeStyle = col;
      x.lineWidth = R * 0.016;
      x.beginPath();
      x.arc(0, 0, R * 0.075, 0, FULL);
      x.fill();
      x.stroke();
      x.fillStyle = INK;
      x.font = `600 ${R * 0.25}px ${FONT}`;
      x.fillText(String(Math.round(speed)), 0, R * 0.36);
      x.fillStyle = col;
      x.font = `600 ${R * 0.075}px ${FONT}`;
      x.fillText(k > 1 ? "OVERBELASTET" : `TURBO ${gear}X`, 0, R * 0.56);
      // Glasset slår revner
      const broke = Math.max(0, (t - 2.15) / (BOOM - 2.15));
      if (broke > 0) {
        x.strokeStyle = INK;
        x.lineWidth = Math.max(1, R * 0.006);
        x.globalAlpha = 0.85;
        x.beginPath();
        for (const l of crack) {
          const n = Math.max(1, Math.ceil(l.length * broke));
          l.slice(0, n + 1).forEach(([px, py], i) => (i ? x.lineTo(px * R, py * R) : x.moveTo(px * R, py * R)));
        }
        x.stroke();
        x.globalAlpha = 1;
      }
    };

    const t0 = performance.now();
    let was = 0;
    let raf = 0;
    const frame = (ts: number) => {
      const t = Math.max(0, (ts - t0) / 1000);
      const dt = Math.min(0.05, t - was);
      was = t;
      if (t >= END) return finish();
      raf = requestAnimationFrame(frame);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      if (t < BOOM) {
        const speed = speedAt(t) + (t > 0.3 ? Math.sin(t * 90) * 1.6 : 0);
        const k = Math.max(0, speed) / MAX;
        trail.push(A0 + SWEEP * Math.min(1.07, k));
        if (trail.length > 9) trail.shift();
        g.fillStyle = `rgba(0,0,0,${Math.min(0.94, t * 5)})`;
        g.fillRect(0, 0, w, h);
        g.save();
        // Fartstriber ud fra midten
        g.translate(w / 2, h / 2);
        g.strokeStyle = heat(k);
        for (let i = 0; i < 46; i++) {
          const a = i * 2.399;
          const far = ((i * 0.137 + t * (0.5 + 2.2 * k)) % 1) ** 1.6;
          const r = R * 1.15 + far * Math.max(w, h) * 0.7;
          g.globalAlpha = 0.5 * k * far;
          g.lineWidth = 1 + 1.5 * far;
          g.beginPath();
          g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          g.lineTo(Math.cos(a) * (r + R * 0.6 * k * (0.3 + far)), Math.sin(a) * (r + R * 0.6 * k * (0.3 + far)));
          g.stroke();
        }
        g.globalAlpha = 1;
        const shake = R * 0.035 * k ** 4;
        const pop = Math.min(1, t / 0.28);
        const z = (0.72 + 0.28 * (1 - (1 - pop) ** 3)) * (1 + 0.07 * k ** 5);
        g.translate(rnd(-shake, shake), rnd(-shake, shake));
        g.rotate(rnd(-0.012, 0.012) * k ** 4);
        g.scale(z, z);
        g.globalAlpha = 1;
        dial(g, t, Math.max(0, speed));
        g.restore();
        return;
      }

      const e = t - BOOM;
      if (!snap) {
        // Det sidste billede af skiven bliver til skårene
        snap = document.createElement("canvas");
        snap.width = snap.height = Math.ceil(R * 2.2 * dpr);
        const x = snap.getContext("2d")!;
        x.scale(dpr, dpr);
        x.translate(R * 1.1, R * 1.1);
        dial(x, BOOM, 352);
        bits = shatter(R);
        fire = sparks(R, [INK, AMBER, AMBER, BAD, LIVE]);
        boom();
      }
      // Mørket letter, så radaren kommer til syne bag skårene
      g.fillStyle = `rgba(0,0,0,${0.94 * Math.max(0, 1 - e / 1.1) ** 1.5})`;
      g.fillRect(0, 0, w, h);
      g.save();
      const kick = R * 0.12 * Math.exp(-e * 5);
      g.translate(w / 2 + rnd(-kick, kick), h / 2 + rnd(-kick, kick));
      // Ildkuglen
      if (e < 0.75) {
        const q = e / 0.75;
        const r = R * (0.5 + 2.3 * (1 - (1 - q) ** 3));
        const ball = g.createRadialGradient(0, 0, 0, 0, 0, r);
        ball.addColorStop(0, "#fff6e4");
        ball.addColorStop(0.25, AMBER);
        ball.addColorStop(0.6, BAD);
        ball.addColorStop(1, "transparent");
        g.globalAlpha = (1 - q) ** 1.6 * 0.95;
        g.fillStyle = ball;
        g.fillRect(-r, -r, r * 2, r * 2);
      }
      // Trykbølger
      for (const [late, speed, col] of [[0, 5.2, INK], [0.09, 3.6, AMBER]] as const) {
        const q = e - late;
        if (q <= 0 || q > 0.9) continue;
        g.globalAlpha = (1 - q / 0.9) ** 2;
        g.strokeStyle = col;
        g.lineWidth = R * 0.07 * (1 - q / 0.9) + 1;
        g.beginPath();
        g.arc(0, 0, R * (0.4 + speed * q), 0, FULL);
        g.stroke();
      }
      const fade = Math.max(0, 1 - e / 1.5);
      const drag = (1 - Math.exp(-1.5 * e)) / 1.5;
      for (const s of bits) {
        g.save();
        g.globalAlpha = Math.min(1, fade * 1.8);
        g.translate(s.cx + s.vx * drag, s.cy + s.vy * drag + R * 1.9 * e * e);
        g.rotate(s.spin * drag);
        // Skårene vender sig i luften
        g.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(s.spin * e * 0.9)));
        g.beginPath();
        s.pts.forEach(([x, y], i) => (i ? g.lineTo(x - s.cx, y - s.cy) : g.moveTo(x - s.cx, y - s.cy)));
        g.closePath();
        g.save();
        g.clip();
        g.drawImage(snap, -R * 1.1 - s.cx, -R * 1.1 - s.cy, R * 2.2, R * 2.2);
        g.restore();
        g.strokeStyle = INK;
        g.lineWidth = 0.8;
        g.stroke();
        g.restore();
      }
      g.globalCompositeOperation = "lighter";
      g.lineCap = "round";
      for (const s of fire) {
        const left = 1 - e / s.life;
        if (left <= 0) continue;
        const slow = Math.exp(-2.6 * dt);
        s.vx *= slow;
        s.vy = s.vy * slow + R * 2.4 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        g.globalAlpha = left;
        g.strokeStyle = s.c;
        g.lineWidth = s.w * left + 0.3;
        g.beginPath();
        g.moveTo(s.x, s.y);
        g.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
        g.stroke();
      }
      g.restore();
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    };
    raf = requestAnimationFrame(frame);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" || ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        finish();
      }
    };
    window.addEventListener("keydown", key);
    c.addEventListener("click", finish);
    // Skjules fanen, stopper browseren animationen; robotterne skal starte alligevel
    const late = window.setTimeout(finish, (END + 1) * 1000);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(late);
      window.removeEventListener("resize", size);
      window.removeEventListener("keydown", key);
      c.removeEventListener("click", finish);
    };
  }, [gear]);

  return <canvas ref={ref} className="cr-boom" aria-hidden />;
}

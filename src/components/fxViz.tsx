"use client";

// HM-UI1 v2: små, lette visualiseringer til FX-terminalen (SVG/CSS + én canvas). Ingen biblioteker.
// Alt her er ren præsentation af tal, som serveren eller snapshottet allerede har leveret: brøkerne nedenfor er kun
// geometri (bredder/vinkler), aldrig en ny beregning af buffer, tabsgrænse eller sandsynlighed.
import { useEffect, useId, useRef } from "react";

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

// ── Ringmåler (tabsrum) ──────────────────────────────────────────────────
/** solid = fast del (fx tilbage selv hvis alle stop rammes), hatch = skraveret del (planlagt stop-risiko). Begge 0–1. */
export function RingGauge(props: { solid: number; hatch: number; size?: number; children?: React.ReactNode; label: string }) {
  const id = useId().replace(/:/g, "");
  const size = props.size ?? 96;
  const sw = 7;
  const r = (size - sw) / 2 - 1;
  const C = 2 * Math.PI * r;
  const s = clamp01(props.solid);
  const h = Math.min(clamp01(props.hatch), 1 - s);
  return (
    <div className="v2-ring" style={{ width: size, height: size }} role="img" aria-label={props.label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <pattern id={`h${id}`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="1.2" height="3" fill="currentColor" />
          </pattern>
        </defs>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`} fill="none" strokeWidth={sw}>
          <circle cx={size / 2} cy={size / 2} r={r} className="v2-ring-track" />
          <circle cx={size / 2} cy={size / 2} r={r} className="v2-ring-solid" strokeDasharray={`${s * C} ${C}`} />
          {h > 0 && (
            <circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#h${id})`} className="v2-ring-hatch" strokeDasharray={`${h * C} ${C}`} strokeDashoffset={-s * C} />
          )}
        </g>
      </svg>
      <div className="v2-ring-c">{props.children}</div>
    </div>
  );
}

// ── Vandret bar: solid (realiseret/tilbage) mod skraveret (planlagt/stop-risiko) ──
export function HatchBar(props: { solid: number; hatch: number; tick?: number | null; label: string; className?: string }) {
  const s = clamp01(props.solid);
  const h = Math.min(clamp01(props.hatch), 1 - s);
  return (
    <span className={`v2-bar ${props.className ?? ""}`} role="img" aria-label={props.label}>
      <i className="v2-bar-s" style={{ width: `${s * 100}%` }} />
      {h > 0 && <i className="v2-bar-h" style={{ left: `${s * 100}%`, width: `${h * 100}%` }} />}
      {props.tick != null && <em style={{ left: `${clamp01(props.tick) * 100}%` }} />}
    </span>
  );
}

/** Interval-bånd 0–100 %: skraveret fra lo til hi, streg ved p. Kun visning af serverens tre tal. */
export function BandBar(props: { p: number; lo: number; hi: number; label: string }) {
  const lo = clamp01(Math.min(props.lo, props.hi));
  const hi = clamp01(Math.max(props.lo, props.hi));
  return (
    <span className="v2-band" role="img" aria-label={props.label}>
      <span className="v2-band-ticks" aria-hidden>
        {[0, 25, 50, 75, 100].map((t) => (
          <i key={t} style={{ left: `${t}%` }} />
        ))}
      </span>
      <i className="v2-band-h" style={{ left: `${lo * 100}%`, width: `${Math.max(0.5, (hi - lo) * 100)}%` }} />
      <em style={{ left: `${clamp01(props.p) * 100}%` }} />
    </span>
  );
}

// ── Tynd linje (sparkline) ───────────────────────────────────────────────
export function Spark(props: { values: number[]; w?: number; h?: number; className?: string }) {
  const w = props.w ?? 64;
  const h = props.h ?? 16;
  const v = props.values.filter(Number.isFinite);
  if (v.length < 2) return <svg className={`v2-spark ${props.className ?? ""}`} width={w} height={h} aria-hidden />;
  const mn = Math.min(...v);
  const mx = Math.max(...v);
  const span = mx - mn || 1;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * (w - 2) + 1).toFixed(1)},${(h - 1 - ((y - mn) / span) * (h - 2)).toFixed(1)}`).join(" ");
  return (
    <svg className={`v2-spark ${props.className ?? ""}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ── Prik-gitter: én kolonne pr. række af niveauer (0…levels) ──────────────
/** cells: antal tændte felter (0…levels) pr. kolonne; hot = kolonnen fremhæves (fx signal i dag). */
export function DotColumn(props: { on: number; levels: number; hot?: boolean }) {
  return (
    <span className={`v2-dots${props.hot ? " hot" : ""}`} aria-hidden>
      {Array.from({ length: props.levels }, (_, i) => (
        <i key={i} className={props.levels - i <= props.on ? "on" : undefined} />
      ))}
    </span>
  );
}

// ── Partikelkugle (canvas 2D) ────────────────────────────────────────────
// Tætheden følger et eksisterende tal (regime-score 0…1 i absolut værdi). Ingen beslutning beregnes her.
// Ydelse: maks. dpr 1.5, maks. 2600 partikler (1200 på smal skærm), pauser når fanen er skjult eller kuglen
// er uden for skærmen, og viser kun ét stillbillede ved prefers-reduced-motion.

interface ParticleStats {
  frames: number;
  samples: number[];
  particles: number;
  dpr: number;
  running: boolean;
  avg: () => number;
  p95: () => number;
  max: () => number;
  reset: () => void;
}
declare global {
  interface Window {
    __particleStats?: ParticleStats;
  }
}

const MAX_N = 2600;
const MAX_N_SMALL = 1200;

export function ParticleSphere(props: { density: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const densRef = useRef(props.density);
  useEffect(() => {
    densRef.current = props.density;
  }, [props.density]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d", { alpha: true });
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Faste punkter (fibonacci-kugle med skal-tykkelse + lidt indre støv); seed er fast, så billedet er stabilt
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const xs = new Float32Array(MAX_N);
    const ys = new Float32Array(MAX_N);
    const zs = new Float32Array(MAX_N);
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < MAX_N; i++) {
      const dust = i % 9 === 0;
      const y = 1 - (i / (MAX_N - 1)) * 2;
      const rr = Math.sqrt(1 - y * y);
      const th = ga * i;
      // Skallen er "bulet" som i referencen: radius varierer lidt med vinklen
      const wob = 1 + 0.06 * Math.sin(th * 3.1 + y * 4) + (rnd() - 0.5) * 0.07;
      const rad = dust ? 0.25 + rnd() * 0.65 : wob;
      xs[i] = Math.cos(th) * rr * rad;
      ys[i] = y * rad;
      zs[i] = Math.sin(th) * rr * rad;
    }
    const BUCKETS = 5;
    const bx: Float32Array[] = Array.from({ length: BUCKETS }, () => new Float32Array(MAX_N * 2));
    const bn = new Int32Array(BUCKETS);

    let w = 0;
    let h = 0;
    let dpr = 1;
    let nMax = MAX_N;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = Math.max(1, Math.round(r.width * dpr));
      h = Math.max(1, Math.round(r.height * dpr));
      cv.width = w;
      cv.height = h;
      nMax = window.innerWidth < 860 ? MAX_N_SMALL : MAX_N;
    };
    resize();

    const samples: number[] = [];
    const stats: ParticleStats = {
      frames: 0,
      samples,
      particles: 0,
      dpr,
      running: false,
      avg: () => (samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0),
      p95: () => {
        if (!samples.length) return 0;
        const s = [...samples].sort((a, b) => a - b);
        return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
      },
      max: () => (samples.length ? Math.max(...samples) : 0),
      reset: () => {
        samples.length = 0;
        stats.frames = 0;
      },
    };
    if (process.env.NODE_ENV !== "production") window.__particleStats = stats;

    const draw = (t: number) => {
      const t0 = performance.now();
      const d = Math.max(0, Math.min(1, Math.abs(densRef.current) || 0));
      const n = Math.round(nMax * (0.3 + 0.7 * d));
      const R = Math.min(w, h) * 0.44;
      const cx = w / 2;
      const cy = h / 2;
      const a = t * 0.00012;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tilt = 0.38;
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      bn.fill(0);
      for (let i = 0; i < n; i++) {
        const x0 = xs[i] * ca + zs[i] * sa;
        const z0 = -xs[i] * sa + zs[i] * ca;
        const y1 = ys[i] * ct - z0 * st;
        const z1 = ys[i] * st + z0 * ct;
        // z1 i [-1.1, 1.1]: forside lysere; snap til hele pixels giver dither-udtrykket
        let b = Math.floor(((z1 + 1.1) / 2.2) * BUCKETS);
        if (b < 0) b = 0;
        else if (b >= BUCKETS) b = BUCKETS - 1;
        const k = bn[b]++ * 2;
        const arr = bx[b];
        arr[k] = Math.round(cx + x0 * R);
        arr[k + 1] = Math.round(cy + y1 * R);
      }
      ctx.clearRect(0, 0, w, h);
      const ps = Math.max(1, Math.round(dpr));
      for (let b = 0; b < BUCKETS; b++) {
        ctx.fillStyle = `rgba(232,234,237,${(0.16 + (b / (BUCKETS - 1)) * 0.84).toFixed(3)})`;
        ctx.beginPath();
        const arr = bx[b];
        for (let k = 0, m = bn[b] * 2; k < m; k += 2) ctx.rect(arr[k], arr[k + 1], ps, ps);
        ctx.fill();
      }
      const dt = performance.now() - t0;
      stats.frames++;
      stats.particles = n;
      stats.dpr = dpr;
      samples.push(dt);
      if (samples.length > 600) samples.shift();
    };

    let raf = 0;
    let visible = true;
    const loop = (t: number) => {
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    const sync = () => {
      const run = visible && !document.hidden && !reduce.matches;
      if (run && !raf) {
        raf = requestAnimationFrame(loop);
      } else if (!run && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      stats.running = run;
      if (!run) draw(4200); // stillbillede (reduceret bevægelse, skjult fane eller uden for skærmen)
    };
    const io = new IntersectionObserver((es) => {
      visible = es.some((e) => e.isIntersecting);
      sync();
    });
    io.observe(cv);
    const ro = new ResizeObserver(() => {
      resize();
      if (!raf) draw(4200);
    });
    ro.observe(cv);
    document.addEventListener("visibilitychange", sync);
    reduce.addEventListener("change", sync);
    sync();
    return () => {
      cancelAnimationFrame(raf);
      raf = 0;
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", sync);
      reduce.removeEventListener("change", sync);
      if (window.__particleStats === stats) delete window.__particleStats;
    };
  }, []);

  return <canvas ref={ref} className={`v2-sphere ${props.className ?? ""}`} aria-hidden />;
}

"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { McResult } from "@/lib/quant/montecarlo";
import type { HistBin, YearRow } from "@/lib/quant/stats";

// Farver læses fra sidens CSS-tokens (HM-UI1 v2: .term.fx2 sætter den monokrome palet; andre sider beholder :root).
// Grøn/rød kun for P/L og retning; amber ikke brugt som pynt. Ingen logik eller data ændres.
const C = {
  bg: "var(--panel)",
  grid: "var(--line)",
  line: "var(--line-2)",
  dim: "var(--dim)",
  faint: "var(--faint)",
  amber: "var(--white)",
  up: "var(--up)",
  dn: "var(--dn)",
  cyan: "var(--dim)",
  violet: "var(--faint)",
  white: "var(--white)",
};

/** Token-værdi som rigtig farve (til canvas og lightweight-charts, der ikke forstår var()). */
export function tokenColor(el: Element | null | undefined, name: string, fallback: string): string {
  if (!el || typeof getComputedStyle === "undefined") return fallback;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}
/** Samme farve med gennemsigtighed (hex eller rgb). */
export function withAlpha(color: string, a: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(color.trim());
  if (rgb) {
    const [r, g, b] = rgb[1].split(/[,\s/]+/).filter(Boolean);
    return `rgba(${r},${g},${b},${a})`;
  }
  return color;
}
/** Den faktiske skrifttype fra next/font (familienavnet er hashet, så det læses fra <body>). */
export function monoFamily(): string {
  if (typeof document === "undefined") return "ui-monospace, Menlo, monospace";
  return getComputedStyle(document.body).fontFamily || "ui-monospace, Menlo, monospace";
}

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Elementets størrelse i CSS-pixels (0 før første måling). */
export function useSize<T extends HTMLElement>(ref: RefObject<T | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useIsoLayout(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((p) => (Math.abs(p.w - r.width) < 0.5 && Math.abs(p.h - r.height) < 0.5 ? p : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

// ── Sparkline ──────────────────────────────────────────────────────────────
export function Spark({ data, w = 86, h = 20, color }: { data: number[]; w?: number; h?: number; color?: string }) {
  if (data.length < 2) return <svg width={w} height={h} aria-hidden />;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 1 - ((v - lo) / span) * (h - 2)).toFixed(1)}`);
  const col = color ?? (data[data.length - 1] >= data[0] ? "var(--long)" : "var(--short)");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden style={{ display: "block" }}>
      <polyline points={pts.join(" ")} fill="none" stroke={col} strokeWidth="1.1" />
    </svg>
  );
}

// ── Kumulativ R-kurve ──────────────────────────────────────────────────────
export function EquityChart({ eq, height = 190 }: { eq: [string, number][]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  const pad = { l: 34, r: 8, t: 8, b: 16 };
  let body = null;
  if (w > 60 && eq.length > 2) {
    const t0 = Date.parse(eq[0][0]);
    const t1 = Date.parse(eq[eq.length - 1][0]);
    let lo = 0;
    let hi = 0;
    for (const [, v] of eq) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const padY = (hi - lo) * 0.08 || 1;
    lo -= padY;
    hi += padY;
    const X = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (w - pad.l - pad.r);
    const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
    let d = `M${X(t0).toFixed(1)},${Y(0).toFixed(1)}`;
    for (const [dt, v] of eq) d += `L${X(Date.parse(dt)).toFixed(1)},${Y(v).toFixed(1)}`;
    const area = `${d}L${X(t1).toFixed(1)},${Y(0).toFixed(1)}Z`;
    const years: number[] = [];
    for (let y = Number(eq[0][0].slice(0, 4)) + 1; y <= Number(eq[eq.length - 1][0].slice(0, 4)); y++) years.push(y);
    const step = Math.max(1, Math.ceil(years.length / Math.max(2, Math.floor(w / 46))));
    const ticks: number[] = [];
    const tStep = (hi - lo) / 4;
    for (let i = 0; i <= 4; i++) ticks.push(lo + i * tStep);
    const last = eq[eq.length - 1][1];
    body = (
      <svg width={w} height={height} role="img" aria-label="Kumulativ R for alle backtestede handler">
        <defs>
          <linearGradient id="eqfill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={C.white} stopOpacity="0.16" />
            <stop offset="1" stopColor={C.white} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke={C.grid} />
            <text x={pad.l - 4} y={Y(v) + 3} textAnchor="end" fill={C.faint} fontSize="9">
              {v.toFixed(0)}R
            </text>
          </g>
        ))}
        {years
          .filter((_, i) => i % step === 0)
          .map((y) => {
            const x = X(Date.UTC(y, 0, 1));
            return (
              <g key={y}>
                <line x1={x} x2={x} y1={pad.t} y2={height - pad.b} stroke={C.grid} />
                <text x={x} y={height - 4} textAnchor="middle" fill={C.faint} fontSize="9">
                  {y}
                </text>
              </g>
            );
          })}
        <line x1={pad.l} x2={w - pad.r} y1={Y(0)} y2={Y(0)} stroke={C.faint} strokeDasharray="3 3" />
        <path d={area} fill="url(#eqfill)" />
        <path d={d} fill="none" stroke={C.amber} strokeWidth="1.3" />
        <circle cx={X(t1)} cy={Y(last)} r="2.5" fill={last >= 0 ? C.up : C.dn} />
      </svg>
    );
  }
  return (
    <div ref={ref} style={{ height }}>
      {body}
    </div>
  );
}

// ── Årlig R ────────────────────────────────────────────────────────────────
export function YearBars({ rows, height = 70 }: { rows: YearRow[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  let body = null;
  if (w > 60 && rows.length) {
    const pad = { l: 34, r: 8, t: 6, b: 14 };
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.r)));
    const bw = (w - pad.l - pad.r) / rows.length;
    const mid = pad.t + (height - pad.t - pad.b) / 2;
    const half = (height - pad.t - pad.b) / 2;
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(w / 34))));
    body = (
      <svg width={w} height={height} role="img" aria-label="Samlet R pr. år">
        <line x1={pad.l} x2={w - pad.r} y1={mid} y2={mid} stroke={C.faint} />
        <text x={pad.l - 4} y={pad.t + 7} textAnchor="end" fill={C.faint} fontSize="9">
          +{max.toFixed(0)}R
        </text>
        <text x={pad.l - 4} y={height - pad.b} textAnchor="end" fill={C.faint} fontSize="9">
          -{max.toFixed(0)}R
        </text>
        {rows.map((r, i) => {
          const hh = (Math.abs(r.r) / max) * half;
          return (
            <g key={r.y}>
              <rect
                x={pad.l + i * bw + 1.5}
                y={r.r >= 0 ? mid - hh : mid}
                width={Math.max(1, bw - 3)}
                height={Math.max(0.5, hh)}
                fill={r.r >= 0 ? C.up : C.dn}
                opacity="0.85"
              >
                <title>{`${r.y}: ${r.r >= 0 ? "+" : ""}${r.r.toFixed(1)}R · ${r.n} handler · ${r.winPct.toFixed(0)}% win`}</title>
              </rect>
              {i % every === 0 && (
                <text x={pad.l + i * bw + bw / 2} y={height - 3} textAnchor="middle" fill={C.faint} fontSize="9">
                  {String(r.y).slice(2)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  }
  return (
    <div ref={ref} style={{ height }}>
      {body}
    </div>
  );
}

// ── R-fordeling ────────────────────────────────────────────────────────────
export function RHist({ bins, mean, height = 120 }: { bins: HistBin[]; mean: number; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  let body = null;
  if (w > 60 && bins.length) {
    const pad = { l: 6, r: 6, t: 8, b: 14 };
    const max = Math.max(1, ...bins.map((b) => b.n));
    const lo = bins[0].lo;
    const hi = bins[bins.length - 1].hi;
    const X = (v: number) => pad.l + ((v - lo) / (hi - lo)) * (w - pad.l - pad.r);
    const bw = (w - pad.l - pad.r) / bins.length;
    const H = height - pad.t - pad.b;
    body = (
      <svg width={w} height={height} role="img" aria-label="Fordeling af R-multipler">
        {bins.map((b, i) => {
          const hh = (b.n / max) * H;
          const midv = (b.lo + b.hi) / 2;
          return (
            <rect key={i} x={pad.l + i * bw + 0.5} y={pad.t + H - hh} width={Math.max(1, bw - 1)} height={hh} fill={midv >= 0 ? C.up : C.dn} opacity="0.8">
              <title>{`${b.lo.toFixed(1)}R … ${b.hi.toFixed(1)}R: ${b.n} handler`}</title>
            </rect>
          );
        })}
        <line x1={X(0)} x2={X(0)} y1={pad.t - 4} y2={pad.t + H} stroke={C.faint} />
        {Number.isFinite(mean) && (
          <g>
            <line x1={X(mean)} x2={X(mean)} y1={pad.t - 6} y2={pad.t + H} stroke={C.amber} strokeDasharray="2 2" />
            <text x={X(mean) + 3} y={pad.t + 2} fill={C.amber} fontSize="9">
              E[R]
            </text>
          </g>
        )}
        {[-1, 0, 1].map((v) => (
          <text key={v} x={X(v)} y={height - 3} textAnchor="middle" fill={C.faint} fontSize="9">
            {v > 0 ? "+" : ""}
            {v}R
          </text>
        ))}
      </svg>
    );
  }
  return (
    <div ref={ref} style={{ height }}>
      {body}
    </div>
  );
}

// ── Varighed (bars i handlen) ──────────────────────────────────────────────
export function HoldBars({ hold, height = 64 }: { hold: number[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  let body = null;
  const vals = hold.slice(1);
  if (w > 60 && vals.length) {
    const pad = { l: 6, r: 6, t: 4, b: 13 };
    const max = Math.max(1, ...vals);
    const bw = (w - pad.l - pad.r) / vals.length;
    const H = height - pad.t - pad.b;
    body = (
      <svg width={w} height={height} role="img" aria-label="Antal dage i handlen">
        {vals.map((n, i) => {
          const hh = (n / max) * H;
          return (
            <g key={i}>
              <rect x={pad.l + i * bw + 1} y={pad.t + H - hh} width={Math.max(1, bw - 2)} height={hh} fill={C.cyan} opacity="0.75">
                <title>{`${i + 1} dage: ${n} handler`}</title>
              </rect>
              <text x={pad.l + i * bw + bw / 2} y={height - 3} textAnchor="middle" fill={C.faint} fontSize="9">
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }
  return (
    <div ref={ref} style={{ height }}>
      {body}
    </div>
  );
}

// ── Monte Carlo-vifte med slutfordeling ────────────────────────────────────
export function FanChart({ mc, balance, tradesPerYear }: { mc: McResult; balance: number; tradesPerYear: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { w, h } = useSize(wrap);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || w < 80 || h < 80) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.font = `10px ${monoFamily()}`;
    // Tokens fra den side, diagrammet står på
    const T = (name: string, fb: string) => tokenColor(cv, name, fb);
    const tUp = T("--up", "#a9c46c");
    const tDn = T("--dn", "#e5604f");
    const tWhite = T("--white", "#e8eaed");
    const tDim = T("--dim", "#8a919c");
    const tFaint = T("--faint", "#7d8590");
    const tLine = T("--line", "#1e2228");
    const tLine2 = T("--line-2", "#343a43");

    const H = mc.horizon;
    if (!mc.bands.length) {
      g.fillStyle = tDim;
      g.fillText("For få handler til simulering", 12, 20);
      return;
    }
    const pad = { l: 46, r: 6, t: 10, b: 18 };
    const histW = Math.min(120, Math.max(60, w * 0.18));
    const x0 = pad.l;
    const x1 = w - pad.r - histW - 8;
    const y0 = pad.t;
    const y1 = h - pad.b;
    // Funded-konti simuleres med et uopnåeligt target: skalér efter fordelingen i stedet
    const hasTarget = mc.passLevel < mc.hardFloor * 1000;
    let top = mc.passLevel;
    if (!hasTarget) {
      top = Math.max(balance * 1.02, mc.hardFloor * 1.12);
      for (const b of mc.bands) if (b[4] > top) top = b[4];
    }
    const lo = mc.hardFloor - (top - mc.hardFloor) * 0.04;
    const hi = top + (top - mc.hardFloor) * 0.05;
    const X = (s: number) => x0 + (s / H) * (x1 - x0);
    const Y = (v: number) => y0 + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (y1 - y0);

    // Gitter
    g.strokeStyle = tLine;
    g.lineWidth = 1;
    g.fillStyle = tFaint;
    g.textAlign = "right";
    const step = (top - mc.hardFloor) / 6;
    for (let v = mc.hardFloor; v <= top + 1; v += step) {
      g.beginPath();
      g.moveTo(x0, Math.round(Y(v)) + 0.5);
      g.lineTo(x1, Math.round(Y(v)) + 0.5);
      g.stroke();
      g.fillText(`$${Math.round(v).toLocaleString("en-US")}`, x0 - 4, Y(v) + 3);
    }
    g.textAlign = "center";
    const months = [3, 6, 12, 18, 24, 36, 48, 60];
    for (const m of months) {
      const s = (m / 12) * tradesPerYear;
      if (s > H) break;
      g.beginPath();
      g.moveTo(Math.round(X(s)) + 0.5, y0);
      g.lineTo(Math.round(X(s)) + 0.5, y1);
      g.stroke();
      g.fillText(m < 12 ? `${m} md` : `${m / 12} år`, X(s), h - 5);
    }

    // Stier
    g.lineWidth = 1;
    for (const p of mc.paths) {
      g.strokeStyle = p.end === 1 ? withAlpha(tUp, 0.3) : p.end === -1 ? withAlpha(tDn, 0.26) : withAlpha(tFaint, 0.22);
      g.beginPath();
      let prev = NaN;
      for (let s = 0; s <= H; s++) {
        const v = p.v[s];
        if (s === 0) g.moveTo(X(0), Y(v));
        else {
          g.lineTo(X(s), Y(v));
          // stop når stien er absorberet (pass / død)
          if (p.end !== 0 && v === prev && s > 1 && p.v[Math.min(H, s + 1)] === v) break;
        }
        prev = v;
      }
      g.stroke();
    }

    // Kvantilbånd
    const band = (a: number, b: number, fill: string) => {
      g.beginPath();
      for (let s = 0; s <= H; s++) g.lineTo(X(s), Y(mc.bands[s][a]));
      for (let s = H; s >= 0; s--) g.lineTo(X(s), Y(mc.bands[s][b]));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    band(0, 4, withAlpha(tWhite, 0.05));
    band(1, 3, withAlpha(tWhite, 0.1));
    g.strokeStyle = tWhite;
    g.lineWidth = 1.4;
    g.beginPath();
    for (let s = 0; s <= H; s++) g.lineTo(X(s), Y(mc.bands[s][2]));
    g.stroke();

    // Niveauer
    const level = (v: number, col: string, label: string, dash: number[]) => {
      g.strokeStyle = col;
      g.setLineDash(dash);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x0, Math.round(Y(v)) + 0.5);
      g.lineTo(x1, Math.round(Y(v)) + 0.5);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = col;
      g.textAlign = "left";
      g.fillText(label, x0 + 4, Y(v) - 3);
    };
    if (hasTarget) level(mc.passLevel, tUp, "TARGET", [4, 3]);
    level(mc.softFloor, tDn, "GULV + MARGIN", [4, 3]);
    level(balance, tWhite, `NU $${Math.round(balance).toLocaleString("en-US")}`, [1, 3]);

    // Slutfordeling
    const hx0 = x1 + 8;
    const hx1 = w - pad.r;
    const nb = 28;
    const counts = new Array(nb).fill(0) as number[];
    for (const f of mc.finals) {
      const k = Math.min(nb - 1, Math.max(0, Math.floor(((Math.min(hi, Math.max(lo, f)) - lo) / (hi - lo)) * nb)));
      counts[k]++;
    }
    const cmax = Math.max(1, ...counts);
    const bh = (y1 - y0) / nb;
    for (let k = 0; k < nb; k++) {
      const vMid = lo + ((k + 0.5) / nb) * (hi - lo);
      // Kvadratrods-skala: ellers skjuler den store søjle ved gulvet resten af fordelingen
      const len = Math.sqrt(counts[k] / cmax) * (hx1 - hx0);
      g.fillStyle = vMid >= (hasTarget ? mc.passLevel : balance) ? withAlpha(tUp, 0.85) : vMid <= mc.softFloor + 30 ? withAlpha(tDn, 0.85) : withAlpha(tDim, 0.75);
      g.fillRect(hx0, y1 - (k + 1) * bh + 0.5, Math.max(counts[k] ? 1 : 0, len), Math.max(1, bh - 1));
    }
    g.strokeStyle = tLine2;
    g.beginPath();
    g.moveTo(hx0 - 0.5, y0);
    g.lineTo(hx0 - 0.5, y1);
    g.stroke();
    g.fillStyle = tFaint;
    g.textAlign = "center";
    g.fillText("slutbalance", (hx0 + hx1) / 2, h - 5);
  }, [mc, balance, tradesPerYear, w, h]);

  return (
    <div ref={wrap} style={{ position: "relative", width: "100%", height: "100%", minHeight: 240 }}>
      <canvas ref={canvas} className="cv" style={{ position: "absolute", inset: 0 }} role="img" aria-label="Monte Carlo-simulering af kontoforløb" />
    </div>
  );
}

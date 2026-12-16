"use client";

// LAB · lille diagram med tæt gitter, rød linje og punktmarkører. SPOR viser et trådkors med værdierne under
// musen (eller fingeren); NOTÉR skriver første, sidste, mindste og største værdi på kurven.

import { useEffect, useMemo, useRef, useState } from "react";
import { cls, isNum } from "@/lib/format";
import { niceTicks } from "./surface/project";

export type MiniColor = "red" | "blue" | "amber" | "green" | "dim";

// v2 (monokrom): nøglerne er bevaret, men "red" er nu hovedserien i hvid; de andre er grå toner.
const COL: Record<MiniColor, string> = {
  red: "#f4f4f5",
  blue: "#a8a8ae",
  amber: "#d4d4d8",
  green: "#8c8c93",
  dim: "#8c8c93",
};

export interface MiniSeries {
  name: string;
  v: (number | null)[];
  color?: MiniColor;
  markers?: boolean;
  dashed?: boolean;
}

export interface MiniChartProps {
  title: string;
  x: string[];
  series: MiniSeries[];
  refs?: { y: number; label: string }[];
  /** Lodrette mærker; side "left" skriver teksten til venstre for stregen (fx nær højre kant) */
  xMarks?: { i: number; label: string; side?: "left" | "right" }[];
  /** Lodret logaritmisk akse (kun positive værdier) */
  yLog?: boolean;
  fmt: (v: number) => string;
  height?: number;
  empty?: string;
  /** Ekstern markering (fx musen over 3D-overfladen) */
  cursor?: number | null;
}

const PAD = { l: 44, r: 10, t: 10, b: 20 };

export function MiniChart(p: MiniChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [track, setTrack] = useState(true);
  const [notes, setNotes] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const h = p.height ?? 170;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = p.x.length;
  const T = (v: number) => (p.yLog ? Math.log10(Math.max(v, 1e-9)) : v);
  const [lo, hi] = useMemo(() => {
    const vals = p.series.flatMap((s) => s.v.filter(isNum)).concat((p.refs ?? []).map((r) => r.y));
    const t = vals.filter((v) => !p.yLog || v > 0).map((v) => (p.yLog ? Math.log10(v) : v));
    if (!t.length) return [0, 1];
    let a = Math.min(...t);
    let b = Math.max(...t);
    if (a === b) {
      a -= 1;
      b += 1;
    }
    const pad = (b - a) * 0.08;
    return [a - pad, b + pad];
  }, [p.series, p.refs, p.yLog]);
  const has = p.series.some((s) => s.v.some(isNum));
  const X = (i: number) => PAD.l + (n <= 1 ? 0 : (i / (n - 1)) * (w - PAD.l - PAD.r));
  const Y = (v: number) => PAD.t + (1 - (T(v) - lo) / (hi - lo)) * (h - PAD.t - PAD.b);
  const yTicks = p.yLog
    ? Array.from({ length: Math.floor(hi) - Math.ceil(lo) + 1 }, (_, k) => 10 ** (Math.ceil(lo) + k))
    : niceTicks(lo, hi, 6);
  const xStep = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - PAD.l) / 18))));
  const xLabelStep = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - PAD.l) / 64))));
  const cur = at ?? p.cursor ?? null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!track || n < 1) return;
    const r = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - r.left - PAD.l) / Math.max(1, w - PAD.l - PAD.r);
    setAt(Math.max(0, Math.min(n - 1, Math.round(fx * (n - 1)))));
  };

  const path = (v: (number | null)[]) => {
    let d = "";
    let pen = false;
    v.forEach((x, i) => {
      if (!isNum(x) || (p.yLog && x <= 0)) return void (pen = false);
      d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(x).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const first = p.series[0];
  const ann = (() => {
    if (!notes || !first) return [];
    const idx = first.v.map((v, i) => [v, i] as const).filter(([v]) => isNum(v)) as [number, number][];
    if (!idx.length) return [];
    const min = idx.reduce((a, b) => (b[0] < a[0] ? b : a));
    const max = idx.reduce((a, b) => (b[0] > a[0] ? b : a));
    const pts = [idx[0], idx[idx.length - 1], min, max];
    return [...new Map(pts.map((q) => [q[1], q])).values()];
  })();

  return (
    <section className="lab-mini">
      <header className="lab-mini-h">
        <span className="t">{p.title}</span>
        <span className="sp" />
        <button className={cls("lab-tb", track && "on")} aria-pressed={track} onClick={() => (setTrack((t) => !t), setAt(null))}>
          SPOR
        </button>
        <button className={cls("lab-tb", notes && "on")} aria-pressed={notes} onClick={() => setNotes((t) => !t)}>
          NOTÉR
        </button>
      </header>
      <div ref={ref} className="lab-mini-b" style={{ height: h }}>
        {!has ? (
          <div className="lab-mini-empty dim">{p.empty ?? "Ingen data endnu."}</div>
        ) : (
          w > 60 && (
            <svg
              width={w}
              height={h}
              role="img"
              aria-label={`${p.title}: ${p.series.map((s) => s.name).join(", ")}`}
              onPointerMove={onMove}
              onPointerLeave={() => setAt(null)}
              style={{ touchAction: "pan-y" }}
            >
              {/* Tæt gitter */}
              {Array.from({ length: Math.ceil(n / xStep) }, (_, k) => k * xStep).map((i) => (
                <line key={`v${i}`} x1={X(i)} x2={X(i)} y1={PAD.t} y2={h - PAD.b} className="lab-g1" />
              ))}
              {yTicks.map((v) => (
                <g key={`h${v}`}>
                  <line x1={PAD.l} x2={w - PAD.r} y1={Y(v)} y2={Y(v)} className="lab-g2" />
                  <text x={PAD.l - 4} y={Y(v) + 3} textAnchor="end" className="lab-ax">
                    {p.fmt(v)}
                  </text>
                </g>
              ))}
              {p.x.map((l, i) =>
                i % xLabelStep === 0 ? (
                  <text key={`x${i}`} x={X(i)} y={h - 5} textAnchor="middle" className="lab-ax">
                    {l}
                  </text>
                ) : null,
              )}
              {(p.refs ?? []).map((r) => (
                <g key={r.label}>
                  <line x1={PAD.l} x2={w - PAD.r} y1={Y(r.y)} y2={Y(r.y)} className="lab-ref" />
                  <text x={w - PAD.r - 2} y={Y(r.y) - 3} textAnchor="end" className="lab-ax">
                    {r.label}
                  </text>
                </g>
              ))}
              {(p.xMarks ?? []).map((m) => (
                <g key={m.label}>
                  <line x1={X(m.i)} x2={X(m.i)} y1={PAD.t} y2={h - PAD.b} className="lab-xmark" />
                  <text x={m.side === "left" ? X(m.i) - 3 : X(m.i) + 3} y={PAD.t + 9} textAnchor={m.side === "left" ? "end" : "start"} className="lab-ax lab-xmark-t">
                    {m.label}
                  </text>
                </g>
              ))}
              {p.series.map((s) => (
                <g key={s.name}>
                  <path d={path(s.v)} fill="none" stroke={COL[s.color ?? "red"]} strokeWidth="1.4" strokeDasharray={s.dashed ? "4 3" : undefined} />
                  {s.markers !== false &&
                    s.v.map((v, i) =>
                      isNum(v) && (!p.yLog || v > 0) && (n <= 40 || i % Math.ceil(n / 40) === 0) ? (
                        <circle key={i} cx={X(i)} cy={Y(v)} r="2.2" fill={COL[s.color ?? "red"]} />
                      ) : null,
                    )}
                </g>
              ))}
              {ann.map(([v, i]) => (
                <text key={`a${i}`} x={X(i)} y={Y(v) - 6} textAnchor="middle" className="lab-ann">
                  {p.fmt(v)}
                </text>
              ))}
              {cur !== null && cur >= 0 && cur < n && (
                <g>
                  <line x1={X(cur)} x2={X(cur)} y1={PAD.t} y2={h - PAD.b} className="lab-cross" />
                  {p.series.map((s) => {
                    const v = s.v[cur];
                    return isNum(v) && (!p.yLog || v > 0) ? <circle key={s.name} cx={X(cur)} cy={Y(v)} r="3.5" fill="none" stroke={COL[s.color ?? "red"]} strokeWidth="1.5" /> : null;
                  })}
                </g>
              )}
            </svg>
          )
        )}
        {has && cur !== null && cur >= 0 && cur < n && (
          <div className="lab-mini-val" role="status">
            <b>{p.x[cur]}</b>
            {p.series.map((s) => (
              <span key={s.name}>
                <i style={{ background: s.dashed ? `repeating-linear-gradient(90deg, ${COL[s.color ?? "red"]} 0 4px, transparent 4px 7px)` : COL[s.color ?? "red"] }} />
                {s.name}: {isNum(s.v[cur]) ? p.fmt(s.v[cur] as number) : "–"}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

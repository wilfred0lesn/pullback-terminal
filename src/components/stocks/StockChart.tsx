"use client";

// Én aktie som tegning: kurslys, 50- og 200-dages snit, volumen og ét mål for hele perioden.
// Træk vandret for at se ældre dage. Piletasterne flytter aflæsningen.
import { useId, useMemo, useRef, useState } from "react";
import { bodyWidth, chartGeo, clamp, linePath, months, scale, sma, textWidth } from "@/lib/drawing";
import type { EqBar } from "@/lib/equity/types";
import { cls, dayYear, dk } from "@/lib/format";
import { Candles, CentreLine, Crosshair, DimV, Drawing, Line, Path, PriceScale, Text } from "../drawing";
import { pctDa, volDa } from "./tal";

const RANGES: readonly (readonly [string, number])[] = [
  ["3M", 63],
  ["6M", 126],
  ["1Y", 252],
  ["2Y", 504],
  ["All", Infinity],
];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SCALE = 86;

export function StockChart({ sym, bars }: { sym: string; bars: EqBar[] }) {
  const [range, setRange] = useState(126);
  /** Så mange dage er rullet væk til højre */
  const [back, setBack] = useState(0);
  const [at, setAt] = useState<{ i: number; y: number | null } | null>(null);
  const clip = useId();
  const drag = useRef<{ x: number; back: number } | null>(null);
  const days = Math.min(range, bars.length);
  const off = Math.min(back, bars.length - days);
  const seen = useMemo(() => (off ? bars.slice(0, bars.length - off) : bars), [bars, off]);
  const avg = useMemo(() => {
    const c = bars.map((b) => b.c);
    return { a: sma(c, 50), b: sma(c, 200) };
  }, [bars]);
  const first = seen[seen.length - days];
  const last = seen[seen.length - 1];
  const b = at ? seen[at.i] : null;
  const change = (last.c / first.c - 1) * 100;

  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const slot = (r.width - SCALE - 62) / days;
    const x = e.clientX - r.left;
    if (drag.current && Math.abs(e.clientX - drag.current.x) > 4) {
      setAt(null);
      return setBack(clamp(Math.round(drag.current.back + (e.clientX - drag.current.x) / slot), 0, bars.length - days));
    }
    const i = Math.floor(x / slot) + seen.length - days;
    setAt(i >= seen.length - days && i < seen.length ? { i, y: e.clientY - r.top } : null);
  };
  const key = (e: React.KeyboardEvent) => {
    const i = at?.i ?? seen.length - 1;
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: seen.length - days, End: seen.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to < seen.length - days) setBack(clamp(off + 1, 0, bars.length - days));
    else if (to >= seen.length) setBack(Math.max(0, off - 1));
    setAt({ i: clamp(to, 0, seen.length - 1), y: null });
  };

  return (
    <>
      <div className="scr-bar">
        <span className="seg" role="group" aria-label="Period">
          {RANGES.map(([t, n]) => (
            <button
              key={t}
              type="button"
              className={cls(n === range && "on")}
              aria-pressed={n === range}
              onClick={() => {
                setRange(n);
                setBack(0);
                setAt(null);
              }}
            >
              {t}
            </button>
          ))}
        </span>
        <span className="eq-read">
          {b ? `${dayYear(b.d)}  Open ${dk(b.o, 2)}  High ${dk(b.h, 2)}  Low ${dk(b.l, 2)}  Close ${dk(b.c, 2)}${b.v ? `  Volume ${volDa(b.v)}` : ""}` : `${dayYear(first.d)} to ${dayYear(last.d)}. Drag to see older days`}
        </span>
        {/* Navnene står her og ikke i tegningen, hvor de ville dække kurslys */}
        <span className="eq-keys">
        {(["a", "b"] as const).map((k) => {
          const v = avg[k][at?.i ?? seen.length - 1];
          return v === null || v === undefined ? null : (
            <span key={k} className="eq-key">
              <svg width={20} height={8} aria-hidden>
                <line className={cls("dw-l", k === "a" ? "dw-centre" : "dw-edge pf-other")} x1={0} x2={20} y1={4} y2={4} />
              </svg>
              {k === "a" ? "50-day average" : "200-day average"} {dk(v, 2)}
            </span>
          );
        })}
        </span>
      </div>
      <div className="eq-draw" tabIndex={0} role="group" aria-label={`Prices for ${sym}. Left and right arrow read one day at a time`} onKeyDown={key} onBlur={() => setAt(null)}>
        <Drawing
          label={`${sym} from ${dayYear(first.d)} to ${dayYear(last.d)}: ${dk(first.c, 2)} to ${dk(last.c, 2)}, ${pctDa(change, 1)}`}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, back: off };
            e.currentTarget.setPointerCapture(e.pointerId);
            point(e);
          }}
          onPointerMove={point}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onPointerLeave={() => setAt(null)}
        >
          {({ w, h }) => {
            const hasVol = seen.some((x) => x.v);
            const y1 = h - 24 - (hasVol ? Math.min(70, h * 0.18) : 0);
            const g = chartGeo({ bars: seen, days, ahead: 0, levels: [], x0: 0, x1: w - SCALE, y0: 8, y1, gutter: 62 });
            const pts = (v: (number | null)[]) => v.slice(0, seen.length).flatMap((x, i) => (x !== null && i >= g.first ? [[g.X(i), g.Y(x)] as [number, number]] : []));
            const p50 = pts(avg.a);
            const p200 = pts(avg.b);
            const m = months(seen, g.first).filter((q) => g.count < 300 || q.m % 3 === 0);
            const gap = g.count > 0 ? ((g.x1 - 62) / g.count) * (g.count < 300 ? 21 : 63) : 99;
            const vMax = Math.max(1, ...seen.slice(g.first).map((x) => x.v ?? 0));
            const V = scale(0, vMax, h - 24, y1 + 22);
            const bw = bodyWidth(g.slot);
            let vol = "";
            if (hasVol) for (let i = g.first; i < seen.length; i++) if (seen[i].v) vol += `M${Math.round(g.X(i) - bw / 2)},${h - 24}V${V(seen[i].v ?? 0).toFixed(1)}h${bw}V${h - 24}Z`;
            const xd = g.x1 - 30;
            const dimText = pctDa(change, 1);
            return (
              <>
                <PriceScale geo={g} w={SCALE} tags={[{ v: last.c, text: dk(last.c, 2), now: true }]} format={(v, d) => dk(v, d)} />
                {m.map((q, k) =>
                  gap > 34 || k % 2 === 0 ? (
                    <g key={q.i}>
                      <Line x1={g.X(q.i)} x2={g.X(q.i)} y1={h - 24} y2={h - 19} />
                      <Text x={g.X(q.i)} y={h - 9} anchor="middle" tone="dim">
                        {q.m === 0 ? seen[q.i].d.slice(0, 4) : MON[q.m]}
                      </Text>
                    </g>
                  ) : null,
                )}
                <Line x1={0} x2={g.x1} y1={h - 24} y2={h - 24} />
                {vol && <path className="eq-vol" d={vol} />}
                {hasVol && (
                  <Text x={4} y={y1 + 11} tone="dim">
                    {`Volume, highest ${volDa(vMax)}`}
                  </Text>
                )}
                <Candles bars={seen} geo={g} />
                {/* Et snit uden for kurserne klippes af. Det må ikke ligge som en flad streg i kanten. */}
                <clipPath id={clip}>
                  <rect x={0} y={g.y0} width={g.x1} height={g.y1 - g.y0} />
                </clipPath>
                <g clipPath={`url(#${clip})`}>
                  <CentreLine points={p50} />
                  {p200.length > 1 && <Path d={linePath(p200)} kind="edge" className="pf-other" />}
                </g>
                <Line x1={g.X(g.first)} x2={xd + 6} y1={g.Y(first.c)} y2={g.Y(first.c)} kind="hair" />
                <g key={`${g.first}-${days}`} className="is-new">
                  <DimV x={xd} y1={g.Y(first.c)} y2={g.Y(last.c)} label={dimText} title="From the first to the last close shown" below={g.Y(Math.min(first.c, last.c)) < h * 0.6} />
                </g>
                {at && b && <Crosshair geo={g} x={g.X(at.i)} y={clamp(at.y ?? g.Y(b.c), g.y0, g.y1)} price={dk(at.y === null ? b.c : g.Y.inv(clamp(at.y, g.y0, g.y1)), 2)} day={dayYear(b.d)} w={SCALE} />}
              </>
            );
          }}
        </Drawing>
      </div>
    </>
  );
}

/** Kursens plads mellem årets laveste og højeste. Afstanden til toppen er målt. */
export function Range52({ lo, hi, px, sma }: { lo: number; hi: number; px: number; sma: number | null }) {
  const top = (px / hi - 1) * 100;
  return (
    <Drawing height={74} label={`52 weeks: low ${dk(lo, 2)}, high ${dk(hi, 2)}. The price is ${dk(px, 2)}, ${pctDa(top, 1)} from the high`}>
      {({ w }) => {
        const X = scale(lo, hi, 6, w - 6);
        const x = clamp(X(px), 6, w - 6);
        const y = 34;
        const half = textWidth(dk(px, 2), 13) / 2;
        return (
          <>
            <Text x={clamp(x, half, w - half)} y={10} size={13} anchor="middle" tone="ink">
              {dk(px, 2)}
            </Text>
            <Line x1={6} x2={w - 6} y1={y} y2={y} />
            <Line x1={6} x2={6} y1={y - 7} y2={y + 7} kind="thin" />
            <Line x1={w - 6} x2={w - 6} y1={y - 7} y2={y + 7} kind="thin" />
            {sma !== null && sma > lo && sma < hi && <Line x1={X(sma)} x2={X(sma)} y1={y - 9} y2={y + 9} kind="centre" />}
            <Line x1={x} x2={x} y1={y - 12} y2={y + 12} kind="trade" className="is-thick" />
            <Text x={0} y={y + 20}>
              {dk(lo, 2)}
            </Text>
            <Text x={w / 2} y={y + 20} anchor="middle" tone="ink" italic>
              {`${pctDa(top, 1)} from the high`}
            </Text>
            <Text x={w} y={y + 20} anchor="end">
              {dk(hi, 2)}
            </Text>
          </>
        );
      }}
    </Drawing>
  );
}

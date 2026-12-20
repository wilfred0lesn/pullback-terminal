"use client";

import { useEffect, useRef, useState } from "react";
import { LOOKBACK, type Outcome, type Question, type RelBar } from "@/lib/blind";
import { cls } from "@/lib/format";

/** Plads til fremtiden i højre side. Den er der altid, så bredden ikke røber, hvor længe handlen varede. */
const AHEAD = 13;
const SLOTS = LOOKBACK + AHEAD;

/**
 * Kurven i ATR fra lukkekursen. `f` er vendingen: 1 = som den var, −1 = på hovedet, 0 = fladt imellem.
 * `out` gives kun med, når udfaldet må ses; `shown` er hvor mange dage af det.
 */
export function BlindChart({ q, f, out, shown = 0 }: { q: Question; f: number; out?: Outcome | null; shown?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize([Math.round(e.contentRect.width), Math.round(e.contentRect.height)]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bars: RelBar[] = out ? [...q.bars, ...out.after] : q.bars;
  const ma = q.ma.filter((v) => v !== null);
  const lo = Math.min(q.stop, ...ma, ...bars.map((b) => b[2]));
  const hi = Math.max(q.stop, ...ma, ...bars.map((b) => b[1]));
  // Højden ligger fast, og midten følger vendingen, så kurven foldes om sin egen akse
  const mid = ((lo + hi) / 2) * f;
  const half = ((hi - lo) / 2) * 1.08;
  const cw = w / SLOTS;
  const X = (i: number) => (i + 0.5) * cw;
  const Y = (v: number) => 8 + (1 - (v * f - mid + half) / (2 * half)) * (h - 16);
  const now = X(LOOKBACK - 1) + cw / 2;
  const visible = q.bars.length + Math.min(shown, out?.after.length ?? 0);
  const done = !!out && shown >= out.after.length;
  const bw = Math.max(1, Math.floor(cw * 0.62));
  const side = q.side * (f < 0 ? -1 : 1);

  return (
    <div className="bl-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Kurs de seneste ${LOOKBACK} dage. Signal om at ${side > 0 ? "købe" : "sælge"}.`}>
          <line className="now" x1={now} x2={now} y1={0} y2={h} />
          <line className="close" x1={now} x2={w} y1={Y(0)} y2={Y(0)} />
          <line className="stop" x1={now - cw * 8} x2={w} y1={Y(q.stop)} y2={Y(q.stop)} />
          <path className="ma" d={q.ma.map((v, i) => (v === null ? "" : `${i && q.ma[i - 1] !== null ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`)).join("")} />
          {bars.slice(0, visible).map((b, i) => {
            const top = Math.min(Y(b[0]), Y(b[3]));
            const x = Math.round(X(i));
            return (
              <g key={i} className={(b[3] - b[0]) * f >= 0 ? "u" : "d"}>
                <line x1={x} x2={x} y1={Y(b[1])} y2={Y(b[2])} />
                <rect x={x - bw / 2} y={top} width={bw} height={Math.max(1, Math.abs(Y(b[0]) - Y(b[3])))} />
              </g>
            );
          })}
          <text x={w - 4} y={Y(q.stop) + (Y(q.stop) > Y(0) ? -5 : 13)} textAnchor="end">
            STOP
          </text>
          {!out && (
            <text x={now + 6} y={Y(0) + (Y(q.stop) > Y(0) ? -6 : 14)}>
              NU
            </text>
          )}
          {done && <circle className={cls(out.r > 0 ? "won" : "lost")} cx={X(LOOKBACK - 1 + out.after.length)} cy={Y(out.exit)} r={4.5} />}
        </svg>
      )}
    </div>
  );
}

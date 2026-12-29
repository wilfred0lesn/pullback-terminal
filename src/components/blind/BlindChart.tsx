"use client";

import { LOOKBACK, type Outcome, type Question } from "@/lib/blind";
import { linePath, scale, type ChartGeo, type Ohlc } from "@/lib/drawing";
import { Break, Candles, DimV, Drawing, Hatch, Line, Path, Text } from "../drawing";

/** Plads til fremtiden i højre side. Den er der altid, så bredden ikke røber, hvor længe handlen varede. */
const AHEAD = 13;
const SLOTS = LOOKBACK + AHEAD;

/**
 * Kurven i ATR fra lukkekursen. `f` er vendingen: 1 = som den var, −1 = på hovedet, 0 = fladt imellem.
 * `out` gives kun med, når udfaldet må ses; `shown` er hvor mange dage af det.
 * Tegningen viser hverken par, dato eller kurs. Tabsfeltet er lige bredt og 1 R højt på alle kort.
 */
export function BlindChart({ q, f, out, shown = 0 }: { q: Question; f: number; out?: Outcome | null; shown?: number }) {
  const bars = out ? [...q.bars, ...out.after] : q.bars;
  const ma = q.ma.filter((v) => v !== null);
  const lo = Math.min(q.stop, ...ma, ...bars.map((b) => b[2]));
  const hi = Math.max(q.stop, ...ma, ...bars.map((b) => b[1]));
  // Højden ligger fast, og midten følger vendingen, så kurven foldes om sin egen akse
  const mid = ((lo + hi) / 2) * f;
  const half = ((hi - lo) / 2) * 1.08;
  const visible = q.bars.length + Math.min(shown, out?.after.length ?? 0);
  const done = !!out && shown >= out.after.length;
  const side = q.side * (f < 0 ? -1 : 1);
  const turned: Ohlc[] = bars.slice(0, visible).map(([o, h, l, c]) => ({ d: "", o: o * f, h: Math.max(h * f, l * f), l: Math.min(h * f, l * f), c: c * f }));

  return (
    <Drawing className="bt-chart" label={`Price for the last ${LOOKBACK} days. Signal to ${side > 0 ? "buy" : "sell"}. From the close to the stop is 1 R.`}>
      {({ w, h }) => {
        const [x0, x1, y0, y1] = [w < 600 ? 8 : 14, w - (w < 600 ? 40 : 76), 10, h - 10];
        const slot = (x1 - x0) / SLOTS;
        const X = (i: number) => x0 + (i + 0.5) * slot;
        const Y = scale(mid - half, mid + half, y1, y0);
        const geo: ChartGeo = { x0, x1, y0, y1, slot, first: 0, count: LOOKBACK, X, Y, dayAt: () => null };
        const now = X(LOOKBACK - 1) + slot / 2;
        const [close, stop] = [Y(0), Y(q.stop * f)];
        const [a, b] = [Math.min(close, stop), Math.max(close, stop)];
        const pts = q.ma.flatMap((v, i): [number, number][] => (v === null ? [] : [[X(i), Y(v * f)]]));
        const below = stop > close;
        return (
          <>
            <Hatch x={now} y={a} w={x1 - now} h={b - a} soft={!!out} />
            <Line x1={now} x2={now} y1={a} y2={b} kind="thin" />
            {b - a > 14 && <Break x={x1} y1={a} y2={b} />}
            {pts.length > 1 && <Path d={linePath(pts)} kind="centre" />}
            <Candles bars={turned} geo={geo} />
            <Line x1={now} x2={x1} y1={close} y2={close} kind="trade" />
            <Line x1={now} x2={x1} y1={stop} y2={stop} kind="trade" />
            <Text x={x1 - 6} y={below ? close - 12 : close + 13} anchor="end" tone="ink" clear>Now</Text>
            <Text x={x1 - 6} y={below ? stop + 13 : stop - 12} anchor="end" tone="ink" clear>Stop</Text>
            <DimV x={x1 + (w < 600 ? 20 : 34)} y1={close} y2={stop} label="1 R" />
            {done && out && <circle className={out.r > 0 ? "bt-end is-won" : "bt-end"} cx={X(LOOKBACK - 1 + out.after.length)} cy={Y(out.exit * f)} r={5} />}
          </>
        );
      }}
    </Drawing>
  );
}

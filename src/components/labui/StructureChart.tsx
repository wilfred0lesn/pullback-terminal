"use client";

// Kurslys med zoner og strukturbrud i terminalens egen tegning. Strukturen er kun visning og indgår ikke i C1.

import { useMemo, useState } from "react";
import { chartGeo, months, type Ohlc } from "@/lib/drawing";
import { day, px } from "@/lib/format";
import { structure, type PairView } from "@/lib/labui/model";
import { Candles, Crosshair, Drawing, Line, PriceScale, Text } from "../drawing";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function StructureChart({ p, regimeThr, bars: show = 90 }: { p: PairView; regimeThr: number; bars?: number }) {
  const { s } = p;
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const st = useMemo(() => structure(s.chart), [s.chart]);
  const bars = useMemo(() => {
    const c = s.chart;
    const out: Ohlc[] = c.d.map((d, i) => ({ d, o: c.o[i], h: c.h[i], l: c.l[i], c: c.c[i] }));
    if (s.live && s.live.day > c.d[c.d.length - 1]) out.push({ d: s.live.day, o: s.live.o, h: s.live.h, l: s.live.l, c: s.live.c });
    return out;
  }, [s]);
  // Samme signalgrænse som motoren viser: kun når der er trend
  const trig = s.score === null ? null : s.score > regimeThr ? s.longTrig : s.score < -regimeThr ? s.shortTrig : null;
  return (
    <div
      className="ck-chart"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setAt({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}
      onPointerLeave={() => setAt(null)}
    >
      <Drawing label={`Candles for ${s.sym}, ${show} days. Price ${px(p.price, s.digits)}${trig === null ? "" : `, signal limit ${px(trig, s.digits)}`}.`}>
        {({ w, h }) => {
          const sw = w < 520 ? 74 : 150;
          const geo = chartGeo({ bars, days: show, ahead: 4, levels: [trig], x0: 8, x1: w - sw, y0: 12, y1: h - 24 });
          const { X, Y, x0, x1, y0, y1 } = geo;
          const left = (i: number) => Math.max(x0, X(i));
          const inside = (v: number) => Y(v) > y0 && Y(v) < y1;
          const i = at ? geo.dayAt(at.x) : null;
          return (
            <>
              <PriceScale geo={geo} w={sw} format={px} tags={[{ v: p.price, text: px(p.price, s.digits), name: "Now", now: true }, ...(trig === null ? [] : [{ v: trig, text: px(trig, s.digits), name: "Signal limit" }])]} />
              {st.zones.map((z) => {
                const [a, b] = [Math.max(y0, Y(z.top)), Math.min(y1, Y(z.bottom))];
                if (b <= a) return null;
                return (
                  <g key={z.kind + z.from}>
                    <rect className="dw-band" x={left(z.from)} y={a} width={x1 - left(z.from)} height={Math.max(2, b - a)} />
                    <Text x={x1 - 6} y={z.kind === "demand" ? Math.min(y1 - 8, b + 10) : Math.max(y0 + 8, a - 9)} anchor="end" clear>{z.kind === "demand" ? "Demand" : "Supply"}</Text>
                  </g>
                );
              })}
              <Candles bars={bars} geo={geo} />
              {st.lines.map((l) =>
                X(l.to) > x0 + 30 && inside(l.price) ? (
                  <g key={`${l.kind}${l.from}${l.to}`}>
                    <Line x1={left(l.from)} x2={X(l.to)} y1={Y(l.price)} y2={Y(l.price)} kind="edge" className="is-ink" />
                    <Text x={left(l.from)} y={Y(l.price) - l.dir * 9} tone="ink" clear>{l.kind}</Text>
                  </g>
                ) : null,
              )}
              {trig !== null && <Line x1={x0} x2={x1} y1={Y(trig)} y2={Y(trig)} kind="dash" />}
              <Line x1={x0} x2={x1} y1={y1} y2={y1} />
              {months(bars, geo.first).map((m) => X(m.i) < x1 - 24 && <Text key={m.i} x={X(m.i)} y={y1 + 13} tone="dim">{MON[m.m]}</Text>)}
              {at && i !== null && at.y > y0 && at.y < y1 && <Crosshair geo={geo} x={X(i)} y={at.y} price={px(Y.inv(at.y), s.digits)} day={day(bars[i].d)} w={sw} />}
            </>
          );
        }}
      </Drawing>
    </div>
  );
}

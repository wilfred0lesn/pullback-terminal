"use client";

// Kurser for et par på egne skærme: kurslys, de to snit, modellens grænser og signaler, og afstanden til snittet nedenunder.
import { useMemo, useState } from "react";
import type { EngineParams } from "@/lib/config";
import { bodyWidth, chartGeo, clamp, DAYS, linePath, months, scale, zoomDays, type Ohlc } from "@/lib/drawing";
import { cls, day, px, signed } from "@/lib/format";
import type { SymSnap } from "@/lib/snapshot";
import { Candles, CentreLine, Crosshair, Line, Path, PriceScale, SideMark, Text, useSize } from "./drawing";

interface Props {
  s: SymSnap;
  params: EngineParams;
  /** Brugerens egen åbne position i parret (fra journalen) */
  own?: { entry: number; stop: number; side: number } | null;
}
interface Level {
  v: number;
  name: string;
  kind: "trade" | "dash";
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SCALE_W = 132;

/** Handlens linjer, eller de kurser, hvor modellen gør noget ved næste close */
function levelsOf(s: SymSnap, thr: number, own: Props["own"]): Level[] {
  const out: Level[] = [];
  const add = (v: number | null | undefined, name: string, kind: Level["kind"]) => v != null && Number.isFinite(v) && v > 0 && out.push({ v, name, kind });
  if (own) {
    add(own.entry, "Entry", "trade");
    add(own.stop, "Stop", "trade");
  }
  if (s.pos) {
    if (!own) add(s.stop, "Model stop", "trade");
    add(s.exitTrig, "Exit", "dash");
  } else if (s.score != null) {
    if (s.score > thr) add(s.longTrig, "Buy below", "dash");
    if (s.score < -thr) add(s.shortTrig, "Sell above", "dash");
  }
  return out;
}

export default function PriceChart({ s, params, own }: Props) {
  const [ref, w, h] = useSize();
  const [days, setDays] = useState<number | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number; i: number } | null>(null);
  const ch = s.chart;
  const bars = useMemo<Ohlc[]>(() => {
    const b = ch.d.map((d, i) => ({ d, o: ch.o[i], h: ch.h[i], l: ch.l[i], c: ch.c[i] }));
    // Dagen, der ikke er lukket endnu
    if (s.live && s.live.day > (b[b.length - 1]?.d ?? "")) b.push({ d: s.live.day, o: s.live.o, h: s.live.h, l: s.live.l, c: s.live.c });
    return b;
  }, [ch, s.live]);
  const levels = levelsOf(s, params.regimeThr, own);
  const small = w < 520;
  const scaleW = small ? 74 : SCALE_W;
  const fits = clamp(Math.floor((w - scaleW) / 6), DAYS[0], DAYS[DAYS.length - 1]);
  const shown = days ?? Math.min(fits, bars.length);
  const zh = clamp(h * 0.18, 46, 90);
  const g = w > 0 && h > 0 && bars.length ? chartGeo({ bars, days: shown, ahead: 3, levels: levels.map((l) => l.v), x0: 10, x1: w - scaleW, y0: 26, y1: h - zh - 34 }) : null;
  const n = ch.d.length;
  const i = mouse ? Math.min(mouse.i, n - 1) : n - 1;
  const f = (v: number) => px(v, s.digits);
  const last = bars[bars.length - 1];

  const label = `${s.sym}, ${shown} days, latest price ${last ? f(last.c) : "missing"}. ${levels.map((l) => `${l.name} ${f(l.v)}`).join(", ")}. Distance to the average ${signed(s.z, 2)} ATR.`;
  return (
    <div
      ref={ref}
      className="tg-draw is-plain"
      style={{ position: "absolute", inset: 0 }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const k = g && y >= g.y0 && y <= g.y1 ? g.dayAt(x) : null;
        setMouse(g && k != null ? { x: g.X(k), y, i: k } : null);
      }}
      onPointerLeave={() => setMouse(null)}
    >
      {!g && <span className="sr">{label}</span>}
      {g && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
          <PriceScale
            geo={g}
            w={scaleW}
            format={(v, d) => px(v, d)}
            tags={[...(last ? [{ v: last.c, text: f(last.c), name: "Price now", now: true }] : []), ...levels.map((l) => ({ v: l.v, text: f(l.v), name: l.name }))]}
          />
          {months(bars, g.first).map(({ i: k, m }) => (
            <g key={k}>
              <Line x1={g.X(k) - g.slot / 2} x2={g.X(k) - g.slot / 2} y1={g.y1} y2={g.y1 + 5} />
              <Text x={g.X(k) - g.slot / 2 + 4} y={g.y1 + 11} tone="dim">
                {MONTH[m]}
              </Text>
            </g>
          ))}
          <Line x1={g.x0} x2={g.x1} y1={g.y1} y2={g.y1} />
          <CentreLine points={curve(ch.m10)} />
          <Path d={linePath(curve(ch.m5))} className="tg-exit" />
          <Candles bars={bars} geo={g} />
          {levels.map((l) => (
            <Line key={l.name} x1={g.x0} x2={g.x1} y1={g.Y(l.v)} y2={g.Y(l.v)} kind={l.kind} />
          ))}
          {ch.mk.map(([k, sig]) => {
            if (k < g.first) return null;
            const b = bars[k];
            // Køb og salg er trekanter, en udgang er en ring
            if (Math.abs(sig) === 1) return <SideMark key={k} x={g.X(k)} y={sig > 0 ? g.Y(b.l) + 11 : g.Y(b.h) - 11} side={sig} />;
            return <circle key={k} className="dw-l dw-thin" fill="none" cx={g.X(k)} cy={sig === 2 ? g.Y(b.h) - 9 : g.Y(b.l) + 9} r={3} />;
          })}
          <Deviation s={s} params={params} X={g.X} first={g.first} slot={g.slot} x0={g.x0} x1={g.x1} y0={h - zh - 8} y1={h - 6} />
          {mouse && <Crosshair geo={g} x={mouse.x} y={mouse.y} price={f(g.Y.inv(mouse.y))} day={day(bars[mouse.i].d, false)} w={scaleW} />}
        </svg>
      )}
      <p className={cls("tg-read", mouse && "on")}>
        {day(bars[mouse?.i ?? n - 1]?.d)} {!small && `O ${f(bars[mouse?.i ?? n - 1].o)} H ${f(bars[mouse?.i ?? n - 1].h)} L ${f(bars[mouse?.i ?? n - 1].l)} `}C {f(bars[mouse?.i ?? n - 1].c)} z {signed(ch.z[i], 2)}
      </p>
      {g && (
        <div className="tg-zoom" style={{ right: scaleW + 6 }}>
          <button type="button" aria-label="More days" disabled={shown >= Math.min(bars.length, DAYS[DAYS.length - 1])} onClick={() => setDays(zoomDays(shown, -1))}>
            −
          </button>
          <button type="button" aria-label="Show the chosen number of days again" disabled={!days} onClick={() => setDays(null)}>
            {shown} days
          </button>
          <button type="button" aria-label="Fewer days" disabled={shown <= DAYS[0]} onClick={() => setDays(zoomDays(shown, 1))}>
            +
          </button>
        </div>
      )}
    </div>
  );

  function curve(vals: (number | null)[]): [number, number][] {
    return vals.flatMap((v, k) => (v != null && g && k >= g.first ? [[g.X(k), clamp(g.Y(v), g.y0, g.y1)] as [number, number]] : []));
  }
}

/** Afstanden til snittet i ATR, en søjle pr. dag. Hvid i optrend, grå i nedtrend, kun omrids uden trend. */
function Deviation({ s, params, X, first, slot, x0, x1, y0, y1 }: { s: SymSnap; params: EngineParams; X: (i: number) => number; first: number; slot: number; x0: number; x1: number; y0: number; y1: number }) {
  const { z, reg } = s.chart;
  const top = Math.max(params.zIn * 1.25, ...z.slice(first).map((v) => Math.abs(v ?? 0)));
  const Y = scale(-top, top, y1, y0);
  const w = bodyWidth(slot);
  return (
    <g>
      {z.map((v, k) => {
        if (v == null || k < first) return null;
        const r = reg[k];
        const trend = r == null || Math.abs(r) <= params.regimeThr ? 0 : Math.sign(r);
        return <rect key={k} className={trend > 0 ? "tg-z-up" : trend < 0 ? "tg-z-dn" : "tg-z-no"} x={X(k) - w / 2} y={Math.min(Y(0), Y(v))} width={w} height={Math.max(1, Math.abs(Y(v) - Y(0)))} />;
      })}
      <Line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} />
      {[params.zIn, -params.zIn].map((v) => (
        <g key={v}>
          <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="dash" />
          <Text x={x1 + 12} y={Y(v)} tone="dim">
            {`z ${signed(v, 1)}`}
          </Text>
        </g>
      ))}
    </g>
  );
}

// Kurstegningens dele: kurslys, prisskala med mærker, og sigtelinjer.
import { memo } from "react";
import { bodyWidth, decimals, niceStep, snap, spread, textWidth, ticks, type ChartGeo, type Ohlc } from "@/lib/drawing";
import { cls } from "@/lib/format";
import { Line, Text } from "./strokes";

/** Kurslys: op er fyldt hvid, ned er hul grå. Få stier i stedet for et element pr. dag, så 130 dage er billige at tegne. */
export const Candles = memo(function Candles({ bars, geo }: { bars: Ohlc[]; geo: ChartGeo }) {
  const w = bodyWidth(geo.slot);
  let upWick = "";
  let upBody = "";
  let dnWick = "";
  let dnBody = "";
  for (let i = geo.first; i < bars.length; i++) {
    const b = bars[i];
    const x = snap(geo.X(i));
    const top = Math.round(geo.Y(Math.max(b.o, b.c)));
    const bot = Math.max(top + 1, Math.round(geo.Y(Math.min(b.o, b.c))));
    const hi = Math.round(geo.Y(b.h));
    const lo = Math.round(geo.Y(b.l));
    const l = x - w / 2;
    if (b.c >= b.o) {
      upWick += `M${x},${hi}V${lo}`;
      upBody += `M${l},${top}h${w}V${bot}h${-w}Z`;
    } else {
      // Vægen stopper ved legemet, så det er hult
      dnWick += `M${x},${hi}V${top}M${x},${bot}V${lo}`;
      dnBody += w > 2 ? `M${l + 0.5},${top + 0.5}h${w - 1}V${Math.max(top + 0.5, bot - 0.5)}h${1 - w}Z` : `M${x},${top}V${bot}`;
    }
  }
  return (
    <g className="dw-candles">
      <path className="dw-dn" d={dnWick + dnBody} />
      <path className="dw-up" d={upWick} />
      <path className="dw-up-b" d={upBody} />
    </g>
  );
});

export interface Tag {
  v: number;
  /** Kursen som tekst */
  text: string;
  /** Hvad tallet er: "Stop", "Indgang", "Udgang" */
  name?: string;
  /** Et kortere navn, når der ikke er plads til det hele */
  short?: string;
  /** Kursen nu: hvid flade, sort tekst */
  now?: boolean;
  alarm?: boolean;
}

/** Mærke på skalaen: tallet i en ramme, med en kort streg ind til sin linje */
export function ScaleTag({ x, y, at, w, h = 19, tag }: { x: number; y: number; /** Hvor linjen selv står */ at: number; w: number; h?: number; tag: Tag }) {
  const tw = textWidth(tag.text, 12);
  const name = [tag.name, tag.short].find((n) => n && 6 + tw + 8 + textWidth(n, 12) <= w - 2);
  return (
    <g className={cls("dw-tag", tag.now && "is-now", tag.alarm && "is-alarm")}>
      <path className="dw-l dw-thin" d={`M${x - 6},${at}L${x},${y}`} />
      <rect x={snap(x)} y={snap(y - h / 2)} width={Math.round(w) - 1} height={h} />
      <Text x={x + 6} y={y} strong tone={tag.now ? "invert" : "ink"}>
        {tag.text}
      </Text>
      {name && (
        <Text x={x + 14 + tw} y={y} tone={tag.now ? "invert" : undefined}>
          {name}
        </Text>
      )}
    </g>
  );
}

/** Prisskalaen til højre for kurserne, med net, tal og mærker, der aldrig dækker hinanden. `w` er skalaens bredde. */
export function PriceScale({ geo, w, tags = [], format, grid = true }: { geo: ChartGeo; w: number; tags?: Tag[]; format: (v: number, d: number) => string; grid?: boolean }) {
  const { x0, x1, y0, y1, Y } = geo;
  const step = niceStep(Y.hi - Y.lo, Math.max(3, Math.round((y1 - y0) / 48)));
  const d = decimals(step);
  const h = 19;
  const at = tags.map((t) => Math.max(y0, Math.min(y1, Y(t.v))));
  const ys = spread(at, h + 1, y0 + h / 2, y1 - h / 2);
  return (
    <g className="dw-scale">
      {ticks(Y.lo, Y.hi, step).map((v) => {
        const y = Y(v);
        if (y < y0 || y > y1 - 7) return null;
        return (
          <g key={v}>
            {grid && <Line x1={x0} x2={x1} y1={y} y2={y} kind="hair" className="dw-grid" />}
            <Line x1={x1} x2={x1 + 5} y1={y} y2={y} />
            {!ys.some((q) => Math.abs(q - y) < h) && (
              <Text x={x1 + 12} y={y} tone="dim">
                {format(v, d)}
              </Text>
            )}
          </g>
        );
      })}
      <Line x1={x1} x2={x1} y1={y0} y2={y1} />
      {tags.map((t, i) => (
        <ScaleTag key={`${t.name}${i}`} x={x1 + 6} y={ys[i]} at={at[i]} w={w - 8} h={h} tag={t} />
      ))}
    </g>
  );
}

/** Sigtelinjer med aflæsning på begge akser */
export function Crosshair({ geo, x, y, price, day, w }: { geo: ChartGeo; x: number; y: number; price: string; day: string; /** Skalaens bredde */ w: number }) {
  const dw = textWidth(day, 12) + 10;
  const dx = Math.max(geo.x0, Math.min(geo.x1 - dw, x - dw / 2));
  return (
    <g className="dw-cross" aria-hidden>
      <Line x1={x} x2={x} y1={geo.y0} y2={geo.y1} kind="thin" />
      <Line x1={geo.x0} x2={geo.x1} y1={y} y2={y} kind="thin" />
      <rect className="dw-read" x={geo.x1 + 6} y={y - 10} width={w - 8} height={20} />
      <Text x={geo.x1 + 12} y={y} tone="invert" strong>
        {price}
      </Text>
      <rect className="dw-read" x={dx} y={geo.y1 + 2} width={dw} height={18} />
      <Text x={dx + 5} y={geo.y1 + 11} tone="invert">
        {day}
      </Text>
    </g>
  );
}

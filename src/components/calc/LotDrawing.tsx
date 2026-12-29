"use client";

// Beregningen som tegning. Højden er afstanden fra entry i pips, bredden er lots, så den skraverede flade er pengene, der kan tabes.
import { decimals, niceStep, scale, ticks, type ChartGeo } from "@/lib/drawing";
import { STRESS_STOP_R } from "@/lib/config";
import { lots, num, px, usd } from "@/lib/format";
import type { LotResult } from "@/lib/lotcalc";
import { DimH, DimV, Drawing, Hatch, Line, PriceScale, Text, type Tag } from "../drawing";

interface Props {
  sym: string;
  digits: number;
  pip: number;
  side: 1 | -1;
  entry: number;
  stopPips: number;
  /** null = noget mangler endnu */
  r: LotResult | null;
}

/** Rummet til en tabsgrænse i ord. En brudt grænse må ikke læses som en negativ afstand. */
const limitWord = (name: string, room: number, d = 2) => {
  const l = `Loss limit ${name.toLowerCase()}`;
  return room < 0 ? `${l} is broken, ${usd(-room, d)} over` : room === 0 ? `${l} is reached` : `${l}, ${usd(room, d)} away`;
};
const limitShort = (name: string, room: number) => {
  if (room > 0) return `limit ${name.toLowerCase()} ${usd(room, 0)}`;
  const l = name === "Today" ? "today's limit" : "total limit";
  return room < 0 ? `${l} broken, ${usd(-room, -room < 1 ? 2 : 0)} over` : `${l} reached`;
};

const minus = (x: number, d = 2) => (x > 0 ? `−${usd(x, d)}` : usd(0, d));

export function LotDrawing({ sym, digits, pip, side, entry, stopPips, r }: Props) {
  if (!r || !(r.pipUsd > 0)) {
    const none = r ? ["0.00 lots, nothing to draw.", "The risk does not cover the smallest lot."] : ["Type the numbers to measure the trade"];
    return (
      <Drawing className="lotc-d" label={r ? none.join(" ") : "The drawing is empty until every field is filled in."}>
        {({ w, h }) => {
          const [l, t, b, right] = [w * 0.16, h * 0.24, h * 0.76, w * 0.62];
          return (
            <>
              <Line x1={14} x2={w - 14} y1={t} y2={t} kind="dash" />
              <Line x1={14} x2={w - 14} y1={b} y2={b} kind="dash" />
              <Line x1={l} x2={l} y1={t} y2={b} kind="dash" />
              <Line x1={right} x2={right} y1={t} y2={b} kind="dash" />
              <Text x={14} y={side > 0 ? t - 12 : b + 14} tone="dim">Entry</Text>
              <Text x={14} y={side > 0 ? b + 14 : t - 12} tone="dim">Stop</Text>
              {none.map((s, i) => <Text key={s} x={(l + right) / 2} y={(t + b) / 2 + (i - (none.length - 1) / 2) * 20} anchor="middle" size={13} clear>{s}</Text>)}
            </>
          );
        }}
      </Drawing>
    );
  }

  // Alt måles i pips fra entry. Grænserne regnes om med værdien af én pip.
  const gapPips = stopPips * STRESS_STOP_R;
  const limits = [
    { name: "Today", room: r.dayRoom, at: Math.max(0, r.dayRoom / r.pipUsd) },
    { name: "In total", room: r.totalRoom, at: Math.max(0, r.totalRoom / r.pipUsd) },
  ];
  const near = limits.filter((l) => l.at <= gapPips * 1.8);
  const far = limits.filter((l) => !near.includes(l));
  const deep = Math.max(gapPips, ...near.map((l) => l.at));
  const price = (p: number) => entry - side * p * pip;
  const words = `${side > 0 ? "Buy" : "Sell"} ${sym}, ${lots(r.lots)} lots. Entry ${px(entry, digits)}, stop ${px(r.stopPx, digits)}, ${num(stopPips, 1)} pips. Loss at the stop ${usd(r.riskUsd)}, in a gap ${usd(r.gapLoss)}. ${limits.map((l) => limitWord(l.name, l.room)).join(". ")}.`;

  return (
    <Drawing className="lotc-d" label={words}>
      {({ w, h }) => {
        const wide = w >= 520;
        const sw = wide ? 168 : 74;
        // Grænser uden for tegningen har deres egen linje øverst, så de aldrig dækker et mål
        const [x0, x1, y0, y1] = [wide ? 14 : 10, w - sw, far.length ? 32 : 12, h - 30];
        // Handlen ligger øverst ved long og nederst ved short, som på et diagram
        // På en telefon står en brudt grænse over målet på lots, så de to ikke dækker hinanden
        const hits = near.filter((l) => l.at === 0).length;
        const lead = 44 + (wide ? 0 : 16 * hits);
        const Y0 = side > 0 ? y0 + lead : y1 - lead;
        const Y1 = side > 0 ? y1 - 14 : y0 + 14;
        const Yp = scale(0, deep, Y0, Y1);
        const Y = scale(price(side > 0 ? -lead / Math.abs(Yp(1) - Yp(0)) : deep + 14 / Math.abs(Yp(1) - Yp(0))), price(side > 0 ? deep + 14 / Math.abs(Yp(1) - Yp(0)) : -lead / Math.abs(Yp(1) - Yp(0))), y0, y1);
        const geo: ChartGeo = { x0, x1, y0, y1, slot: 1, first: 0, count: 0, X: (i) => i, Y, dayAt: () => null };
        // Lots på den vandrette akse. Aksen slutter på et rundt tal over de lots, der er regnet ud.
        const share = wide ? 0.6 : 0.62;
        const step = niceStep(r.lots * 1.2, Math.min(4, ((x1 - x0) * share) / 72));
        const max = Math.ceil((r.lots * 1.05) / step) * step;
        const X = scale(0, max, x0, x0 + (x1 - x0) * share);
        const bx = X(r.lots);
        const [ys, yg] = [Yp(stopPips), Yp(gapPips)];
        const [a, b] = [Math.min(Y0, ys), Math.max(Y0, ys)];
        const [c, d] = [Math.min(ys, yg), Math.max(ys, yg)];
        const dx = wide ? Math.min(bx + 58, x1 - 150) : Math.min(bx + 40, x1 - 34);
        const tags: Tag[] = [
          { v: entry, text: px(entry, digits), name: "Entry", now: true },
          { v: r.stopPx, text: px(r.stopPx, digits), name: "Stop" },
          { v: price(gapPips), text: px(price(gapPips), digits), name: `Gap ${num(STRESS_STOP_R, 1)} R` },
          ...near.map((l) => ({ v: price(l.at), text: px(price(l.at), digits), name: `Limit ${l.name.toLowerCase()}`, alarm: l.room <= 0 })),
        ];
        return (
          <>
            <PriceScale geo={geo} w={sw} tags={tags} format={px} />
            {near.map((l, i) => (
              <g key={l.name}>
                <Line x1={x0} x2={x1} y1={Yp(l.at)} y2={Yp(l.at)} kind={l.room <= 0 ? "alarm" : "trade"} />
                <Text x={x1 - 6} y={Yp(l.at) - side * ((l.at === 0 && !wide ? 34 : 11) + (near.slice(0, i).some((o) => o.at === l.at) ? 16 : 0))} anchor="end" tone={l.room <= 0 ? "alarm" : undefined} clear>{wide ? limitWord(l.name, l.room) : limitShort(l.name, l.room)}</Text>
              </g>
            ))}
            {/* Et gap: ikke sket endnu, derfor stiplet kant */}
            <Hatch x={x0} y={c} w={bx - x0} h={d - c} soft />
            <Line x1={bx} x2={bx} y1={c} y2={d} kind="dash" />
            <Line x1={x0} x2={dx + (wide ? 104 : 0)} y1={yg} y2={yg} kind="dash" />
            <rect className="dw-clear" x={x0} y={a} width={bx - x0} height={b - a} />
            <Hatch x={x0} y={a} w={bx - x0} h={b - a} strong outline />
            <Line x1={x0} x2={x1} y1={Y0} y2={Y0} kind="hair" />
            <Line x1={x0} x2={x1} y1={ys} y2={ys} kind="hair" />
            <Line x1={x0} x2={bx} y1={Y0} y2={Y0} kind="trade" />
            <Line x1={x0} x2={bx} y1={ys} y2={ys} kind="trade" />
            <DimH y={Y0 - side * 20} x1={x0} x2={bx} label={`${lots(r.lots)} lots`} size={13} />
            <DimV x={dx} y1={Y0} y2={ys} label={wide ? [`${num(stopPips, 1)} pips`, "1 R"] : [`${num(stopPips, 1)} pips`, minus(r.riskUsd)]} />
            {wide && <DimV x={dx + 92} y1={Y0} y2={yg} label={[minus(r.gapLoss), "in a gap"]} dim />}
            {wide && <Text x={x0 + (bx - x0) / 2} y={(a + b) / 2} anchor="middle" size={16} tone="ink" clear>{minus(r.riskUsd)}</Text>}
            {!wide && d - c > 28 && <Text x={x0 + (bx - x0) / 2} y={(c + d) / 2} anchor="middle" clear>{`gap ${num(STRESS_STOP_R, 1)} R`}</Text>}
            {ticks(0, max, step).map((v, i, all) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={y1} y2={y1 + 5} />
                <Text x={X(v)} y={y1 + 15} anchor={v === 0 ? "start" : "middle"} tone="dim">{v === 0 ? "0" : `${num(v, Math.min(2, decimals(step)))}${i === all.length - 1 ? " lots" : ""}`}</Text>
              </g>
            ))}
            <Line x1={x0} x2={X(max)} y1={y1} y2={y1} />
            {far.length > 0 && <Text x={x0} y={12}>{`${wide || far.length === 1 ? "Off the drawing: " : ""}${far.map((l) => limitShort(l.name, l.room)).join(" and ")}`}</Text>}
          </>
        );
      }}
    </Drawing>
  );
}

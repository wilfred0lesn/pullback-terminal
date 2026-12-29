"use client";

// Handlen tegnet i kurserne: indgang, stop og udgang som streger, det, der kan tabes, som skravering, og afstandene som mål.
import { memo, useId } from "react";
import { leaderSize, Break, Candles, CentreLine, DimH, DimV, Hatch, Leader, Line, PriceScale, SectionBar, SideMark, Text, type Tag } from "../drawing";
import { clamp, mix, months, placeLeaders, snap, spread, textWidth } from "@/lib/drawing";
import { day, dk, isNum, lots, px, rMult, signedUsd, usd } from "@/lib/format";
import type { SymSnap } from "@/lib/snapshot";
import type { TradeCase } from "@/lib/tradeCase";
import type { Cut } from "./model";
import { busy, resultR, zonesOf, type Plan } from "./plan";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const pipsText = (v: number, s: SymSnap) => `${dk(Math.abs(v) / s.pip, 1)} pips`;

interface Props {
  p: Plan;
  s: SymSnap;
  c: TradeCase;
  cuts: Cut[];
  /** Kontoen, den tegnede handel ligger på */
  owner: string | null;
  lastClosed: string;
  /** Kursen lige nu, når dagen ikke er lukket */
  live: number | null;
  leaders: { lines: string[]; at: "bar" | "trade" }[];
}

/** De tekster, der hører til stedet i tegningen, og hvor de fik plads. Resten står under tegningen. */
export function leadersOf(p: Plan, s: SymSnap, c: TradeCase, items: Props["leaders"]) {
  const { g } = p;
  const n = p.bars.length;
  const last = p.bars[n - 1];
  const low: [number, number] = [g.X(n - 1), g.Y(last.l) + 1];
  const high: [number, number] = [g.X(n - 1), g.Y(last.h) - 1];
  const bar = c.side >= 0 ? [low, high] : [high, low];
  const at = mix(p.hx0, p.hx1, 0.3);
  const trade: [number, number][] =
    c.entry == null ? bar : c.stop == null ? [[p.hx0, g.Y(c.entry) + c.side * 24], [at, g.Y(c.entry)]] : [[p.hx0, (g.Y(c.entry) + g.Y(c.stop)) / 2], [at, g.Y(c.stop)], [at, g.Y(c.exit ?? c.entry)], [p.hx0, g.Y(c.stop)]];
  if (p.small) return { placed: [], rest: items.map((i) => i.lines) };
  const field = { x: g.x0, y: g.y0 + 2, w: g.x1 - g.x0 - 6, h: g.y1 - g.y0 - 6 };
  const { placed, rest } = placeLeaders(
    items.map((i) => ({ ...leaderSize(i.lines), lines: i.lines, anchors: i.at === "trade" ? trade : bar })),
    { field, bars: busy(p), zones: zonesOf(p, c, s) },
  );
  return { placed, rest: rest.map((r) => r.lines) };
}

export const Chart = memo(function Chart({ p, s, c, cuts, owner, lastClosed, live, leaders }: Props) {
  const { g, small, hx1 } = p;
  const { X, Y, x0, x1, y0, y1, slot } = g;
  const n = p.bars.length;
  const now = X(n - 1) + slot * 0.5;
  const f = (v: number) => px(v, s.digits);
  const right = small ? x1 : cuts.length ? p.w - 10 : x1 + p.scaleW;
  const clip = useId();
  const soft = c.kind === "wait" || c.kind === "model";
  const { placed } = leadersOf(p, s, c, leaders);

  // Skalaens mærker
  const tags: Tag[] = [];
  if (c.entry != null) {
    if (c.kind === "wait") tags.push({ v: c.entry, text: f(c.entry), name: "Limit" });
    else if (Math.abs(c.entry - s.close) > s.pip / 2) tags.push({ v: c.entry, text: f(c.entry), name: "Entry" });
    if (c.stop != null) tags.push({ v: c.stop, text: f(c.stop), name: "Stop" });
    if (c.exit != null && !c.closeNow) tags.push({ v: c.exit, text: f(c.exit), name: "Exit" });
  }
  // Kun én kurs er "nu": den levende, og ellers dagens lukkekurs
  tags.push({ v: s.close, text: f(s.close), name: c.kind === "signal" ? "Entry" : `Close ${day(lastClosed, false)}`, short: c.kind === "signal" ? undefined : "Close", now: live == null });
  if (live != null) tags.push({ v: live, text: f(live), name: "Price now", short: "Now", now: true });

  const avg: [number, number][] = [];
  for (let i = g.first; i < n; i++) {
    const m = p.avg[i];
    if (m != null) avg.push([X(i), Y(m)]);
  }
  return (
    <>
      {!small && c.side !== 0 && [c.entry, c.stop, c.exit].map((v, i) => v != null && <Line key={i} x1={hx1 + 4} x2={right} y1={Y(v)} y2={Y(v)} className="tg-help" />)}
      <PriceScale geo={g} w={p.scaleW} tags={tags} format={dk} />
      <Line x1={x0} x2={small ? x1 : x1 + p.scaleW} y1={y1} y2={y1} />
      {months(p.bars, g.first).map(({ i, m }, k, all) => {
        const x = X(i) - slot / 2;
        const room = (k + 1 < all.length ? X(all[k + 1].i) : x1) - x > 34;
        return (
          <g key={i}>
            <Line x1={x} x2={x} y1={y1} y2={y1 + 6} />
            {room && (
              <Text x={x + 5} y={y1 + 12} tone="dim">
                {MON[m]}
              </Text>
            )}
          </g>
        );
      })}
      <clipPath id={clip}>
        <rect x={x0} y={y0 - 4} width={x1 - x0} height={y1 - y0 + 4} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <CentreLine points={avg} />
      </g>
      <Candles bars={p.bars} geo={g} />
      <path className="dw-l tg-dot" d={`M${now},${snap(Y(s.close))}H${x1}`} />

      {!c.side && !small && <Limits p={p} s={s} from={now} />}
      <Trade p={p} s={s} c={c} soft={soft} />

      {!small && p.cutW > 0 && (
        <>
          <ellipse className="dw-l dw-edge-2" cx={p.b.x} cy={p.b.y} rx={p.b.rx} ry={p.b.ry} />
          <Text x={p.b.x - p.b.rx - 9} y={p.b.by} anchor="middle" tone="ink" strong clear>
            B
          </Text>
          {/* Snittet er lagt gennem i dag */}
          <Line x1={now} x2={now} y1={y0 - 7} y2={y0 + 7} kind="trade" />
          <Line x1={now} x2={now} y1={y1 - 12} y2={y1} kind="trade" />
          <path className="dw-l dw-thin" d={`M${now},${snap(y0 - 7)}h14`} />
          <polygon className="dw-arrow" points={`${now + 21},${snap(y0 - 7)} ${now + 13},${snap(y0 - 7) - 2.5} ${now + 13},${snap(y0 - 7) + 2.5}`} />
          <Text x={now + 26} y={y0 - 7} tone="ink" strong>
            A
          </Text>
        </>
      )}
      {!small && placed.map(({ item, box }) => <Leader key={item.lines[0]} box={box} lines={item.lines} />)}
      {p.cutW > 0 && cuts.length > 0 && <Section p={p} cuts={cuts} owner={owner} />}
    </>
  );
});

/** Uden en trend er begge signalgrænser kun til at se på */
function Limits({ p, s, from }: { p: Plan; s: SymSnap; from: number }) {
  const { g } = p;
  const rows = ([["Buy limit", s.longTrig], ["Sell limit", s.shortTrig]] as const).filter((r): r is readonly ["Buy limit" | "Sell limit", number] => r[1] != null && r[1] > g.Y.lo && r[1] < g.Y.hi);
  return rows.map(([name, v]) => (
    <g key={name}>
      <Line x1={from} x2={g.x1} y1={g.Y(v)} y2={g.Y(v)} kind="dash" />
      <Text x={g.x1 - 8} y={g.Y(v) - 10} anchor="end" tone="dim" clear>
        {`${name} ${px(v, s.digits)}`}
      </Text>
    </g>
  ));
}

/** Er målet for kort til to linjer, står tallene på én */
const rows = (t: [string, string], h: number) => (Math.abs(h) > 58 || Math.abs(h) < 43 ? t : t.join(", "));

function Trade({ p, s, c, soft }: { p: Plan; s: SymSnap; c: TradeCase; soft: boolean }) {
  if (!c.side || c.entry == null) return null;
  const { g, hx0, hx1, dimX, dimX2, small } = p;
  const { Y, y0, y1 } = g;
  const ye = Y(c.entry);
  const yu = c.exit == null ? null : Y(c.exit);
  const main = c.kind === "wait" ? "dash" : soft ? "edge" : "trade";
  const tone = soft && main === "edge" ? "dw-edge-2" : undefined;
  const side = c.kind === "wait" ? "dash" : "thin";
  const wide = hx1 - hx0;

  // Uden stop kendes tabet ikke: feltet går til kanten og er rødt
  if (c.stop == null) {
    const end = c.side > 0 ? y1 - 8 : y0 + 8;
    const [a, b] = ye < end ? [ye, end] : [end, ye];
    const mid = (hx0 + hx1) / 2;
    return (
      <g className="tg-trade">
        <Hatch x={hx0} y={a} w={wide} h={b - a} alarm />
        <Line x1={hx0} x2={hx1} y1={ye} y2={ye} kind="trade" />
        <Line x1={hx0} x2={hx0} y1={a} y2={b} kind="alarm" />
        <path className="dw-l dw-alarm" d={`M${hx0},${end}H${mid - 7}l5,-5l6,10l5,-5H${hx1}`} />
        <Text x={mid} y={(a + b) / 2} anchor="middle" size={16} tone="alarm" strong clear>
          No stop
        </Text>
        {yu != null && <Line x1={hx0} x2={hx1} y1={yu} y2={yu} kind="dash" className="is-ink" />}
        {!small && c.position && isNum(c.position.pnlUsd) && c.exit != null && Math.abs((yu as number) - ye) > 1 && <DimV x={dimX} y1={ye} y2={yu as number} label={[pipsText(c.exit - c.entry, s)]} below={(yu as number) > ye} />}
      </g>
    );
  }
  const ys = Y(c.stop);
  const r = Math.abs(c.entry - c.stop);
  const top = Math.min(ye, ys, yu ?? ye);
  const bot = Math.max(ye, ys, yu ?? ye);
  const a = Math.min(ye, ys);
  const b = Math.max(ye, ys);
  const under = bot + 17 < y1 - 12;
  const dimY = under ? bot + 18 : top - 18;
  // Åben uden slutdato: kanten er brudt
  const open = c.kind === "open" || c.kind === "wait";
  return (
    <g className="tg-trade">
      <Hatch x={hx0} y={a} w={wide} h={b - a} soft={soft} />
      <Line x1={hx0} x2={hx1} y1={ye} y2={ye} kind={main} className={tone} />
      <Line x1={hx0} x2={hx1} y1={ys} y2={ys} kind={main} className={tone} />
      <Line x1={hx0} x2={hx0} y1={ye} y2={ys} kind={side} />
      {open ? <Break x={hx1} y1={a - 5} y2={b + 5} kind={side === "dash" ? "edge" : "thin"} /> : <Line x1={hx1} x2={hx1} y1={top} y2={bot} kind={soft ? "edge" : "thin"} />}
      {yu != null && (
        <>
          <Line x1={hx0} x2={hx1} y1={yu} y2={yu} kind={c.closeNow ? "trade" : "dash"} className={c.closeNow || soft ? undefined : "is-ink"} />
          <Line x1={hx0} x2={hx0} y1={ye} y2={yu} kind={soft ? "edge" : "thin"} />
        </>
      )}
      {!small && (
        <>
          <DimV x={dimX} y1={ye} y2={ys} label={rows([pipsText(r, s), "1 R"], ye - ys)} size={typeof rows(["", ""], ye - ys) === "string" ? 12 : 13} below={ys > ye} dim={soft} title="From entry to stop" />
          {yu != null && Math.abs(yu - ye) > 1 && (
            <DimV x={dimX2} y1={ye} y2={yu} label={[pipsText(c.exit! - c.entry, s), rMult(resultR(c), 2)]} below={yu > ye} dim={soft} title="From entry to exit" />
          )}
          {c.until && (
            <>
              {[hx0, hx1].map((x) => (
                <Line key={x} x1={x} x2={x} y1={under ? bot : top} y2={dimY + (under ? 5 : -5)} className="tg-help" />
              ))}
              <DimH y={dimY} x1={hx0} x2={hx1} label={`${c.ahead} ${c.ahead === 1 ? "day" : "days"}`} size={12} dim={soft} />
              <Line x1={hx1} x2={hx1} y1={y1} y2={y1 + 6} kind="thin" />
              <Text x={hx1 + 6} y={y1 + 12} anchor="end" clear>
                {`time stop ${day(c.until, false)}`}
              </Text>
            </>
          )}
          {c.kind === "wait" && Math.abs(Y(s.close) - ye) > 14 && <DimV x={mix(hx0, hx1, 0.5)} y1={Y(s.close)} y2={ye} label={pipsText(s.close - c.entry, s)} below={c.side < 0} title="From the latest close to the signal limit" />}
        </>
      )}
    </g>
  );
}

/** Snit A–A: samme højder som i tegningen, nu i dollar pr. konto */
function Section({ p, cuts, owner }: { p: Plan; cuts: Cut[]; owner: string | null }) {
  const { Y, x1, y0, y1 } = p.g;
  const a0 = x1 + p.scaleW + 10;
  const a1 = p.w - 10;
  // Flere end fem konti kan ikke være der. De står alle i listen til højre.
  const shown = cuts.length > 5 ? [...cuts].sort((a, b) => Number(b.id === owner) - Number(a.id === owner)).slice(0, 5) : cuts;
  const cw = (a1 - a0) / shown.length;
  const w = Math.round(Math.min(26, cw * 0.34)) * 2;
  return (
    <g>
      {shown.map((k, j) => {
        const x = Math.round(a0 + cw * (j + 0.5));
        const what = k.taken && !k.real ? "taken" : (k.waits ?? `${lots(k.lots)} lots`);
        // Står konti tæt, brydes ordene, så de ikke går ind i naboen
        const say = textWidth(what, 12) > cw - 8 ? what.split(" ") : [what];
        if (k.stop == null)
          return (
            <g key={k.id}>
              <Line x1={x} x2={x} y1={y0} y2={y1} kind="alarm" />
              <Text x={x} y={Y(k.entry) - 13} anchor="middle" size={13} tone="alarm" clear>
                No stop
              </Text>
              <Text x={x} y={clamp(Y(k.entry) + 16, y0, y1 - 30)} anchor="middle" clear>
                {k.name}
              </Text>
              <Text x={x} y={clamp(Y(k.entry) + 32, y0, y1 - 14)} anchor="middle" clear>
                {what}
              </Text>
            </g>
          );
        // Teksten vendes, når den ellers ville stå uden for tegningen
        return (
          <g key={k.id}>
            <Line x1={x} x2={x} y1={y0} y2={y1} kind="centre" className="tg-axis" />
            <SectionBar x={x} w={w} entry={Y(k.entry)} stop={Y(k.stop)} exit={k.exit == null ? null : clamp(Y(k.exit), y0, y1)} loss={k.lots > 0 ? `−${usd(Math.abs(k.loss), 0)}` : "–"} gain={isNum(k.gain) && k.lots > 0 ? signedUsd(k.gain, k.real ? 2 : 0) : undefined} waits={!!k.waits} lines={[k.name, ...say]} />
            {k.real && shown.some((q) => q.side !== k.side) && <SideMark x={x} y={(Y(k.entry) + Y(k.stop)) / 2} side={k.side} />}
          </g>
        );
      })}
    </g>
  );
}

/** De sidste fem dage forstørret, med snit, signalgrænse og kurs skrevet ved siden af */
export function DetailB({ p, s, limit, w, h }: { p: Plan; s: SymSnap; limit: number | null; w: number; h: number }) {
  const n = p.bars.length;
  const five = p.bars.slice(-5);
  const m = p.avg.slice(-5);
  const r = Math.max(4, Math.min((h - 24) / 2, w * 0.35));
  const cx = r + 14;
  const cy = h / 2 + 2;
  let lo = Math.min(...five.map((b) => b.l), ...m.filter(isNum));
  let hi = Math.max(...five.map((b) => b.h), ...m.filter(isNum));
  const span = hi - lo;
  const near = limit != null && limit > lo - span * 0.5 && limit < hi + span * 0.5;
  if (near) {
    lo = Math.min(lo, limit);
    hi = Math.max(hi, limit);
  }
  const mid = (lo + hi) / 2;
  const k = (r * 1.36) / (hi - lo || 1);
  const sl = (r * 1.62) / 5;
  const X = (i: number) => cx - r * 0.84 + (i + 0.5) * sl;
  const Y = (v: number) => cy - (v - mid) * k;
  const b = Math.round(sl * 0.3);
  const avg = m.flatMap((v, i) => (v == null ? [] : [[X(i), Y(v)] as [number, number]]));
  const lastAvg = p.avg[n - 1];
  const notes = [
    ...(lastAvg == null ? [] : [{ y: Y(lastAvg), x: X(4), name: "10-day average", v: lastAvg, ink: false }]),
    ...(limit == null ? [] : [{ y: clamp(Y(limit), cy - r, cy + r), x: null, name: near ? "Limit" : limit > hi ? "Limit above" : "Limit below", v: limit, ink: false }]),
    { y: Y(s.close), x: X(4) + b, name: "Latest close", v: s.close, ink: true },
  ].sort((a, c) => a.y - c.y);
  const at = spread(notes.map((q) => q.y), 34, 20, h - 20);
  const tx = cx + r + 14;
  return (
    <>
      <clipPath id="tg-b">
        <circle cx={cx} cy={cy} r={r - 1} />
      </clipPath>
      <g clipPath="url(#tg-b)">
        {five.map((q, i) => {
          const up = q.c >= q.o;
          const x = snap(X(i));
          const top = Math.round(Math.min(Y(q.o), Y(q.c)));
          const bot = Math.max(top + 1, Math.round(Math.max(Y(q.o), Y(q.c))));
          return (
            <g key={q.d} className={up ? "dw-up" : "dw-dn"}>
              <path d={`M${x},${Y(q.h)}V${top}M${x},${bot}V${Y(q.l)}`} />
              <path className={up ? "dw-up-b" : undefined} d={`M${x - b},${top + 0.5}h${b * 2}V${bot - 0.5}h${-b * 2}Z`} />
            </g>
          );
        })}
        <CentreLine points={avg} />
        {near && <Line x1={cx - r} x2={cx + r} y1={Y(limit)} y2={Y(limit)} kind="dash" className="is-ink" />}
      </g>
      <circle className="dw-l tg-ring" cx={cx} cy={cy} r={r} />
      <Text x={14} y={20} size={13} tone="ink" strong>
        B
      </Text>
      {notes.map((q, i) => {
        const x = q.x ?? cx + Math.sqrt(Math.max(0, r * r - (q.y - cy) ** 2));
        return (
          <g key={q.name}>
            <path className="dw-l dw-lead" d={`M${x},${q.y}L${tx - 8},${at[i]}h5`} />
            <Text x={tx} y={at[i] - 7} tone="dim">
              {w - tx < 80 ? (q.name === "Latest close" ? "Close" : q.name === "10-day average" ? "Average" : q.name.replace("Limit a", "Lim. a").replace("Limit b", "Lim. b")) : q.name}
            </Text>
            <Text x={tx} y={at[i] + 8} tone={q.ink ? "ink" : undefined}>
              {px(q.v, s.digits)}
            </Text>
          </g>
        );
      })}
    </>
  );
}

"use client";

// Afstand til signal: hvert par er en kolonne, højden er ATR fra 10-dages snittet, og målet står mellem kursen nu og grænsen.
import { memo, useRef, type KeyboardEvent } from "react";
import { clamp, dimV, LEAD, linePath, snap, textWidth } from "@/lib/drawing";
import { cls, day, num, px, signed } from "@/lib/format";
import { DimH, DimV, Line, Path, SideMark, Text, useSize } from "../drawing";
import { Z_MAX, type MarkRow } from "./data";

interface Props {
  rows: MarkRow[];
  sel: string;
  onSelect: (sym: string, jump?: boolean) => void;
  /** Grænsen for et signal i ATR */
  zIn: number;
  /** Første og sidste dag i banerne */
  from: string;
  to: string;
}

const SIDE = (s: number) => (s > 0 ? "buy" : "sell");
const TREND: [number, string, (z: string) => string][] = [
  [-1, "Trend down", (z) => `sell only above +${z}`],
  [0, "No trend today", () => ""],
  [1, "Trend up", (z) => `buy only below −${z}`],
];

/** Parrets tilstand i ord. Bruges af skærmlæseren og af faktaboksen. */
export function stateText(r: MarkRow): string {
  const pips = r.pips == null ? "" : num(Math.max(0, r.pips), 0);
  switch (r.kind) {
    case "close":
      return r.mine?.status === "stop" ? "The stop appears to have been hit. Check MT5" : "Close your trade";
    case "signal":
      return r.side > 0 ? "Buy signal today" : "Sell signal today";
    case "hold":
      return `You have a ${SIDE(r.side)} here`;
    case "model":
      return `The model is in a ${SIDE(r.side)}`;
    case "wait":
      return r.pips! <= 0 ? `Signal to ${SIDE(r.next)} if the day closes here` : `${pips} pips to ${SIDE(r.next)}`;
    default:
      return "No trend, no signal";
  }
}

/** Under parrets navn: et omvendt mærke, når der skal gøres noget. Ellers modellens handel eller kursen. */
function Foot({ r, x, y, anchor = "middle" }: { r: MarkRow; x: number; y: number; anchor?: "middle" | "end" }) {
  const act = r.kind === "close" ? "Close" : r.kind === "signal" ? (r.side > 0 ? "Buy" : "Sell") : null;
  if (act) {
    const w = textWidth(act, 13) + 10;
    const cx = anchor === "end" ? x - w / 2 : x;
    return (
      <>
        <rect className="mk-act" x={cx - w / 2} y={y - 9} width={w} height={18} />
        <Text x={cx} y={y} size={13} anchor="middle" tone="invert" strong>
          {act}
        </Text>
      </>
    );
  }
  if (r.kind === "hold" || r.kind === "model") {
    const t = r.kind === "hold" ? "yours" : "model";
    const w = textWidth(t, 12) + 14;
    const l = anchor === "end" ? x - w : x - w / 2;
    return (
      <>
        <Text x={l} y={y} tone={r.kind === "hold" ? "ink" : undefined}>
          {t}
        </Text>
        <SideMark x={l + w - 5} y={y} side={r.side} size={9} />
      </>
    );
  }
  return null;
}

/** Målet med tallet stort og enheden lille under. Et kort mål har tallet ved siden af pilene. */
function Pips({ x, y1, y2, v, size, below }: { x: number; y1: number; y2: number; v: string; size: number; below: boolean }) {
  const g = dimV(x, y1, y2, 2, size, below);
  const s = g.inside ? size : 14;
  const t = g.inside ? g.text : dimV(x, y1, y2, 2, s, below).text;
  return (
    <>
      <DimV x={x} y1={y1} y2={y2} label={[v, " "]} size={s} below={below} />
      <Text x={x} y={t.y + (s * LEAD) / 2} anchor="middle">
        pips
      </Text>
    </>
  );
}

/** Kursen nu: fyldt, når den måles mod en grænse eller kræver noget. Hul, når parret ikke venter på et signal. */
function Now({ r, x, y, on }: { r: MarkRow; x: number; y: number; on: boolean }) {
  const act = r.kind === "close" || r.kind === "signal";
  return <circle className={cls("mk-now", (act || on || r.pips != null) && "is-full")} cx={x} cy={y} r={act ? 6 : 4.5} />;
}

function Wide({ rows, sel, zIn, w, h }: Props & { w: number; h: number }) {
  const x0 = 46;
  const x1 = w - 12;
  const y0 = 34;
  const y1 = h - 48;
  const cw = (x1 - x0) / rows.length;
  const Y = (z: number) => y1 - ((clamp(z, -Z_MAX, Z_MAX) + Z_MAX) / (2 * Z_MAX)) * (y1 - y0);
  const size = w > 1600 ? 18 : 16;
  return (
    <>
      {[-3, -2, -1, 1, 2, 3].map((z) => (
        <g key={z}>
          <Line x1={x0} x2={x1} y1={Y(z)} y2={Y(z)} kind="hair" className="dw-grid" />
          <Text x={x0 - 8} y={Y(z)} anchor="end" tone="dim">
            {signed(z, 0)}
          </Text>
        </g>
      ))}
      <Line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} kind="centre" />
      <Text x={x0 - 8} y={Y(0)} anchor="end">
        avg.
      </Text>
      {[-zIn, zIn].map((z) => (
        <g key={z}>
          <Line x1={x0} x2={x1} y1={Y(z)} y2={Y(z)} />
          <Text x={x0 - 8} y={Y(z)} anchor="end" tone="ink" clear>
            {signed(z, 1)}
          </Text>
        </g>
      ))}
      {TREND.map(([t, name, rule]) => {
        const at = rows.flatMap((r, k) => (r.trend === t ? [k] : []));
        if (!at.length) return null;
        const a = x0 + cw * at[0] + 3;
        const b = x0 + cw * (at[at.length - 1] + 1) - 3;
        const full = rule(num(zIn, 1)) ? `${name}: ${rule(num(zIn, 1))}` : name;
        // Er gruppen smal, står kun navnet
        const label = [full, name, name.split(" ").slice(0, 2).join(" ")].find((x) => textWidth(x, 12) + 36 < b - a) ?? "";
        return (
          <g key={t}>
            <DimH y={y0 - 16} x1={a} x2={b} label={label} size={12} title={full} />
            <Line x1={a} x2={a} y1={y0 - 24} y2={y1} kind="hair" />
            <Line x1={b} x2={b} y1={y0 - 24} y2={y1} kind="hair" />
          </g>
        );
      })}
      {rows.map((r, k) => {
        const on = r.s.sym === sel;
        const xa = x0 + cw * k;
        const xm = xa + cw / 2;
        const act = r.kind === "close" || r.kind === "signal";
        const n = r.path.length;
        const pts = r.path.map((z, i): [number, number] => [xa + 9 + (cw * 0.56 - 9) * (n > 1 ? i / (n - 1) : 1), Y(z)]);
        const end = pts[n - 1];
        const lim = Y(r.field > 0 ? -zIn : zIn);
        const top = r.field > 0 ? lim : y0;
        const bot = r.field > 0 ? y1 : lim;
        const xd = xa + cw * 0.8;
        const open = r.pips != null && r.pips > 0 && end;
        return (
          <g key={r.s.sym} className="mk-col">
            {r.field !== 0 && (
              <>
                <rect className={cls("mk-zone", on && "is-on")} x={Math.round(xa + 5)} y={top} width={Math.round(cw - 10)} height={Math.max(0, bot - top)} />
                <Line x1={Math.round(xa + 5)} x2={Math.round(xa + cw - 5)} y1={lim} y2={lim} kind="trade" className={on ? undefined : "mk-lim"} />
              </>
            )}
            <rect className={cls("mk-frame", on && "is-on")} x={snap(xa + 2)} y={snap(y0 - 5)} width={Math.round(cw - 5)} height={Math.round(h - 7 - y0 + 5)} />
            <Path d={linePath(pts)} className={cls("mk-path", on && "is-on")} />
            {open && (
              <g className={on ? "is-new" : undefined}>
                <Line x1={end[0] + 6} x2={xd + 5} y1={end[1]} y2={end[1]} kind="thin" className="mk-ext" />
                <Pips x={xd} y1={end[1]} y2={lim} v={num(r.pips, 0)} size={size} below={r.field < 0} />
              </g>
            )}
            {end && <Now r={r} x={end[0]} y={end[1]} on={on} />}
            <Text x={xm} y={y1 + 15} size={13} anchor="middle" tone={on || act ? "ink" : undefined}>
              {r.s.sym}
            </Text>
            <Foot r={r} x={xm} y={y1 + 33} />
            {(r.kind === "wait" || r.kind === "none") && (
              <Text x={xm} y={y1 + 33} anchor="middle" tone="dim">
                {px(r.s.live?.c ?? r.s.close, r.s.digits)}
              </Text>
            )}
          </g>
        );
      })}
    </>
  );
}

/** Telefon: hvert par er en række, og målet ligger ned */
const ROW = 40;
function Narrow({ rows, sel, zIn, w }: Props & { w: number }) {
  const x0 = 70;
  const x1 = w - 78;
  const X = (z: number) => x0 + ((clamp(z, -Z_MAX, Z_MAX) + Z_MAX) / (2 * Z_MAX)) * (x1 - x0);
  return (
    <>
      <Text x={X(-zIn)} y={12} anchor="middle" tone="ink">
        {signed(-zIn, 1)}
      </Text>
      <Text x={X(0)} y={12} anchor="middle">
        avg.
      </Text>
      <Text x={X(zIn)} y={12} anchor="middle" tone="ink">
        {signed(zIn, 1)}
      </Text>
      <Line x1={X(0)} x2={X(0)} y1={22} y2={24 + ROW * rows.length} kind="centre" />
      {rows.map((r, k) => {
        const y = 24 + ROW * (k + 0.5);
        const on = r.s.sym === sel;
        const lim = X(r.field > 0 ? -zIn : zIn);
        const a = r.field > 0 ? x0 : lim;
        const b = r.field > 0 ? lim : x1;
        const first = k === 0 || rows[k - 1].trend !== r.trend;
        return (
          <g key={r.s.sym}>
            {on && <rect className="mk-row-on" x={0} y={y - ROW / 2} width={w} height={ROW} />}
            <Line x1={0} x2={w} y1={y - ROW / 2} y2={y - ROW / 2} kind={first ? "edge" : "hair"} />
            <Text x={12} y={y} size={13} tone={on || r.kind === "close" || r.kind === "signal" ? "ink" : undefined}>
              {r.s.sym}
            </Text>
            {r.field !== 0 && (
              <>
                <rect className={cls("mk-zone", on && "is-on")} x={a} y={y - 9} width={Math.max(0, b - a)} height={18} />
                <Line x1={lim} x2={lim} y1={y - 10} y2={y + 10} kind="trade" />
              </>
            )}
            {r.z != null && r.pips != null && r.pips > 0 && Math.abs(X(r.z) - lim) > 12 && <DimH y={y} x1={X(r.z)} x2={lim} label="" />}
            {r.z != null && <Now r={r} x={X(r.z)} y={y} on={on} />}
            {r.kind === "wait" ? (
              <Text x={w - 12} y={y} size={13} anchor="end" tone="ink">
                {r.pips! > 0 ? `${num(r.pips, 0)} pips` : "triggered"}
              </Text>
            ) : r.kind === "none" ? (
              <Text x={w - 12} y={y} anchor="end" tone="dim">
                no trend
              </Text>
            ) : (
              <Foot r={r} x={w - 12} y={y} anchor="end" />
            )}
          </g>
        );
      })}
    </>
  );
}

export const Tolerance = memo(function Tolerance(props: Props) {
  const { rows, sel, onSelect, from, to } = props;
  const [ref, w, h] = useSize();
  const list = useRef<HTMLDivElement>(null);
  const small = w > 0 && w < 640;
  const at = Math.max(0, rows.findIndex((r) => r.s.sym === sel));
  const cw = (w - 58) / rows.length;
  // Piletasterne følger tegningens rækkefølge. Enter på det valgte par viser det på Terminal.
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const k = (at + d + rows.length) % rows.length;
    onSelect(rows[k].s.sym);
    (list.current?.children[k] as HTMLElement | undefined)?.focus();
  };
  return (
    <div ref={ref} className="dw mk-tol" style={small ? { height: 24 + ROW * rows.length } : undefined}>
      {w > 0 && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
          {small ? <Narrow {...props} w={w} /> : h > 160 && <Wide {...props} w={w} h={h} />}
        </svg>
      )}
      <div ref={list} role="group" aria-label={`Distance to a signal for all pairs from ${day(from, false)} to ${day(to, false)}, nearest first in each group`} onKeyDown={onKey}>
        {rows.map((r, k) => (
          <button
            key={r.s.sym}
            type="button"
            className="mk-hit"
            tabIndex={k === at ? 0 : -1}
            aria-pressed={r.s.sym === sel}
            aria-label={`${r.s.sym} ${px(r.s.live?.c ?? r.s.close, r.s.digits)}. ${stateText(r)}. ${signed(r.z, 2)} ATR from the average`}
            title={r.s.sym === sel ? "Show on Terminal" : undefined}
            style={small ? { left: 0, width: "100%", top: 24 + ROW * k, height: ROW } : { left: 46 + cw * k + 2, width: cw - 4, top: 29, bottom: 7 }}
            onClick={() => onSelect(r.s.sym, r.s.sym === sel)}
          />
        ))}
      </div>
    </div>
  );
});

"use client";

import { memo, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { clamp, linePath, niceStep, scale, spread, ticks } from "@/lib/drawing";
import { cls, num, pct, rMult, signed, usd } from "@/lib/format";
import type { McResult } from "@/lib/quant/montecarlo";
import type { HistBin, YearRow } from "@/lib/quant/stats";
import { DimV, Drawing, Line, Path, Text } from "./drawing";
import { Curve, deepest } from "./drawing/curve";

/** Token-værdi som rigtig farve (til canvas og lightweight-charts, der ikke forstår var()). */
export function tokenColor(el: Element | null | undefined, name: string, fallback: string): string {
  if (!el || typeof getComputedStyle === "undefined") return fallback;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}
/** Samme farve med gennemsigtighed (hex eller rgb). */
export function withAlpha(color: string, a: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(color.trim());
  if (rgb) {
    const [r, g, b] = rgb[1].split(/[,\s/]+/).filter(Boolean);
    return `rgba(${r},${g},${b},${a})`;
  }
  return color;
}
/** Den faktiske skrifttype fra next/font (familienavnet er hashet, så det læses fra <body>). */
export function monoFamily(): string {
  if (typeof document === "undefined") return "ui-monospace, Menlo, monospace";
  return getComputedStyle(document.body).fontFamily || "ui-monospace, Menlo, monospace";
}

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Elementets størrelse i CSS-pixels (0 før første måling). */
export function useSize<T extends HTMLElement>(ref: RefObject<T | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useIsoLayout(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((p) => (Math.abs(p.w - r.width) < 0.5 && Math.abs(p.h - r.height) < 0.5 ? p : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

// ── Sparkline ──────────────────────────────────────────────────────────────
export function Spark({ data, w = 86, h = 20, color }: { data: number[]; w?: number; h?: number; color?: string }) {
  if (data.length < 2) return <svg width={w} height={h} aria-hidden />;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 1 - ((v - lo) / span) * (h - 2)).toFixed(1)}`);
  const col = color ?? (data[data.length - 1] >= data[0] ? "var(--long)" : "var(--short)");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden style={{ display: "block" }}>
      <polyline points={pts.join(" ")} fill="none" stroke={col} strokeWidth="1.1" />
    </svg>
  );
}

// ── Backtestens forløb ─────────────────────────────────────────────────────
/** Samlet R for alle backtestede handler. Faldet fra den seneste top er skraveret, og det største er målt. */
export function EquityChart({ eq, height = 230 }: { eq: [string, number][]; height?: number }) {
  if (eq.length < 3) return <div className="empty">Too few trades for a curve.</div>;
  const times = eq.map((e) => Date.parse(e[0]));
  const v = eq.map((e) => e[1]);
  const fall = deepest(v);
  const last = v[v.length - 1];
  const first = Number(eq[0][0].slice(0, 4));
  const years = Array.from({ length: Math.max(0, Number(eq[eq.length - 1][0].slice(0, 4)) - first) }, (_, i) => first + 1 + i);
  return (
    <Drawing height={height} label={`Total R for ${eq.length} backtested trades: ${rMult(last, 1)} at the end.${fall ? ` Largest fall ${rMult(fall.by, 1)}.` : ""}`}>
      {({ w }) => {
        const x0 = 44;
        const x1 = w - 74;
        const y1 = height - 24;
        const lo0 = Math.min(0, ...v);
        const hi0 = Math.max(0, ...v);
        const air = (hi0 - lo0) * 0.08 || 1;
        const X = scale(times[0], times[times.length - 1], x0, x1);
        const Y = scale(lo0 - air, hi0 + air, y1, 8);
        const step = niceStep(Y.hi - Y.lo, Math.max(3, Math.round(height / 44)));
        const every = Math.ceil(years.length / Math.max(2, Math.floor((x1 - x0) / 46)));
        const xf = fall ? Math.min(x1 - 24, X(times[fall.low]) + 14) : 0;
        return (
          <>
            {ticks(Y.lo, Y.hi, step).map((t) => (
              <g key={t}>
                <Line x1={x0} x2={x1} y1={Y(t)} y2={Y(t)} kind={t === 0 ? "centre" : "hair"} className={t === 0 ? undefined : "dw-grid"} />
                <Text x={x0 - 7} y={Y(t)} anchor="end" tone="dim">
                  {t === 0 ? "0" : signed(t, 0)}
                </Text>
              </g>
            ))}
            <Line x1={x0} x2={x1} y1={y1} y2={y1} />
            {years.map((y, i) => {
              const x = X(Date.UTC(y, 0, 1));
              return i % every === 0 ? (
                <g key={y}>
                  <Line x1={x} x2={x} y1={y1} y2={y1 + 4} />
                  <Text x={x} y={height - 10} anchor="middle" tone="dim">
                    {String(y)}
                  </Text>
                </g>
              ) : null;
            })}
            <Curve values={v} X={(i) => X(times[i])} Y={Y} steps />
            {fall && (
              <>
                <Line x1={X(times[fall.top])} x2={xf + 5} y1={Y(v[fall.top])} y2={Y(v[fall.top])} kind="thin" />
                <Line x1={X(times[fall.low])} x2={xf + 5} y1={Y(v[fall.low])} y2={Y(v[fall.low])} kind="thin" />
                <DimV x={xf} y1={Y(v[fall.top])} y2={Y(v[fall.low])} label={rMult(fall.by, 1)} title="Largest fall from a top" />
              </>
            )}
            <circle className="dw-dot" cx={x1} cy={Y(last)} r={3} />
            <Text x={x1 + 9} y={Y(last)} size={13} tone="ink">
              {rMult(last, 1)}
            </Text>
          </>
        );
      }}
    </Drawing>
  );
}

// ── R pr. år ───────────────────────────────────────────────────────────────
/** Fyldt søjle er et år i plus, hul søjle et år i minus */
export function YearBars({ rows, height = 104 }: { rows: YearRow[]; height?: number }) {
  if (!rows.length) return null;
  return (
    <Drawing height={height} label={`R per year: ${rows.map((r) => `${r.y} ${rMult(r.r, 1)}`).join(", ")}`}>
      {({ w }) => {
        const x0 = 44;
        const x1 = w - 74;
        const max = Math.max(1, ...rows.map((r) => Math.abs(r.r)));
        const Y = scale(-max, max, height - 36, 18);
        const bw = (x1 - x0) / rows.length;
        const words = bw > 40;
        const every = Math.max(1, Math.ceil(30 / bw));
        return (
          <>
            {rows.map((r, i) => {
              const x = x0 + bw * (i + 0.5);
              const b = Math.min(28, bw * 0.6);
              return (
                <g key={r.y}>
                  <Bar x={x - b / 2} w={b} y0={Y(0)} y={Y(r.r)} title={`${r.y}: ${rMult(r.r, 1)} · ${r.n} trades · ${pct(r.winPct)} won`} />
                  {words && (
                    <Text x={x} y={Y(r.r) + (r.r >= 0 ? -9 : 10)} anchor="middle" tone="ink">
                      {signed(r.r, 0)}
                    </Text>
                  )}
                  {i % every === 0 && (
                    <Text x={x} y={height - 9} anchor="middle" tone="dim">
                      {words ? String(r.y) : String(r.y).slice(2)}
                    </Text>
                  )}
                </g>
              );
            })}
            <Line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} kind="centre" />
            <Text x={x0 - 7} y={Y(0)} anchor="end" tone="dim">
              0
            </Text>
            <Text x={x1 + 9} y={Y(0)} tone="dim">
              R per year
            </Text>
          </>
        );
      }}
    </Drawing>
  );
}

/** Søjle fra en nullinje: fyldt i plus (opad), hul i minus */
function Bar({ x, w, y0, y, title }: { x: number; w: number; y0: number; y: number; title: string }) {
  const h = Math.abs(y - y0);
  if (h < 0.5) return null;
  const up = y < y0;
  return (
    <rect className={up ? "ch-bar" : "ch-bar is-hollow"} x={Math.round(x) + (up ? 0 : 0.5)} y={Math.min(y, y0) + (up ? 0 : 0.5)} width={Math.max(1, Math.round(w) - (up ? 0 : 1))} height={Math.max(1, h - (up ? 0 : 1))}>
      <title>{title}</title>
    </rect>
  );
}

// ── R-fordeling ────────────────────────────────────────────────────────────
/** Hvor mange handler der endte hvor. Midterlinjen er nul, den hvide streg er snittet. */
export function RHist({ bins, mean, height = 170 }: { bins: HistBin[]; mean: number; height?: number }) {
  if (!bins.length) return null;
  const lo = bins[0].lo;
  const hi = bins[bins.length - 1].hi;
  return (
    <Drawing height={height} label={`Distribution of the result per trade in R. Average ${rMult(mean, 3)}.`}>
      {({ w }) => {
        const X = scale(lo, hi, 4, w - 4);
        const y1 = height - 22;
        const max = Math.max(1, ...bins.map((b) => b.n));
        const Y = scale(0, max, y1, 34);
        const right = X(mean) < w * 0.6;
        return (
          <>
            {bins.map((b) => (
              <rect key={b.lo} className={cls("ch-bar", (b.lo + b.hi) / 2 < 0 && "is-hollow")} x={X(b.lo) + 1.5} y={Y(b.n) + 0.5} width={Math.max(1, X(b.hi) - X(b.lo) - 2)} height={y1 - Y(b.n)}>
                <title>{`${rMult(b.lo, 1)} to ${rMult(b.hi, 1)}: ${b.n} trades`}</title>
              </rect>
            ))}
            <Line x1={0} x2={w} y1={y1} y2={y1} />
            {Number.isFinite(mean) && (
              <>
                <Line x1={X(mean)} x2={X(mean)} y1={8} y2={y1} kind="trade" />
                <Text x={X(mean) + (right ? 8 : -8)} y={12} size={13} anchor={right ? "start" : "end"} tone="ink" clear>
                  {`${rMult(mean, 3)} on average`}
                </Text>
              </>
            )}
            <Line x1={X(0)} x2={X(0)} y1={22} y2={y1} kind="centre" />
            {ticks(Math.ceil(lo), Math.floor(hi), hi - lo > 8 ? 2 : 1).map((v) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={y1} y2={y1 + 4} />
                <Text x={clamp(X(v), 14, w - 14)} y={height - 8} anchor="middle" tone="dim">
                  {v ? rMult(v, 0) : "0"}
                </Text>
              </g>
            ))}
          </>
        );
      }}
    </Drawing>
  );
}

// ── Varighed ───────────────────────────────────────────────────────────────
export function HoldBars({ hold, height = 96 }: { hold: number[]; height?: number }) {
  const vals = hold.slice(1);
  if (!vals.length) return null;
  return (
    <Drawing height={height} label={`Days in the trade: ${vals.map((n, i) => `${i + 1} days ${n} trades`).join(", ")}`}>
      {({ w }) => {
        const bw = w / vals.length;
        const y1 = height - 20;
        const Y = scale(0, Math.max(1, ...vals), y1, 18);
        return (
          <>
            {vals.map((n, i) => (
              <g key={i}>
                <rect className="ch-bar" x={Math.round(bw * i + bw * 0.2)} y={Y(n)} width={Math.max(1, Math.round(bw * 0.6))} height={y1 - Y(n)}>
                  <title>{`${i + 1} days: ${n} trades`}</title>
                </rect>
                {bw > 24 && n > 0 && (
                  <Text x={bw * (i + 0.5)} y={Y(n) - 9} anchor="middle">
                    {String(n)}
                  </Text>
                )}
                <Text x={bw * (i + 0.5)} y={height - 7} anchor="middle" tone="dim">
                  {String(i + 1)}
                </Text>
              </g>
            ))}
            <Line x1={0} x2={w} y1={y1} y2={y1} />
          </>
        );
      }}
    </Drawing>
  );
}

// ── Monte Carlo ────────────────────────────────────────────────────────────
/** Simulerede kontoforløb. Til venstre er pladsen til gulvet og målet målt fra balancen nu, til højre står slutbalancerne. */
export const FanChart = memo(function FanChart({ mc, balance, tradesPerYear }: { mc: McResult; balance: number; tradesPerYear: number }) {
  if (!mc.bands.length) return <div className="empty">Too few trades to simulate.</div>;
  const H = mc.horizon;
  // Funded-konti simuleres med et uopnåeligt target: skalér efter fordelingen i stedet
  const hasTarget = mc.passLevel < mc.hardFloor * 1000;
  let top = mc.passLevel;
  if (!hasTarget) {
    top = Math.max(balance * 1.02, mc.hardFloor * 1.12);
    for (const b of mc.bands) if (b[4] > top) top = b[4];
  }
  const room = top - mc.hardFloor;
  const lo = mc.hardFloor - room * 0.05;
  const hi = top + room * 0.06;
  const median = mc.bands[H]?.[2] ?? mc.bands[mc.bands.length - 1][2];
  return (
    <Drawing className="ch-fan" label={`Simulated account paths. Balance now ${usd(balance, 0)}, floor ${usd(mc.hardFloor, 0)}${hasTarget ? `, target ${usd(mc.passLevel, 0)}` : ""}. Median final balance ${usd(median, 0)}.`}>
      {({ w, h }) => {
        const wide = w > 520;
        const xa = 102;
        const x0 = xa + (wide ? 88 : 0);
        const histW = clamp(w * 0.16, 54, 130);
        const x1 = w - 12 - histW;
        // På en smal tegning er der ikke plads til "final balance" ved siden af årene. Så står det over søjlerne.
        const y0 = wide ? 12 : 26;
        const y1 = h - 26;
        const X = scale(0, H, x0, x1);
        const S = scale(lo, hi, y1, y0);
        const Y = (v: number) => S(clamp(v, lo, hi));
        // En sti, der er færdig (bestået eller tabt), tegnes ikke videre
        const paths = (end: boolean) =>
          mc.paths
            .filter((p) => (p.end === 1) === end)
            .map((p) => {
              let n = H;
              if (p.end !== 0) while (n > 1 && p.v[n - 1] === p.v[n]) n--;
              return linePath(Array.from(p.v.slice(0, n + 1), (v, s): [number, number] => [X(s), Y(v)]));
            })
            .join("");
        const band = (a: number, b: number) => `${linePath(mc.bands.map((q, s) => [X(s), Y(q[b])]))}${linePath(mc.bands.map((q, s): [number, number] => [X(s), Y(q[a])]).reverse()).replace("M", "L")}Z`;
        const nb = 28;
        const counts = new Array<number>(nb).fill(0);
        for (const f of mc.finals) counts[clamp(Math.floor(((clamp(f, lo, hi) - lo) / (hi - lo)) * nb), 0, nb - 1)]++;
        const cmax = Math.max(1, ...counts);
        const bh = (y1 - y0) / nb;
        const step = niceStep(hi - lo, Math.max(3, Math.round(h / 60)));
        const taken = [balance, mc.hardFloor, ...(hasTarget ? [mc.passLevel] : [])].map(Y);
        // Tallene ved balancen og målet må ikke dække hinanden
        const levels = spread(taken, 15, 8, y1);
        const xd = xa + 48;
        // Kun de tidspunkter, der er plads til. Bagfra, så enden af aksen altid har sit tal.
        const months = [60, 48, 36, 24, 18, 12, 6, 3].reduce<number[]>((kept, m) => {
          const at = X((m / 12) * tradesPerYear);
          return (m / 12) * tradesPerYear > H || (kept.length && X((kept[kept.length - 1] / 12) * tradesPerYear) - at < 40) ? kept : [...kept, m];
        }, []);
        return (
          <>
            {ticks(lo, hi, step)
              .filter((v) => taken.every((y) => Math.abs(y - Y(v)) > 14))
              .map((v) => (
                <g key={v}>
                  <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />
                  <Text x={xa - 8} y={Y(v)} anchor="end" tone="dim">
                    {usd(v, 0)}
                  </Text>
                </g>
              ))}
            {months.map((m) => {
              const s = (m / 12) * tradesPerYear;
              return (
                <g key={m}>
                  <Line x1={X(s)} x2={X(s)} y1={y0} y2={y1} kind="hair" className="dw-grid" />
                  <Text x={X(s)} y={h - 10} anchor="middle" tone="dim">
                    {m < 12 ? `${m} mo.` : `${num(m / 12, m % 12 ? 1 : 0)} y`}
                  </Text>
                </g>
              );
            })}
            <path className="ch-band" d={band(0, 4)} />
            <path className="ch-band is-mid" d={band(1, 3)} />
            <Path d={paths(false)} className="ch-path" />
            <Path d={paths(true)} className="ch-path is-pass" />
            <Path d={linePath(mc.bands.map((q, s): [number, number] => [X(s), Y(q[2])]))} kind="trade" />
            <Line x1={xa} x2={x1} y1={Y(balance)} y2={Y(balance)} kind="thin" />
            <Line x1={x0} x2={x1} y1={Y(mc.softFloor)} y2={Y(mc.softFloor)} />
            <Line x1={xa} x2={w} y1={Y(mc.hardFloor)} y2={Y(mc.hardFloor)} kind="trade" />
            {hasTarget && <Line x1={xa} x2={w} y1={Y(mc.passLevel)} y2={Y(mc.passLevel)} kind="dash" className="is-ink" />}
            {([[balance, "now"], [mc.hardFloor, "floor"], ...(hasTarget ? [[mc.passLevel, "target"]] : [])] as [number, string][]).map(([v, name], k) => (
              <Text key={name} x={xa - 8} y={levels[k]} anchor="end" tone="ink">
                {`${name} ${usd(v, 0)}`}
              </Text>
            ))}
            <Text x={x1 - 6} y={Y(mc.softFloor) - 10} anchor="end" clear>
              floor + margin
            </Text>
            {wide && (
              <>
                {hasTarget && mc.passLevel > balance && <DimV x={xd} y1={Y(mc.passLevel)} y2={Y(balance)} label={[usd(mc.passLevel - balance, 0), "to the target"]} />}
                <DimV x={xd} y1={Y(balance)} y2={Y(mc.hardFloor)} label={[usd(balance - mc.hardFloor, 0), "to the floor"]} below />
              </>
            )}
            <Line x1={x1 + 8} x2={x1 + 8} y1={y0} y2={y1} />
            {/* Kvadratrods-skala: ellers skjuler den store søjle ved gulvet resten af fordelingen */}
            {counts.map((c, k) => {
              if (!c) return null;
              const mid = lo + ((k + 0.5) / nb) * (hi - lo);
              return (
                <rect key={k} className={cls("ch-bar", mid >= (hasTarget ? mc.passLevel : balance) ? "is-ink" : mid <= mc.softFloor + 30 && "is-hollow")} x={x1 + 9.5} y={y1 - (k + 1) * bh + 1} width={Math.max(1, Math.sqrt(c / cmax) * (histW - 4))} height={Math.max(1, bh - 2)}>
                  <title>{`Around ${usd(mid, 0)}: ${pct((100 * c) / mc.finals.length, 1)} of the paths`}</title>
                </rect>
              );
            })}
            <Text x={wide ? x1 + 8 + histW / 2 : w - 4} y={wide ? h - 10 : 10} anchor={wide ? "middle" : "end"} tone="dim">
              final balance
            </Text>
          </>
        );
      }}
    </Drawing>
  );
});

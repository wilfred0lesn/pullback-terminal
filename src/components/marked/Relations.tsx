"use client";

// Hvordan de andre par bevæger sig med det valgte, og hvilke valutaer der trækker.
import { memo } from "react";
import { clamp, niceStep, scale, ticks } from "@/lib/drawing";
import { cls, signed } from "@/lib/format";
import type { Snapshot, SymSnap } from "@/lib/snapshot";
import { Arrow, DimV, Drawing, Line, Text } from "../drawing";
import type { relations } from "./data";

type Rel = ReturnType<typeof relations>;

function Side({ title, list, max, onSelect }: { title: string; list: Rel["with"]; max: number; onSelect: (s: string) => void }) {
  return (
    <div className="mk-rel">
      <h4>{title}</h4>
      {list.length === 0 && <p className="dim">None</p>}
      {list.map((x) => (
        <button key={x.sym} type="button" onClick={() => onSelect(x.sym)} aria-label={`${x.sym} ${signed(x.v, 2)}`}>
          <span>{x.sym}</span>
          <i className={cls(x.v < 0 && "is-hollow")} style={{ width: `${((Math.abs(x.v) / max) * 100).toFixed(1)}%` }} />
          <b>{signed(x.v, 2)}</b>
        </button>
      ))}
    </div>
  );
}

/** Det valgte par mod de 19 andre. Fyldt bjælke følger, hul bjælke går modsat. */
export const Together = memo(function Together({ sym, rel, onSelect }: { sym: string; rel: Rel; onSelect: (s: string) => void }) {
  return (
    <section className="mk-area mk-together" aria-label={`Moves with ${sym}, 60 days`}>
      <h3>
        How the others move with {sym} <small>60 days</small>
      </h3>
      {rel.with.length + rel.against.length === 0 ? (
        <p className="dim">The correlation is not calculated.</p>
      ) : (
        <div className="mk-rels" style={{ ["--n" as string]: Math.max(rel.with.length, rel.against.length) }}>
          <Side title="Same way" list={rel.with} max={rel.max} onSelect={onSelect} />
          <Side title="Opposite way" list={rel.against} max={rel.max} onSelect={onSelect} />
        </div>
      )}
    </section>
  );
});

/**
 * Valutaer som pile fra en nullinje. `pair` er det valgte pars to valutaer: de er i blæk, og forskellen mellem dem er målt.
 * Bruges også til valutaafkast, hvor enheden er procent.
 */
export function Vectors({ rows, pair, format, label, gap = true }: { rows: { ccy: string; v: number }[]; pair?: [string, string] | null; format: (v: number) => string; label: string; /** Mål forskellen mellem parrets valutaer */ gap?: boolean }) {
  return (
    <Drawing label={`${label}: ${rows.map((r) => `${r.ccy} ${format(r.v)}`).join(", ")}`}>
      {({ w, h }) => {
        const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.v))) * 1.12;
        const measure = gap && pair && w > 380;
        const x0 = 58;
        const x1 = w - (measure ? 124 : 58);
        const X = scale(-max, max, x0, x1);
        const xm = X(0);
        const y1 = h - 26;
        const rh = (y1 - 2) / Math.max(1, rows.length);
        const step = niceStep(max * 2, w < 380 ? 4 : 5);
        const at: Record<string, { x: number; y: number; v: number }> = {};
        rows.forEach((r, i) => (at[r.ccy] = { x: X(r.v), y: 2 + rh * (i + 0.5), v: r.v }));
        const a = pair ? at[pair[0]] : undefined;
        const b = pair ? at[pair[1]] : undefined;
        const xr = x1 + 74;
        return (
          <>
            {ticks(-max, max, step).map((v) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={0} y2={y1} kind={v === 0 ? "centre" : "hair"} className={v === 0 ? undefined : "dw-grid"} />
                <Text x={X(v)} y={h - 12} anchor="middle" tone="dim">
                  {v === 0 ? "0" : format(v)}
                </Text>
              </g>
            ))}
            {rows.map((r) => {
              const p = at[r.ccy];
              const on = !!pair?.includes(r.ccy);
              const plus = r.v >= 0;
              const far = Math.abs(p.x - xm) > 9;
              return (
                <g key={r.ccy}>
                  <Line x1={xm} x2={p.x} y1={p.y} y2={p.y} kind={on ? "trade" : "edge"} />
                  {far && <Arrow x={p.x} y={Math.round(p.y - 0.5) + (on ? 0 : 0.5)} dir={plus ? "right" : "left"} dim={!on} />}
                  <Text x={xm + (plus ? -10 : 10)} y={p.y} size={13} anchor={plus ? "end" : "start"} tone={on ? "ink" : undefined}>
                    {r.ccy}
                  </Text>
                  <Text x={p.x + (plus ? 9 : -9)} y={p.y} size={13} anchor={plus ? "start" : "end"} tone={on ? "ink" : "dim"}>
                    {format(r.v)}
                  </Text>
                </g>
              );
            })}
            {measure && a && b && (
              <g key={pair.join()} className="is-new">
                {[a, b].map((p, i) => (
                  <Line key={i} x1={Math.max(p.x + (p.v >= 0 ? 54 : 0), xm + 44)} x2={xr + 5} y1={p.y} y2={p.y} />
                ))}
                <DimV x={xr} y1={a.y} y2={b.y} label={format(a.v - b.v)} />
              </g>
            )}
          </>
        );
      }}
    </Drawing>
  );
}

export const Strength = memo(function Strength({ rows, s }: { rows: Snapshot["strength"]; s: SymSnap | undefined }) {
  return (
    <section className="mk-area mk-strength">
      <h3>
        Currency strength <small>weaker to the left, stronger to the right</small>
      </h3>
      <div className="mk-fill" title="Average trend score for each currency across the pairs it is part of">
        <Vectors rows={rows} pair={s ? [s.base, s.quote] : null} format={(v) => signed(v, 2)} label="Currency strength" />
      </div>
    </section>
  );
});

/** Lille tegning i en tabelrække: kursen nu mellem købsgrænsen til venstre og salgsgrænsen til højre, i ATR fra snittet */
export function Position({ z, zIn, field, w = 78 }: { z: number | null; zIn: number; field: number; w?: number }) {
  const X = (v: number) => 4 + ((clamp(v, -3, 3) + 3) / 6) * (w - 8);
  return (
    <svg className="mk-pos" width={w} height={14} viewBox={`0 0 ${w} 14`} aria-hidden>
      <line className="dw-l" x1={4} x2={w - 4} y1={7.5} y2={7.5} />
      <line className="dw-l dw-edge-2" x1={Math.round(X(0)) + 0.5} x2={Math.round(X(0)) + 0.5} y1={4} y2={11} />
      {field > 0 && <rect className="mk-pos-z" x={4} y={5} width={X(-zIn) - 4} height={5} />}
      {field < 0 && <rect className="mk-pos-z" x={X(zIn)} y={5} width={w - 4 - X(zIn)} height={5} />}
      {z != null && <circle className="mk-pos-n" cx={X(z)} cy={7.5} r={3} />}
    </svg>
  );
}

"use client";

// Generisk tegning af Quants analyser (stats, hist, line, bands, scatter, matrix).
// Bevidst neutrale farver: intet må ligne et købs-/salgssignal. Usikkerhed (interval/SE) står ved tallet.

import { useRef, type ReactNode } from "react";
import { cls, isNum } from "@/lib/format";
import { toCsv, type CsvCell } from "@/lib/screens";
import { useSize } from "../charts";
import { Panel } from "../panels";
import type { AnalysisPanel as Analysis, AnalysisPanel as StockAnalysis, AnalysisView, ViewColor } from "@/lib/quant/equity/types";

// v2 (monokrom): hovedserien er hvid, sammenligning/interval grå. Nøglenavnene følger Quants ViewColor.
const C = {
  grid: "#1c1c1f",
  faint: "#8c8c93",
  dim: "#a8a8ae",
  amber: "#f4f4f5",
  blue: "#8c8c93",
  txt: "#e4e4e7",
};
const COLOR: Record<ViewColor, string> = { amber: C.amber, blue: C.blue, up: C.blue, dn: C.dim, dim: C.dim };

type StatsRow = Extract<AnalysisView, { kind: "stats" }>["rows"][number];

/** Punktum som decimaltegn på skærmen som resten af terminalen; komma kun i CSV (toCsv). */
const f = (v: number, d: number) => v.toFixed(d);
function unitText(u: StatsRow["unit"]) {
  return u === "%" ? "%" : u === "x" ? "×" : u === "dage" ? " d" : "";
}
export function statText(r: StatsRow): string {
  if (r.value === null || r.value === undefined) return "–";
  if (typeof r.value === "string") return r.value;
  const d = r.digits ?? 2;
  return `${f(r.value, d)}${unitText(r.unit)}`;
}
function uncText(r: StatsRow): string | null {
  const d = r.digits ?? 2;
  if (r.ci && isNum(r.ci[0]) && isNum(r.ci[1])) return `[${f(r.ci[0], d)} – ${f(r.ci[1], d)}]`;
  if (isNum(r.se)) return `± ${f(r.se, d)} SE`;
  return null;
}

function Stats({ rows }: { rows: StatsRow[] }) {
  return (
    <dl className="sa-stats">
      {rows.map((r) => {
        const unc = uncText(r);
        return (
          <div key={r.label} className="sa-stat" title={r.hint}>
            <dt>{r.label}</dt>
            <dd>
              <b className={r.tone === "amber" ? "amber" : undefined}>{statText(r)}</b>
              {unc && <span className="sa-unc">{unc}</span>}
              {r.hint && <span className="sa-hint">{r.hint}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Frame({ height = 150, label, children }: { height?: number; label: string; children: (w: number, h: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  return (
    <div ref={ref} style={{ height }} className="sa-svg">
      {w > 60 && (
        <svg width={w} height={height} role="img" aria-label={label}>
          {children(w, height)}
        </svg>
      )}
    </div>
  );
}

function extent(vals: (number | null)[], extra: number[] = []) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of [...vals, ...extra]) {
    if (!isNum(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) return [0, 1];
  const p = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1;
  return [lo - p, hi + p];
}

const tickFmt = (v: number, span: number) => f(v, span >= 20 ? 0 : span >= 2 ? 1 : 2);

function Axes({ w, h, pad, lo, hi, labels, unit }: { w: number; h: number; pad: P; lo: number; hi: number; labels: string[]; unit?: string }) {
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);
  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const step = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor((w - pad.l) / 70))));
  const X = (i: number) => pad.l + (i / Math.max(1, labels.length - 1)) * (w - pad.l - pad.r);
  return (
    <g fontSize="9" fill={C.faint}>
      {ticks.map((v, i) => (
        <g key={i}>
          <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke={C.grid} />
          <text x={pad.l - 4} y={Y(v) + 3} textAnchor="end">
            {tickFmt(v, hi - lo)}
          </text>
        </g>
      ))}
      {labels.map((l, i) =>
        i % step === 0 ? (
          <text key={i} x={X(i)} y={h - 3} textAnchor="middle">
            {/^\d{4}-\d{2}-\d{2}$/.test(l) ? l.slice(2, 7) : l}
          </text>
        ) : null,
      )}
      {unit && (
        <text x={pad.l} y={9} fill={C.dim}>
          {unit}
        </text>
      )}
    </g>
  );
}

type P = { l: number; r: number; t: number; b: number };
const PAD: P = { l: 38, r: 8, t: 14, b: 14 };

function pathOf(v: (number | null)[], X: (i: number) => number, Y: (v: number) => number) {
  let d = "";
  let pen = false;
  v.forEach((x, i) => {
    if (!isNum(x)) return void (pen = false);
    d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(x).toFixed(1)}`;
    pen = true;
  });
  return d;
}

/** Valgfrie lodrette markører på en linje med kategoriakse (fx OOS-edge på PASS-kurven). `i` er et (evt. brøk-)indeks i `d`. */
export type XMark = { i: number; label: string; color?: ViewColor };
export type LineView = Extract<AnalysisView, { kind: "line" }> & { xMarks?: XMark[] };

function Line({ v }: { v: LineView }) {
  const refs = v.refLines ?? [];
  const [lo, hi] = extent(
    v.series.flatMap((s) => s.v),
    refs.map((r) => r.y),
  );
  const n = v.d.length;
  return (
    <>
      <Frame label={v.series.map((s) => s.name).join(", ")}>
        {(w, h) => {
          const X = (i: number) => PAD.l + (i / Math.max(1, n - 1)) * (w - PAD.l - PAD.r);
          const Y = (x: number) => PAD.t + (1 - (x - lo) / (hi - lo)) * (h - PAD.t - PAD.b);
          return (
            <>
              <Axes w={w} h={h} pad={PAD} lo={lo} hi={hi} labels={v.d} unit={v.unit} />
              {refs.map((r) => (
                <g key={r.label}>
                  <line x1={PAD.l} x2={w - PAD.r} y1={Y(r.y)} y2={Y(r.y)} stroke={C.faint} strokeDasharray="3 3" />
                  <text x={w - PAD.r - 2} y={Y(r.y) - 3} textAnchor="end" fontSize="9" fill={C.faint}>
                    {r.label}
                  </text>
                </g>
              ))}
              {(v.xMarks ?? []).map((m) => (
                <g key={m.label}>
                  <line x1={X(m.i)} x2={X(m.i)} y1={PAD.t} y2={h - PAD.b} stroke={COLOR[m.color ?? "blue"]} strokeDasharray="2 3" />
                  <text x={X(m.i) + 3} y={PAD.t + 8} fontSize="9" fill={COLOR[m.color ?? "blue"]}>
                    {m.label}
                  </text>
                </g>
              ))}
              {v.series.map((s) => (
                <path key={s.name} d={pathOf(s.v, X, Y)} fill="none" stroke={COLOR[s.color ?? "amber"]} strokeWidth="1.2" />
              ))}
            </>
          );
        }}
      </Frame>
      {v.series.length > 1 && <Legend items={v.series.map((s) => [s.name, COLOR[s.color ?? "amber"]])} />}
    </>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="legend sa-legend">
      {items.map(([n, c]) => (
        <span key={n}>
          <i style={{ background: c }} />
          {n}
        </span>
      ))}
    </div>
  );
}

function Bands({ v }: { v: Extract<AnalysisView, { kind: "bands" }> }) {
  const [lo, hi] = extent([...v.lo, ...v.hi, ...v.mid]);
  const n = v.d.length;
  return (
    <>
      <Frame label="Prognose med 95 %-interval">
        {(w, h) => {
          const X = (i: number) => PAD.l + (i / Math.max(1, n - 1)) * (w - PAD.l - PAD.r);
          const Y = (x: number) => PAD.t + (1 - (x - lo) / (hi - lo)) * (h - PAD.t - PAD.b);
          const idx = v.d.map((_, i) => i).filter((i) => isNum(v.lo[i]) && isNum(v.hi[i]));
          const area =
            idx.map((i, k) => `${k ? "L" : "M"}${X(i).toFixed(1)},${Y(v.hi[i] as number).toFixed(1)}`).join("") +
            [...idx].reverse().map((i) => `L${X(i).toFixed(1)},${Y(v.lo[i] as number).toFixed(1)}`).join("") +
            "Z";
          return (
            <>
              <Axes w={w} h={h} pad={PAD} lo={lo} hi={hi} labels={v.d} unit={v.unit} />
              {idx.length > 1 && <path d={area} fill={C.blue} opacity="0.16" />}
              <path d={pathOf(v.mid, X, Y)} fill="none" stroke={C.amber} strokeWidth="1.3" />
            </>
          );
        }}
      </Frame>
      <Legend
        items={[
          ["Prognose", C.amber],
          ["95 %-interval", "rgba(140,140,147,0.45)"],
        ]}
      />
    </>
  );
}

function Hist({ v }: { v: Extract<AnalysisView, { kind: "hist" }> }) {
  const bins = v.bins;
  if (!bins.length) return null;
  const max = Math.max(1, ...bins.map((b) => Math.max(b.n, b.ref ?? 0)));
  const hasRef = bins.some((b) => isNum(b.ref));
  return (
    <>
      <Frame label="Fordeling af afkast">
        {(w, h) => {
          const pad = { l: 8, r: 8, t: 10, b: 14 };
          const lo = bins[0].x0;
          const hi = bins[bins.length - 1].x1;
          const X = (x: number) => pad.l + ((x - lo) / (hi - lo || 1)) * (w - pad.l - pad.r);
          const H = h - pad.t - pad.b;
          const Y = (n: number) => pad.t + H - (n / max) * H;
          const ref = bins.map((b, i) => `${i ? "L" : "M"}${X((b.x0 + b.x1) / 2).toFixed(1)},${Y(b.ref ?? 0).toFixed(1)}`).join("");
          const span = hi - lo;
          return (
            <>
              {bins.map((b, i) => (
                <rect key={i} x={X(b.x0) + 0.5} y={Y(b.n)} width={Math.max(1, X(b.x1) - X(b.x0) - 1)} height={pad.t + H - Y(b.n)} fill={C.dim} opacity="0.75">
                  <title>{`${f(b.x0, 2)} … ${f(b.x1, 2)}${v.unit ? " " + v.unit : ""}: ${b.n}${isNum(b.ref) ? ` (normal: ${f(b.ref, 1)})` : ""}`}</title>
                </rect>
              ))}
              {hasRef && <path d={ref} fill="none" stroke={C.amber} strokeWidth="1.2" />}
              {lo < 0 && hi > 0 && <line x1={X(0)} x2={X(0)} y1={pad.t} y2={pad.t + H} stroke={C.faint} strokeDasharray="2 2" />}
              {[lo, lo / 2, 0, hi / 2, hi]
                .filter((x) => x >= lo && x <= hi)
                .map((x, i) => (
                  <text key={i} x={X(x)} y={h - 3} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} fontSize="9" fill={C.faint}>
                    {tickFmt(x, span)}
                  </text>
                ))}
            </>
          );
        }}
      </Frame>
      <Legend
        items={[
          [`Observeret${v.unit ? " (" + v.unit + ")" : ""}`, C.dim],
          ...(hasRef ? ([["Normalfordeling", C.amber]] as [string, string][]) : []),
        ]}
      />
    </>
  );
}

function Scatter({ v }: { v: Extract<AnalysisView, { kind: "scatter" }> }) {
  const [xlo, xhi] = extent(v.x);
  const [ylo, yhi] = extent(v.y);
  return (
    <Frame height={170} label={`${v.yLabel} mod ${v.xLabel}`}>
      {(w, h) => {
        const pad = { l: 38, r: 8, t: 12, b: 18 };
        const X = (x: number) => pad.l + ((x - xlo) / (xhi - xlo)) * (w - pad.l - pad.r);
        const Y = (y: number) => pad.t + (1 - (y - ylo) / (yhi - ylo)) * (h - pad.t - pad.b);
        return (
          <>
            <Axes w={w} h={h - 4} pad={pad} lo={ylo} hi={yhi} labels={[]} />
            {xlo < 0 && xhi > 0 && <line x1={X(0)} x2={X(0)} y1={pad.t} y2={h - pad.b} stroke={C.grid} />}
            {v.x.map((x, i) => (
              <circle key={i} cx={X(x)} cy={Y(v.y[i])} r="1.6" fill={C.blue} opacity="0.45" />
            ))}
            {v.fit && (
              <line
                x1={X(xlo)}
                x2={X(xhi)}
                y1={Y(v.fit.intercept + v.fit.slope * xlo)}
                y2={Y(v.fit.intercept + v.fit.slope * xhi)}
                stroke={C.amber}
                strokeWidth="1.3"
              />
            )}
            <text x={w - pad.r} y={h - 3} textAnchor="end" fontSize="9" fill={C.dim}>
              {v.xLabel} →
            </text>
            <text x={pad.l + 2} y={9} fontSize="9" fill={C.dim}>
              ↑ {v.yLabel}
            </text>
          </>
        );
      }}
    </Frame>
  );
}

/** Divergerende, men neutral skala (v2): fyldt hvid (positiv) / skraveret hvid (negativ); styrken følger |værdi|.
 *  Højst 0.28 dækning, så tallet i cellen stadig har kontrast ≥ 4.5:1. */
function heat(v: number, min: number, max: number) {
  const t = Math.max(-1, Math.min(1, v >= 0 ? v / (max || 1) : -v / (min || -1)));
  const a = (0.04 + Math.abs(t) * 0.24).toFixed(2);
  return t >= 0 ? `rgba(244,244,245,${a})` : `repeating-linear-gradient(135deg, rgba(244,244,245,${(Number(a) * 1.6).toFixed(2)}) 0 1.2px, transparent 1.2px 3.6px)`;
}

function Matrix({ v }: { v: Extract<AnalysisView, { kind: "matrix" }> }) {
  const n = v.labels.length;
  return (
    <div className="sa-matrix-wrap">
      <table className="sa-matrix" aria-label="Korrelationsmatrix">
        <thead>
          <tr>
            <th />
            {v.labels.map((l) => (
              <th key={l} scope="col">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {v.labels.map((row, i) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {Array.from({ length: n }, (_, j) => {
                const x = v.m[i]?.[j];
                return (
                  <td key={j} style={{ background: isNum(x) ? heat(x, v.min, v.max) : undefined }} title={`${row} / ${v.labels[j]}: ${isNum(x) ? f(x, 2) : "–"}`}>
                    {isNum(x) ? f(x, 2).replace(/^(-?)0\./, "$1.") : "–"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ViewBody({ v }: { v: AnalysisView }) {
  switch (v.kind) {
    case "stats":
      return <Stats rows={v.rows} />;
    case "line":
      return <Line v={v} />;
    case "bands":
      return <Bands v={v} />;
    case "hist":
      return <Hist v={v} />;
    case "scatter":
      return <Scatter v={v} />;
    case "matrix":
      return <Matrix v={v} />;
    default:
      return null;
  }
}

/** Analysens tal som CSV-rækker (stats-rækker og serier). Bruges af CSV-knappen pr. panel. */
export function analysisCsv(a: StockAnalysis): { header: string[]; rows: CsvCell[][] } {
  const rows: CsvCell[][] = [];
  for (const v of a.views) {
    if (v.kind === "stats") for (const r of v.rows) rows.push([a.title, r.label, typeof r.value === "number" ? r.value : (r.value ?? null), r.unit ?? "", r.ci?.[0] ?? null, r.ci?.[1] ?? null, r.se ?? null]);
    if (v.kind === "line") for (const s of v.series) v.d.forEach((d, i) => rows.push([a.title, `${s.name} ${d}`, s.v[i], v.unit ?? "", null, null, null]));
    if (v.kind === "bands") v.d.forEach((d, i) => rows.push([a.title, `Prognose ${d}`, v.mid[i], v.unit ?? "", v.lo[i], v.hi[i], null]));
    if (v.kind === "hist") for (const b of v.bins) rows.push([a.title, `Bin ${b.x0.toFixed(3)}..${b.x1.toFixed(3)}`, b.n, "antal", null, null, null]);
    if (v.kind === "matrix") v.labels.forEach((r, i) => v.labels.forEach((c, j) => rows.push([a.title, `${r}/${c}`, v.m[i]?.[j] ?? null, "", null, null, null])));
    if (v.kind === "scatter") v.x.forEach((x, i) => rows.push([a.title, `${v.xLabel}=${x}`, v.y[i], v.yLabel, null, null, null]));
  }
  return { header: ["Analyse", "Mål", "Værdi", "Enhed", "95 % lav", "95 % høj", "SE"], rows };
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Ét analysepanel med CSV-knap og pæne tilstande (for lidt data, venter, ingen model). Bruges af aktiesiden og FX-skærmene. */
export function AnalysisCard({ a, file, extra }: { a: Analysis; file: string; extra?: string }) {
  const csv = () => {
    const { header, rows } = analysisCsv(a);
    download(`${file}-${a.id}.csv`, toCsv(header, rows));
  };
  return (
    <Panel
      title={a.title.toUpperCase()}
      className={cls("st-a", extra, `st-${a.id}`)}
      right={
        a.status === "ok" && a.views.length ? (
          <button className="btn sm" onClick={csv} title="Hent analysens tal som CSV">
            ⤓ CSV
          </button>
        ) : undefined
      }
    >
      {a.status === "insufficient" && a.views.length === 0 ? (
        <div className="st-insuf">
          <div className="big-idle">{reasonTitle(a)}</div>
          <div className="dim">{a.note ?? "Der er ikke nok kurshistorik til denne analyse endnu."}</div>
        </div>
      ) : a.views.length === 0 && (a.reason === "no-benchmark" || a.reason === "no-data" || a.reason === "no-convergence") ? (
        <div className="st-insuf">
          <div className="big-idle">{reasonTitle(a)}</div>
          <div className="dim">
            {a.note ?? (a.reason === "no-benchmark" ? `Kurserne for SPY hentes ved næste natlige opdatering. Derefter vises sammenligningen her.` : "")}
          </div>
        </div>
      ) : a.status === "error" ? (
        <div className="st-insuf">
          <div className="dn">Analysen kunne ikke beregnes.</div>
          {a.note && <div className="dim">{a.note}</div>}
        </div>
      ) : (
        <>
          {a.status !== "ok" && <div className="st-insuf-h">{reasonTitle(a)}</div>}
          {a.views.map((v, i) => (
            <div key={i} className={cls("st-view", `st-${v.kind}`)}>
              <ViewBody v={v} />
            </div>
          ))}
          {a.note && <p className="note st-note">{a.note}</p>}
        </>
      )}
    </Panel>
  );
}

/** Overskrift ud fra Quants årsagskode (neutral, ingen fejlfarve for ventetilstande) */
export const reasonTitle = (a: Analysis) =>
  a.reason === "no-convergence"
    ? "MODEL KONVERGEREDE IKKE"
    : a.reason === "no-benchmark"
      ? "VENTER PÅ BENCHMARK"
      : a.reason === "no-data"
        ? "INGEN DATA ENDNU"
        : "FOR LIDT DATA";


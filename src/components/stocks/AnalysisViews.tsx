"use client";

// Quants analyser som tegninger (nøgletal, fordeling, linjer, prognose, punkter og matrix).
// Bevidst uden vurdering: intet må ligne et købs- eller salgssignal. Det usikre spænd står ved tallet.

import { decimals, linePath, niceStep, scale, ticks } from "@/lib/drawing";
import { cls, dk, isNum, signed } from "@/lib/format";
import type { AnalysisPanel as Analysis, AnalysisPanel as StockAnalysis, AnalysisView, ViewColor } from "@/lib/quant/equity/types";
import { toCsv, type CsvCell } from "@/lib/screens";
import { Drawing, Line as Stroke, Path, Text } from "../drawing";
import { Profile } from "../drawing/Profile";
import { Panel } from "../panels";
import { heatTone } from "./tal";

type StatsRow = Extract<AnalysisView, { kind: "stats" }>["rows"][number];
type Of<K extends AnalysisView["kind"]> = Extract<AnalysisView, { kind: K }>;

const unitText = (u: StatsRow["unit"]) => (u === "%" ? "%" : u === "x" ? "×" : u === "dage" ? " days" : "");
export function statText(r: StatsRow): string {
  if (r.value === null || r.value === undefined) return "–";
  if (typeof r.value === "string") return r.value;
  if (r.unit === "R") return `${signed(r.value, r.digits ?? 2)} R`;
  return `${dk(r.value, r.digits ?? 2)}${unitText(r.unit)}`;
}
function uncText(r: StatsRow): string | null {
  const d = r.digits ?? 2;
  const show = r.unit === "R" ? signed : dk;
  if (r.ci && isNum(r.ci[0]) && isNum(r.ci[1])) return `(${show(r.ci[0], d)} to ${show(r.ci[1], d)})`;
  if (isNum(r.se)) return `± ${dk(r.se, d)}`;
  return null;
}

function Stats({ rows }: { rows: StatsRow[] }) {
  return (
    <dl className="sa-stats">
      {rows.map((r) => {
        const unc = uncText(r);
        // Quant peger tallet ud. Rammen siger "læg mærke til det"; omvendt er kun til noget, der skal gøres.
        const note = r.tone === "amber";
        return (
          <div key={r.label} title={r.hint}>
            <dt>{r.label}</dt>
            <dd>
              <b className={note ? "chip" : undefined} title={note ? "Take note of this number" : undefined}>
                {statText(r)}
                {note && <span className="sr">, take note</span>}
              </b>
              {unc && <span title={r.ci ? "95% interval" : "Standard error"}>{unc}</span>}
              {r.hint && <small>{r.hint}</small>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Så mange decimaler, at udslaget kan ses, også når alle tal er små */
function digits(v: (number | null)[]): number {
  const n = v.filter(isNum);
  if (!n.length) return 2;
  const span = Math.max(...n) - Math.min(...n);
  return Math.min(4, Math.max(span >= 50 ? 0 : span >= 5 ? 1 : 2, decimals(niceStep(span || 1, 4))));
}
const withUnit = (u?: string) => (u ? (u === "×" || u === "%" ? u : ` ${u}`) : "");

/** Valgfrie lodrette markører på en linje med kategoriakse (fx OOS-edge på PASS-kurven). `i` er et (evt. brøk-)indeks i `d`. */
export type XMark = { i: number; label: string; color?: ViewColor };
export type LineView = Of<"line"> & { xMarks?: XMark[] };

/** Første serie i hvid er analysens egen. Resten er til sammenligning. */
function Line({ v }: { v: LineView }) {
  const d = digits(v.series.flatMap((s) => s.v));
  const u = withUnit(v.unit);
  const main = Math.max(
    0,
    v.series.findIndex((s) => (s.color ?? "amber") === "amber"),
  );
  // Målet: fra nul, ellers fra den eneste reference, til det sidste punkt. Uden en reference tegnes intet mål.
  const nums = v.series.length === 1 ? v.series[0].v.filter(isNum) : [];
  const to = nums[nums.length - 1];
  const ref = v.refLines?.find((r) => r.y === 0) ?? (v.refLines?.length === 1 ? v.refLines[0] : undefined);
  // Kan navnet på en reference ramme en kurve, og ved et mærke, står navnet under tegningen, ikke oven i den
  const many = v.series.length > 1 || v.refLines?.length === 1;
  const inR = v.d.length > 0 && v.d.every((x) => x.endsWith(" R"));
  const under = [
    ...(inR ? ["Across: the true E[R] in R"] : []),
    ...(many ? (v.refLines ?? []).filter((r) => r.label && r.y !== 0).map((r) => `Dashed line: ${r.label} (${dk(r.y, r.y >= 10 ? 0 : d)})`) : []),
    ...(v.xMarks ?? []).map((m) => `Vertical line: ${m.label}`),
  ];
  const time = /^\d{4}-/.test(v.d[0] ?? "");
  return (
    <>
    <Profile
      label={v.series.map((s) => s.name).join(", ")}
      x={inR ? v.d.map((x) => x.slice(0, -2)) : v.d}
      xName={inR ? "E[R]" : undefined}
      series={v.series.map((s, i) => ({ name: s.name, v: s.v, main: i === main }))}
      refs={v.refLines?.map((r) => ({ y: r.y, label: many ? "" : r.label, kind: r.y === 0 ? "zero" : "target" }))}
      marks={v.xMarks?.map((m) => ({ i: m.i, label: "", left: m.i > v.d.length / 2 }))}
      fmt={(x) => dk(x, d) + u}
      measure={time && nums.length > 1 && ref && to !== ref.y ? { from: ref.y, to, text: [`${signed(to - ref.y, d)}${u}`, ref.y === 0 ? "" : `from ${ref.label}`], title: `Last point measured from ${ref.label && ref.y !== 0 ? ref.label : "zero"}` } : null}
      height={180}
    />
      {under.length > 0 && <p className="note">{under.join(". ")}</p>}
    </>
  );
}

function Bands({ v }: { v: Of<"bands"> }) {
  const d = digits([...v.lo, ...v.hi]);
  const u = withUnit(v.unit);
  return <Profile label="Forecast with 95% interval" x={v.d} series={[{ name: "Forecast", v: v.mid, main: true }]} band={{ lo: v.lo, hi: v.hi, name: "95% interval" }} fmt={(x) => dk(x, d) + u} height={180} />;
}

function Hist({ v }: { v: Of<"hist"> }) {
  const bins = v.bins;
  if (!bins.length) return null;
  const max = Math.max(1, ...bins.map((b) => Math.max(b.n, b.ref ?? 0)));
  const hasRef = bins.some((b) => isNum(b.ref));
  const lo = bins[0].x0;
  const hi = bins[bins.length - 1].x1;
  return (
    <>
      <div className="pf-key">
        <span>
          <i className="sa-bar" />
          Observed{v.unit ? ` in ${v.unit}` : ""}
        </span>
        {hasRef && (
          <span>
            <svg width={20} height={8} aria-hidden>
              <line className="dw-l dw-trade" x1={0} x2={20} y1={4} y2={4} />
            </svg>
            Normal distribution
          </span>
        )}
      </div>
      <Drawing height={170} label={`Distribution of returns from ${dk(lo, 2)} to ${dk(hi, 2)}${withUnit(v.unit)}`}>
        {({ w, h }) => {
          const X = scale(lo, hi, 4, w - 4);
          const y1 = h - 22;
          const Y = scale(0, max, y1, 6);
          const step = niceStep(hi - lo, Math.max(3, Math.round(w / 80)));
          return (
            <>
              {bins.map((b, i) => (
                <rect key={i} className="sa-bin" x={X(b.x0) + 0.5} y={Y(b.n)} width={Math.max(1, X(b.x1) - X(b.x0) - 1)} height={y1 - Y(b.n)}>
                  <title>{`${dk(b.x0, 2)} to ${dk(b.x1, 2)}${withUnit(v.unit)}: ${b.n}${isNum(b.ref) ? ` (normal: ${dk(b.ref, 1)})` : ""}`}</title>
                </rect>
              ))}
              {hasRef && <Path d={linePath(bins.map((b) => [X((b.x0 + b.x1) / 2), Y(b.ref ?? 0)]))} kind="trade" />}
              {lo < 0 && hi > 0 && <Stroke x1={X(0)} x2={X(0)} y1={6} y2={y1} kind="centre" />}
              <Stroke x1={4} x2={w - 4} y1={y1} y2={y1} />
              {ticks(lo, hi, step)
                .filter((x) => X(x) > 14 && X(x) < w - 14)
                .map((x) => (
                  <g key={x}>
                    <Stroke x1={X(x)} x2={X(x)} y1={y1} y2={y1 + 4} />
                    <Text x={X(x)} y={h - 8} anchor="middle" tone="dim">
                      {dk(x, decimals(step))}
                    </Text>
                  </g>
                ))}
            </>
          );
        }}
      </Drawing>
    </>
  );
}

const range = (v: number[]) => {
  const n = v.filter(isNum);
  if (!n.length) return [0, 1];
  const [a, b] = [Math.min(...n), Math.max(...n)];
  const air = (b - a) * 0.06 || 1;
  return [a - air, b + air];
};

function Scatter({ v }: { v: Of<"scatter"> }) {
  const [xlo, xhi] = range(v.x);
  const [ylo, yhi] = range(v.y);
  return (
    <Drawing height={210} label={`${v.yLabel} against ${v.xLabel}, ${v.x.length} points${v.fit ? `. Slope ${dk(v.fit.slope, 2)}` : ""}`}>
      {({ w, h }) => {
        const X = scale(xlo, xhi, 40, w - 6);
        const Y = scale(ylo, yhi, h - 40, 22);
        const ys = niceStep(yhi - ylo, 4);
        const xs = niceStep(xhi - xlo, Math.max(3, Math.round(w / 90)));
        return (
          <>
            {ticks(ylo, yhi, ys).map((y) => (
              <g key={y}>
                <Stroke x1={40} x2={w - 6} y1={Y(y)} y2={Y(y)} kind={y === 0 ? "centre" : "hair"} className={y === 0 ? undefined : "dw-grid"} />
                <Text x={33} y={Y(y)} anchor="end" tone="dim">
                  {dk(y, decimals(ys))}
                </Text>
              </g>
            ))}
            {xlo < 0 && xhi > 0 && <Stroke x1={X(0)} x2={X(0)} y1={22} y2={h - 40} kind="centre" />}
            <path className="sa-dots" d={v.x.map((x, i) => (isNum(x) && isNum(v.y[i]) ? `M${X(x).toFixed(1)},${Y(v.y[i]).toFixed(1)}h0` : "")).join("")} />
            {v.fit && <Stroke x1={X(xlo)} x2={X(xhi)} y1={Y(v.fit.intercept + v.fit.slope * xlo)} y2={Y(v.fit.intercept + v.fit.slope * xhi)} kind="trade" />}
            {ticks(xlo, xhi, xs).map((x) => (
              <Text key={x} x={X(x)} y={h - 28} anchor="middle" tone="dim">
                {dk(x, decimals(xs))}
              </Text>
            ))}
            <Text x={0} y={8}>
              {v.yLabel}
            </Text>
            <Text x={w - 6} y={h - 10} anchor="end">
              {v.xLabel}
            </Text>
          </>
        );
      }}
    </Drawing>
  );
}

function Matrix({ v }: { v: Of<"matrix"> }) {
  const max = Math.max(Math.abs(v.min), Math.abs(v.max));
  return (
    <div className="scr-x">
      <table className="sa-matrix" aria-label="Correlation matrix">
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
              {v.labels.map((col, j) => {
                const x = v.m[i]?.[j];
                return (
                  <td key={col} style={heatTone(x, max)} title={`${row} and ${col}: ${isNum(x) ? dk(x, 2) : "–"}`}>
                    {isNum(x) ? dk(x, 2) : "–"}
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
    if (v.kind === "stats") for (const r of v.rows) rows.push([a.title, r.label, typeof r.value === "number" ? r.value : (r.value ?? null), r.unit === "dage" ? "days" : (r.unit ?? ""), r.ci?.[0] ?? null, r.ci?.[1] ?? null, r.se ?? null]);
    if (v.kind === "line") for (const s of v.series) v.d.forEach((d, i) => rows.push([a.title, `${s.name} ${d.replace("−", "-")}`, s.v[i], v.unit ?? "", null, null, null]));
    if (v.kind === "bands") v.d.forEach((d, i) => rows.push([a.title, `Forecast ${d}`, v.mid[i], v.unit ?? "", v.lo[i], v.hi[i], null]));
    if (v.kind === "hist") for (const b of v.bins) rows.push([a.title, `Bin ${b.x0.toFixed(3)}..${b.x1.toFixed(3)}`, b.n, "count", null, null, null]);
    if (v.kind === "matrix") v.labels.forEach((r, i) => v.labels.forEach((c, j) => rows.push([a.title, `${r}/${c}`, v.m[i]?.[j] ?? null, "", null, null, null])));
    if (v.kind === "scatter") v.x.forEach((x, i) => rows.push([a.title, `${v.xLabel}=${x}`, v.y[i], v.yLabel, null, null, null]));
  }
  return { header: ["Analysis", "Measure", "Value", "Unit", "95% low", "95% high", "SE"], rows };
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
      title={a.title}
      className={cls("st-a", extra, `st-${a.id}`)}
      right={
        a.status === "ok" && a.views.length ? (
          <button className="btn sm" onClick={csv} title="Save the analysis numbers as CSV">
            CSV
          </button>
        ) : undefined
      }
    >
      {a.status === "insufficient" && a.views.length === 0 ? (
        <div className="sa-idle">
          <div className="big-idle">{reasonTitle(a)}</div>
          <div className="dim">{a.note ?? "There is not enough price history for this analysis yet."}</div>
        </div>
      ) : a.views.length === 0 && (a.reason === "no-benchmark" || a.reason === "no-data" || a.reason === "no-convergence") ? (
        <div className="sa-idle">
          <div className="big-idle">{reasonTitle(a)}</div>
          <div className="dim">
            {a.note ?? (a.reason === "no-benchmark" ? "Prices for SPY are loaded at the next nightly update. The comparison is shown here after that." : "")}
          </div>
        </div>
      ) : a.status === "error" ? (
        <div className="sa-idle">
          <div className="white">The analysis could not be calculated.</div>
          {a.note && <div className="dim">{a.note}</div>}
        </div>
      ) : (
        <>
          {a.status !== "ok" && <div className="dim">{reasonTitle(a)}</div>}
          {a.views.map((v, i) => (
            <div key={i} className={cls("st-view", `st-${v.kind}`)}>
              <ViewBody v={v} />
            </div>
          ))}
          {a.note && <p className="note">{a.note}</p>}
        </>
      )}
    </Panel>
  );
}

/** Overskrift ud fra Quants årsagskode (neutral, ingen fejlfarve for ventetilstande) */
export const reasonTitle = (a: Analysis) =>
  a.reason === "no-convergence"
    ? "The model did not converge"
    : a.reason === "no-benchmark"
      ? "Waiting for the benchmark"
      : a.reason === "no-data"
        ? "No data yet"
        : "Too little data";


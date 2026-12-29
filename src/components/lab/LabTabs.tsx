"use client";

// Lab: indholdet af fanerne 2–6: 3D-overflade, forløb, beslutningstid, runde 4 og protokol.
// Kun information: intet her ændrer signal, parametre eller sizing. Status kommer altid fra Quant.

import { useMemo, useState, type ReactNode } from "react";
import { cls, dayYear, dk, isNum } from "@/lib/format";
import { MONITOR } from "@/lib/quant/forward/monitor";
import { toCsv } from "@/lib/screens";
import { Profile } from "../drawing/Profile";
import { axisDays, monthYear, signed } from "../personal/format";
import { download } from "../stocks/AnalysisViews";
import { CrossSection } from "./CrossSection";
import { Candidate, Idle } from "./LabCards";
import { bounds, durationText, llrPath, obsWord, perYearOf, sortCandidates, STATUS_LABEL, UNIT_FULL, waitText, waldExpectedN } from "./logic";
import { FAMILY_LABEL, gateChecks, GATES, type ProtocolText, type Round4Summary } from "./round4";
import { Surface3D } from "./surface/Surface3D";
import { niceTicks } from "./surface/project";
import {
  byFamily,
  C1_EDGE,
  C1_RATE,
  c1Row,
  candidateRates,
  decisionGrid,
  DECISION_SPRT,
  noStreamText,
  preSealSeries,
  sealedStreamOf,
  streamOfCandidate,
  yearsText,
  yearsToDecision,
  type SurfaceData,
  type SurfaceLoad,
} from "./surfaceData";
import { plain, val } from "./tal";
import type { LabCandidate } from "./types";

export { llrPath } from "./logic";

// På fladen er C1 grå og den valgte strøm hvid, som i diagrammerne ved siden af
const GREY = "#969696";
const INK = "#f4f4f4";

const years = yearsText;
/** Tierpotens på aksen: 0 → "1 year", 3 → "1,000 years" */
const yearsLabel = (v: number) => (v === 0 ? "1 year" : `${dk(10 ** v)} years`);
/** Tallet på akser og aflæsning, når enheden står i overskriften */
const yearNum = (v: number) => dk(v, v >= 10 ? 0 : 1);
const sharpe = (v: number) => signed(v, 2);

/** En del af arket med en overskrift */
function Part({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <div className="panel-h">
        <span className="t">{title}</span>
        {note && <span className="m">{note}</span>}
      </div>
      <div className="panel-b">{children}</div>
    </section>
  );
}
const Swatch = ({ color }: { color: string }) => <i style={{ background: color }} aria-hidden />;

export type SurfaceKind = "sharpe" | "tid";

export interface SurfaceSettings {
  persp: boolean;
  plane: boolean;
}

// ── 2) 3D-overflade ────────────────────────────────────────────────────────
export function SurfaceTab(props: {
  kind: SurfaceKind;
  surface: SurfaceLoad | null;
  surfaceBusy: boolean;
  onRetry: () => void;
  candidates: LabCandidate[];
  selected: LabCandidate | null;
  settings: SurfaceSettings;
  onSettings: (s: SurfaceSettings) => void;
  mock: boolean;
}) {
  if (props.kind === "tid") return <DecisionSurface {...props} />;
  const s = props.surface;
  if (!s) return <Idle role="status" title={props.surfaceBusy ? "The server is busy. One moment…" : "Loading the surface…"} />;
  if (s.state === "error")
    return (
      <Idle role="alert" title={s.error}>
        <button className="btn" onClick={props.onRetry}>
          Try again
        </button>
      </Idle>
    );
  if (s.state === "none")
    return (
      <Idle
        title="The Sharpe surface is not published yet"
        text={`Quant writes research/lab-surface.json with the rolling 12-month Sharpe for the 23 streams and C1. Until then you can see the surface with years to a decision (choose it in the Surface field).${s.bad ? ` The file had ${s.bad} invalid ${s.bad === 1 ? "part" : "parts"}.` : ""}`}
      />
    );
  return <SharpeSurface {...props} data={s.data} />;
}

function SharpeSurface(props: { data: SurfaceData; selected: LabCandidate | null; settings: SurfaceSettings; onSettings: (s: SurfaceSettings) => void; mock: boolean }) {
  const { data } = props;
  const order = useMemo(() => byFamily(data.streams), [data.streams]);
  const { streams, rows } = useMemo(
    () => ({ streams: order.map((k) => data.streams[k]), rows: order.map((k) => data.sharpe12[k]) }),
    [order, data.streams, data.sharpe12],
  );
  const c1 = c1Row(streams);
  const fromCandidate = streamOfCandidate(props.selected?.id ?? null, streams);
  const [picked, setPicked] = useState<number | null>(null);
  const sel = picked ?? (fromCandidate >= 0 ? fromCandidate : c1);
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const vals = rows.flatMap((r) => r.filter(isNum));
  const M = Math.min(3, Math.max(0.5, ...vals.map(Math.abs)));
  const grid = useMemo(() => ({ z: rows, lo: -M, hi: M }), [rows, M]);
  const n = data.months.length;
  const names = useMemo(() => data.months.map(monthYear), [data.months]);
  const xTicks = data.months.map((m, i) => (m.endsWith("-01") && Number(m.slice(0, 4)) % 2 === 0 ? i : -1)).filter((i) => i >= 0);
  const zTicks = niceTicks(-M, M, 4).map((v) => ({ v, label: dk(v, 1) }));
  const month = hover?.i ?? n - 1;
  const csv = () =>
    download(
      "lab-sharpe-surface.csv",
      toCsv(
        ["Stream", "Family", "Name", ...data.months],
        streams.map((s, j) => [s.id, s.family, s.label, ...rows[j]]),
      ),
    );
  return (
    <>
      <div className="lb-surf">
        <div className="lb-surf-m">
          <Surface3D
            title={`Rolling 12-month Sharpe, ${streams.length} streams, ${names[0]} to ${names[n - 1]}${props.mock ? " (test data)" : ""}`}
            grid={grid}
            xLabels={names}
            yLabels={streams.map((s) => s.id)}
            yNames={streams.map((s) => `${s.id} ${s.label} (${FAMILY_LABEL[s.family] ?? s.family})`)}
            xTicks={xTicks}
            yTicks={streams.map((_, j) => j)}
            zTicks={zTicks}
            xName="time"
            yName="stream"
            zName="Sharpe, 12 months"
            tone={(v) => v / (M * 0.7)}
            plane={props.settings.plane ? 0 : null}
            rows={[
              ...(c1 >= 0 ? [{ j: c1, color: GREY }] : []),
              ...(sel >= 0 && sel !== c1 ? [{ j: sel, color: INK }] : []),
            ]}
            valueText={(v) => `Sharpe ${sharpe(v)}`}
            ariaLabel={`3D surface: rolling 12-month Sharpe for ${streams.length} streams from ${names[0]} to ${names[n - 1]}. The grey line is C1, the white one is the chosen stream`}
            onPick={(_, j) => setPicked(j)}
            onPlane={(plane) => props.onSettings({ ...props.settings, plane })}
            onHover={setHover}
            persp={props.settings.persp}
            onPersp={(persp) => props.onSettings({ ...props.settings, persp })}
            fileName="lab-sharpe-surface.png"
          />
          <div className="lb-key">
            <span>
              <Swatch color={GREY} />
              {c1 >= 0 ? `${streams[c1].id} ${streams[c1].label}` : "C1 is missing"}
            </span>
            {sel >= 0 && sel !== c1 && (
              <span>
                <Swatch color={INK} />
                {streams[sel].id} {streams[sel].label} (click the surface to choose another)
              </span>
            )}
            {props.settings.plane && <span>The thin plane is Sharpe 0</span>}
          </div>
        </div>
        <div className="lb-surf-s">
          <Part title={`${sel >= 0 ? streams[sel].id : "–"} over time`} note="Sharpe, 12 months">
            <Profile
              label={`Rolling Sharpe for ${sel >= 0 ? streams[sel].id : "no stream"}${c1 >= 0 && sel !== c1 ? ` against ${streams[c1].id}` : ""}`}
              x={names}
              series={[
                ...(c1 >= 0 && sel !== c1 ? [{ name: streams[c1].id, v: rows[c1] }] : []),
                ...(sel >= 0 ? [{ name: streams[sel].id, v: rows[sel], main: true }] : []),
              ]}
              refs={[{ y: 0, label: "0", kind: "zero" }]}
              fmt={sharpe}
              height={210}
              cursor={hover?.i ?? null}
            />
          </Part>
          <Part title={`Cross-section ${names[month]}`} note="all streams in that month">
            <CrossSection month={names[month]} streams={streams} values={rows.map((r) => r[month] ?? null)} max={M} chosen={hover?.j ?? sel} c1={c1} onPick={setPicked} />
          </Part>
        </div>
      </div>
      <details className="lb-more">
        <summary>Show as a table</summary>
        <div className="scr-x">
          <table className="tbl static">
            <caption className="dim">Rolling 12-month Sharpe at the end of each year (all months are in the CSV file)</caption>
            <thead>
              <tr>
                <th scope="col">Stream</th>
                {data.months.map((m, i) => (m.endsWith("-12") || i === n - 1 ? <th key={m} scope="col">{names[i]}</th> : null))}
              </tr>
            </thead>
            <tbody>
              {streams.map((s, j) => (
                <tr key={s.id} className={cls(j === sel && "on")}>
                  <th scope="row" title={s.label}>
                    {s.id} <span className="dim">{s.label}</span>
                  </th>
                  {data.months.map((m, i) =>
                    m.endsWith("-12") || i === n - 1 ? <td key={m}>{isNum(rows[j][i]) ? sharpe(rows[j][i] as number) : "–"}</td> : null,
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn sm" onClick={csv}>
          CSV (all months)
        </button>
      </details>
    </>
  );
}

const EDGE_TICKS = [0, 8, 16, 24, 32];
const RATE_TICKS = [0, 8, 16, 24, 32];

function DecisionSurface(props: { candidates: LabCandidate[]; settings: SurfaceSettings; onSettings: (s: SurfaceSettings) => void }) {
  const dg = useMemo(() => decisionGrid(37, 37), []);
  const L = (y: number) => Math.log10(Math.min(2000, Math.max(0.5, y)));
  const grid = useMemo(() => ({ z: dg.years.map((r) => r.map(L)), lo: 0, hi: 3.3 }), [dg]);
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const rates = candidateRates(props.candidates).filter((c) => c.perYear >= 10 && c.perYear <= 100);
  const xw = (e: number) => (e - 0.01) / 0.09 - 0.5;
  const yw = (r: number) => (r - 10) / 90 - 0.5;
  const c1Years = yearsToDecision(C1_EDGE, C1_RATE);
  const rateIdx = (r: number) => (r - 10) / 2.5;
  const edgeIdx = (e: number) => (e - 0.01) / 0.0025;
  const csv = () =>
    download(
      "lab-decision-time.csv",
      toCsv(
        ["Trades per year", ...dg.edges.map((e) => `edge ${e.toFixed(4)} R`)],
        dg.rates.map((r, j) => [r, ...dg.years[j].map((y) => +y.toFixed(2))]),
      ),
    );
  const near = (j: number) => dg.rates[j];
  return (
    <>
      <div className="lb-surf">
        <div className="lb-surf-m">
          <Surface3D
            title={`Years to an SPRT decision (Wald E[N] under H1), σ ${plain(DECISION_SPRT.sigma)} R, α = β = ${plain(DECISION_SPRT.alpha)}`}
            grid={grid}
            xLabels={dg.edges.map((e) => `${dk(e, 3)} R`)}
            yLabels={dg.rates.map((r) => `${Math.round(r)}/year`)}
            yNames={dg.rates.map((r) => `${dk(r, 1)} trades a year`)}
            xTicks={EDGE_TICKS}
            yTicks={RATE_TICKS}
            zTicks={[0, 1, 2, 3].map((v) => ({ v, label: yearsLabel(v) }))}
            xName="true edge per trade"
            yName="trades per year"
            zName="years to a decision (log)"
            tone={(v) => -(v - 1)}
            ramp="mono"
            plane={null}
            points={[{ x: xw(C1_EDGE), y: yw(C1_RATE), v: L(c1Years), color: GREY, label: `C1, ${years(c1Years)}` }]}
            rowsAt={rates.map((c) => ({ yw: yw(c.perYear), values: dg.edges.map((e) => L(yearsToDecision(e, c.perYear))), color: INK }))}
            valueText={(v) => years(10 ** v)}
            ariaLabel={`3D surface: years to an SPRT decision by true edge (0.01 to 0.10 R) and trades per year (10 to 100). C1 is marked at ${C1_RATE} trades a year: ${years(c1Years)}`}
            onHover={setHover}
            persp={props.settings.persp}
            onPersp={(persp) => props.onSettings({ ...props.settings, persp })}
            fileName="lab-decision-time.png"
          />
          <div className="lb-key">
            <span>
              <Swatch color={GREY} />
              C1: edge {plain(C1_EDGE)} R (out of sample) at {C1_RATE} trades a year gives {years(c1Years)}
            </span>
            {rates.map((c) => (
              <span key={c.id}>
                <Swatch color={INK} />
                {c.id}: {dk(c.perYear, 0)} trades a year (line; the candidate&apos;s true edge is not known)
              </span>
            ))}
          </div>
        </div>
        <div className="lb-surf-s">
          <Part title="Years against trades per year" note={`edge ${plain(C1_EDGE)} R`}>
            <Profile
              label={`Years to a decision by trades per year at an edge of ${plain(C1_EDGE)} R`}
              x={dg.rates.map((r) => `${Math.round(r)}`)}
              xName="Trades per year"
              series={[{ name: "Years", v: dg.rates.map((r) => yearsToDecision(C1_EDGE, r)), main: true }]}
              log
              marks={[{ i: rateIdx(C1_RATE), label: `C1 ${C1_RATE}/year` }]}
              fmt={yearNum}
              height={210}
              cursor={hover?.j ?? null}
            />
          </Part>
          <Part title="Years against edge" note={`${hover ? Math.round(near(hover.j)) : C1_RATE} trades per year`}>
            <Profile
              label="Years to a decision by the true edge per trade"
              x={dg.edges.map((e) => dk(e, 3))}
              xName="Edge"
              series={[{ name: "Years", v: dg.edges.map((e) => yearsToDecision(e, hover ? near(hover.j) : C1_RATE)), main: true }]}
              log
              marks={[{ i: edgeIdx(C1_EDGE), label: "C1 edge" }]}
              fmt={yearNum}
              height={210}
              cursor={hover?.i ?? null}
            />
          </Part>
        </div>
      </div>
      <p className="lb-say">
        The bottleneck is the frequency: with C1&apos;s edge a decision takes about {years(c1Years)} at {C1_RATE} trades a year, but about{" "}
        {years(yearsToDecision(C1_EDGE, 100))} at 100. Each curve assumes that the edge is the true one; if it is smaller, it takes longer.
      </p>
      <details className="lb-more">
        <summary>Show as a table</summary>
        <div className="scr-x">
          <table className="tbl static">
            <caption className="dim">Years to an SPRT decision (H0: μ = 0 against H1: μ = edge; σ {plain(DECISION_SPRT.sigma)} R, α = β = {plain(DECISION_SPRT.alpha)})</caption>
            <thead>
              <tr>
                <th scope="col">Trades/year</th>
                {[0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1].map((e) => (
                  <th key={e} scope="col">
                    {dk(e, 2)} R
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[10, 20, 27, 40, 50, 75, 100].map((r) => (
                <tr key={r} className={cls(r === C1_RATE && "on")}>
                  <th scope="row">{r === C1_RATE ? `${r} (C1)` : r}</th>
                  {[0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1].map((e) => (
                    <td key={e}>{years(yearsToDecision(e, r))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn sm" onClick={csv}>
          CSV (the whole grid)
        </button>
      </details>
    </>
  );
}

// ── 3) Forløb ──────────────────────────────────────────────────────────────
export function ForloebTab({ c, surface, surfaceBusy }: { c: LabCandidate | null; surface: SurfaceLoad | null; surfaceBusy: boolean }) {
  if (!c) return <Idle title="No candidate chosen" text="Choose a candidate in the Candidate field." />;
  const h = c.history ?? [];
  return (
    <>
      <Candidate c={c} />
      {h.length < 2 ? (
        <Idle
          title={c.status === "skygge" ? "No forward data yet" : `${STATUS_LABEL[c.status]}, no forward progress`}
          text={
            c.status === "skygge"
              ? `${c.id} has ${c.progress.n} ${obsWord(c, c.progress.n)} after the seal on ${dayYear(c.sealedUtc.slice(0, 10))}. The curves are drawn when Quant has the first observations.`
              : `${c.id} is decided by Quant; there will be no more observations. The reason is at the top.`
          }
        />
      ) : (
        <ForwardCharts c={c} />
      )}
      <PreSealChart c={c} surface={surface} busy={surfaceBusy} />
    </>
  );
}

function ForwardCharts({ c }: { c: LabCandidate }) {
  const h = c.history ?? [];
  const x = axisDays(h.map((p) => p.date));
  const s = c.rule.sprt;
  const path = llrPath(c);
  const b = s ? bounds(s) : null;
  return (
    <div className="lb-two">
      <Part title="Running average" note={UNIT_FULL[c.unit]}>
        <Profile
          label={`${c.id}: running average in ${UNIT_FULL[c.unit]}`}
          x={x}
          series={[{ name: "Average", v: h.map((p) => p.cumMean), main: true }]}
          refs={
            s
              ? [
                  { y: s.mu0, label: `μ0 ${val(s.mu0, c.unit)}`, kind: s.mu0 === 0 ? "zero" : "limit" },
                  { y: s.mu1, label: `μ1 ${val(s.mu1, c.unit)}`, kind: "target" },
                ]
              : [{ y: 0, label: "0", kind: "zero" }]
          }
          fmt={(v) => val(v, c.unit)}
          height={230}
        />
      </Part>
      {s && b ? (
        path ? (
          <Part title="log-LR against the limits" note="by date">
            <Profile
              label={`${c.id}: log-LR between stop B ${signed(b.lower, 2)} and target A ${signed(b.upper, 2)}`}
              x={x}
              series={[{ name: "log-LR", v: path, main: true }]}
              refs={[
                { y: b.upper, label: `A ${signed(b.upper, 2)}, accept μ1`, kind: "target" },
                { y: 0, label: "0", kind: "zero" },
                { y: b.lower, label: `B ${signed(b.lower, 2)}, accept μ0`, kind: "limit" },
              ]}
              fmt={sharpe}
              height={230}
            />
          </Part>
        ) : (
          <Idle title="The log-LR path cannot be drawn" text="The history does not have one point per observation, so the path cannot be calculated honestly. The current log-LR is at the top." />
        )
      ) : (
        <Part title="Running t" note="only t at a look counts">
          <Profile
            label={`${c.id}: running t against the limit ${plain(c.rule.threshold)}`}
            x={x}
            series={[{ name: "t", v: h.map((p) => p.t), main: true }]}
            refs={[
              { y: c.rule.threshold, label: `Limit ${plain(c.rule.threshold)}`, kind: "target" },
              { y: 0, label: "0", kind: "zero" },
            ]}
            fmt={sharpe}
            height={230}
          />
          <p className="note">When the curve crosses the limit between two looks, it means nothing.</p>
        </Part>
      )}
    </div>
  );
}

/** Strømmens 12-mdrs Sharpe før forseglingen, med C1 som i dag som reference. Kun baggrund: tæller ikke i beslutningen. */
function PreSealChart({ c, surface, busy }: { c: LabCandidate; surface: SurfaceLoad | null; busy: boolean }) {
  const data = surface?.state === "ok" ? surface.data : null;
  const row = data ? sealedStreamOf(c.id, data.streams) : -1;
  const pre = useMemo(() => (data && row >= 0 ? preSealSeries(data, row, c.sealedUtc) : null), [data, row, c.sealedUtc]);
  const sealDay = dayYear(c.sealedUtc.slice(0, 10));
  if (!surface) return <p className="lb-say">{busy ? "The server is busy; the history before the seal is loaded shortly…" : "Loading the history before the seal…"}</p>;
  if (!data) return <p className="lb-say">The history before the seal cannot be shown: the Sharpe surface is not published{surface.state === "error" ? ` (${surface.error})` : ""}.</p>;
  if (!pre) return <p className="lb-say">{noStreamText(c.id)}</p>;
  const st = data.streams[row];
  const ctrl = c1Row(data.streams);
  return (
    <Part title={`${st.id} before the seal`} note="does not count in the decision">
      <Profile
        label={`${st.id} ${st.label}: rolling 12-month Sharpe before the seal on ${sealDay}`}
        x={pre.x.map((m) => (/^\d{4}-\d{2}$/.test(m) ? monthYear(m) : m))}
        series={[...(pre.ctrl ? [{ name: data.streams[ctrl].id, v: pre.ctrl }] : []), { name: st.id, v: pre.stream, main: true }]}
        refs={[{ y: 0, label: "0", kind: "zero" }]}
        marks={[{ i: pre.sealAt, label: `Sealed ${sealDay}`, left: true }]}
        fmt={sharpe}
        height={230}
      />
      <p className="note">
        White: {st.id} {st.label}, rolling 12-month Sharpe from Quant&apos;s surface (data to {monthYear(data.months[data.months.length - 1])}).
        {pre.ctrl ? " Grey: C1 as traded today." : ""} Everything to the left of the line is before the seal on {sealDay} and does not count in the
        decision. Nothing is drawn here to the right of the line
        {c.status === "skygge" ? "; the forward progress is at the top when Quant has the first observations." : "."}
      </p>
    </Part>
  );
}

// ── 4) Beslutningstid ──────────────────────────────────────────────────────
// C1's edge er hovedkurven. De andre er grå med navnet ved enden.
const EDGES = [0.02, C1_EDGE, 0.06, 0.1];

/** Lodrette mærker, der ville ligge oven i hinanden (under ét gitterfelt fra hinanden), samles til ét med fælles tekst. */
export function mergeMarks(marks: { i: number; label: string }[], minGap = 1): { i: number; label: string }[] {
  const out: { i: number; label: string }[] = [];
  for (const m of [...marks].sort((a, b) => a.i - b.i)) {
    const last = out[out.length - 1];
    if (last && m.i - last.i < minGap) last.label = `${last.label} · ${m.label}`;
    else out.push({ ...m });
  }
  return out;
}

export function TidTab({ candidates }: { candidates: LabCandidate[] }) {
  const list = sortCandidates(candidates);
  const rates = Array.from({ length: 37 }, (_, i) => 10 + i * 2.5);
  return (
    <>
      <div className="scr-x lb-pad">
        <table className="tbl static">
          <thead>
            <tr>
              <th scope="col">Candidate</th>
              <th scope="col" className="l">Status</th>
              <th scope="col" className="l">Rule</th>
              <th scope="col">Rate</th>
              <th scope="col">n now</th>
              <th scope="col">Next decision</th>
              <th scope="col">Time to it</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => {
              const rate = perYearOf(c);
              const s = c.rule.sprt;
              const e = s ? waldExpectedN(s) : null;
              const left = Math.max(0, c.progress.nextLookAt - c.progress.n);
              const unitWord = obsWord(c, 2);
              return (
                <tr key={c.id}>
                  <th scope="row">{c.id}</th>
                  <td className="l">{STATUS_LABEL[c.status]}</td>
                  <td className="l">{s ? `SPRT (${UNIT_FULL[c.unit]})` : `t ≥ ${plain(c.rule.threshold)} at a look`}</td>
                  <td>{rate ? `${Number.isInteger(rate) || rate >= 20 ? Math.round(rate) : dk(rate, 1)} ${unitWord} a year` : "–"}</td>
                  <td>{c.progress.n}</td>
                  <td>{c.status !== "skygge" ? "decided" : s && e ? `typically after about ${dk(Math.max(e.h0, e.h1), 0)} ${unitWord}` : `n = ${c.progress.nextLookAt}`}</td>
                  <td>
                    {c.status !== "skygge"
                      ? "–"
                      : s && e
                        ? (durationText(Math.max(0, Math.max(e.h0, e.h1) - c.progress.n), rate) ?? "–")
                        : (durationText(left, rate) ?? "–")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="lb-waits">
        {list.map((c) => (
          <li key={c.id}>
            <b>{c.id}</b> {waitText(c)}
          </li>
        ))}
      </ul>
      <Part title="Years to an SPRT decision" note="against trades per year, for four sizes of the true edge">
        <Profile
          label="Years to an SPRT decision against trades per year"
          x={rates.map((r) => `${Math.round(r)}`)}
          xName="Trades per year"
          series={EDGES.map((e) => ({ name: `edge ${dk(e, 3)} R`, v: rates.map((r) => yearsToDecision(e, r)), main: e === C1_EDGE }))}
          log
          marks={mergeMarks([
            { i: (C1_RATE - 10) / 2.5, label: `C1 ${C1_RATE}/year` },
            ...candidateRates(candidates)
              .filter((c) => c.perYear >= 10 && c.perYear <= 100)
              .map((c) => ({ i: (c.perYear - 10) / 2.5, label: c.id })),
          ])}
          fmt={yearNum}
          height={300}
        />
      <p className="note">
        Wald&apos;s approximation with the sealed parameters from C1&apos;s forward monitor (σ {plain(MONITOR.sigma)} R, α = β = {plain(MONITOR.alpha)}), if the edge is the true one.
        The curves show why a decision typically takes years: at C1&apos;s edge and {C1_RATE} trades a year about {years(yearsToDecision(C1_EDGE, C1_RATE))}.
        The candidates&apos; own rules (looks and limits) are in the table; those are the ones that apply.
      </p>
      </Part>
    </>
  );
}

// ── 5) Runde 4 ─────────────────────────────────────────────────────────────
export function Runde4Tab({ r4, candidates }: { r4: Round4Summary | null; candidates: LabCandidate[] }) {
  if (!r4) return <Idle title="The round 4 results are missing" text="research/results-round4-insample.json could not be read in this build." />;
  const max = Math.max(0.5, ...r4.rows.map((r) => Math.abs(r.sharpe)), Math.abs(r4.control.sharpe));
  const cand = new Set(candidates.map((c) => c.id.replace(/^R4-/, "")));
  const pct = (v: number) => `${((Math.abs(v) / max) * 50).toFixed(1)}%`;
  const Mark = ({ ok }: { ok: boolean }) => <span className={cls("lb-gate", ok && "ok")} role="img" aria-label={ok ? "passes" : "does not pass"}>{ok ? "✓" : "✗"}</span>;
  return (
    <>
      <dl className="lb-facts">
        <div>
          <dt>In sample</dt>
          <dd>
            {r4.evalFrom ? dayYear(r4.evalFrom) : "–"} to {r4.evalTo ? dayYear(r4.evalTo) : "–"}
          </dd>
        </div>
        <div>
          <dt>Adoptable (Quant)</dt>
          <dd>
            {r4.eligibleCount} of {r4.rows.filter((r) => r.id !== "T01").length}
          </dd>
        </div>
        <div>
          <dt>Global PBO, limit below {plain(GATES.pbo)}</dt>
          <dd>{isNum(r4.pbo) ? dk(r4.pbo, 3) : "–"}</dd>
        </div>
        <div>
          <dt>The C1 bar (M4), the best of T01 and the control</dt>
          <dd>{dk(r4.c1Bar * 100, 2)}%</dd>
        </div>
        <div>
          <dt>C1 as traded today, control outside N</dt>
          <dd>Sharpe {dk(r4.control.sharpe, 2)}</dd>
        </div>
      </dl>
      <p className="lb-say">
        A stream is only adoptable if it passes every limit: Romano-Wolf p &lt; {plain(GATES.rwP)}, DSR (N = 23) ≥ {plain(GATES.dsr)}, global PBO &lt; {plain(GATES.pbo)} and M4 above the
        C1 bar. ✓/✗ are the numbers against the limits; the overall decision is Quant&apos;s.
      </p>
      <div className="scr-x lb-pad">
        <table className="tbl static lb-r4">
          <thead>
            <tr>
              <th scope="col">Stream</th>
              <th scope="col" className="l">Family</th>
              <th scope="col" className="lb-bar-h">
                Sharpe (in sample)
              </th>
              <th scope="col">RW p</th>
              <th scope="col">DSR</th>
              <th scope="col">M4</th>
              <th scope="col">Trades/year</th>
              <th scope="col">Adoptable</th>
            </tr>
          </thead>
          <tbody>
            {r4.rows.map((r) => {
              const g = gateChecks(r, r4);
              return (
                <tr key={r.id} className={cls(cand.has(r.id) && "on")}>
                  <th scope="row">
                    {r.id} <span className="dim">{r.label}</span>
                    {cand.has(r.id) && <span className="chip">Candidate</span>}
                  </th>
                  <td className="l">{FAMILY_LABEL[r.family] ?? r.family}</td>
                  <td className="lb-bar">
                    <i className="lb-bar-0" />
                    <i className={cls("lb-bar-v", r.sharpe < 0 && "neg")} style={{ width: pct(r.sharpe) }} />
                    <span>{sharpe(r.sharpe)}</span>
                  </td>
                  <td>
                    {dk(r.rwP, 2)} <Mark ok={g.rw} />
                  </td>
                  <td>
                    {dk(r.dsr23, 2)} <Mark ok={g.dsr} />
                  </td>
                  <td>
                    {dk(r.m4 * 100, 2)}% <Mark ok={g.m4} />
                  </td>
                  <td>{isNum(r.tradesPerYear) ? Math.round(r.tradesPerYear) : "–"}</td>
                  <td>{r.eligible ? <b className="white">yes</b> : <span className="dim">no</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── 6) Protokol ────────────────────────────────────────────────────────────
export interface Seal {
  file: string;
  what: string;
  sha256: string;
  sealedUtc: string | null;
}

export function sealsOf(r4: Round4Summary | null, candidates: LabCandidate[]): Seal[] {
  const out: Seal[] = [];
  if (r4?.protocolSha256) out.push({ file: "research/protocol-round4.json", what: "Round 4 protocol (rules before data)", sha256: r4.protocolSha256, sealedUtc: null });
  if (r4?.frozenSha256) out.push({ file: "research/round4-frozen.json", what: "Frozen candidates and in-sample results (before the hold-out)", sha256: r4.frozenSha256, sealedUtc: null });
  out.push({ file: "research/forward-monitor.json", what: "C1's forward monitor (SPRT and KS)", sha256: MONITOR.sealSha256, sealedUtc: null });
  for (const c of sortCandidates(candidates)) {
    const known = out.find((s) => s.sha256 === c.sealHash);
    if (known) {
      known.what += `, ${c.id}`;
      known.sealedUtc ??= c.sealedUtc;
    } else
      out.push({
        file: c.sealHash.startsWith("838c5280") ? "research/forward-candidates.json" : "the candidate's seal",
        what: c.id,
        sha256: c.sealHash,
        sealedUtc: c.sealedUtc,
      });
  }
  return out;
}

export function ProtokolTab({ seals, texts }: { seals: Seal[]; texts: ProtocolText[] }) {
  return (
    <>
      <div className="scr-x lb-pad">
        <table className="tbl static lb-seals">
          <caption className="dim">Seals: sha256 of the files as they were when the rules were locked. A new version needs a new file with a new date.</caption>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Content</th>
              <th scope="col">sha256</th>
              <th scope="col">Sealed (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {seals.map((s) => (
              <tr key={s.sha256 + s.file}>
                <th scope="row">{s.file}</th>
                <td>{s.what}</td>
                <td>
                  <code className="lb-hash">{s.sha256}</code>
                </td>
                <td>{s.sealedUtc ? `${dayYear(s.sealedUtc.slice(0, 10))} ${s.sealedUtc.slice(11, 16)}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {texts.some((t) => t.translated) && (
        <p className="lb-say">The sealed protocol is written in Danish. The rules below are translated from it, and the Danish text in the file is the one that applies.</p>
      )}
      <div className="lb-rules">
        {texts.map((t) => (
          <section key={t.key} id={`regel-${t.key}`}>
            <h3>{t.title}</h3>
            <div className="dim">{t.file}</div>
            <p>{t.text}</p>
          </section>
        ))}
      </div>
    </>
  );
}

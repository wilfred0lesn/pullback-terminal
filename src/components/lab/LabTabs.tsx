"use client";

// LAB · indholdet af fanerne 2–6 på /lab: 3D-overflade, forløb, beslutningstid, runde 4 og protokol.
// Kun information: intet her ændrer signal, parametre eller sizing. Status kommer altid fra Quant.

import { useMemo, useState } from "react";
import { cls, dayYear, isNum } from "@/lib/format";
import { MONITOR } from "@/lib/quant/forward/monitor";
import { toCsv } from "@/lib/screens";
import { download } from "../stocks/AnalysisViews";
import { bounds, durationText, fmtCount, fmtSigned, fmtVal, obsWord, perYearOf, sortCandidates, STATUS_LABEL, UNIT_LABEL, waitText, waldExpectedN } from "./logic";
import { MiniChart } from "./MiniChart";
import { FAMILY_LABEL, gateChecks, GATES, type ProtocolText, type Round4Summary } from "./round4";
import { Surface3D, type SurfaceActions } from "./surface/Surface3D";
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
import type { LabCandidate } from "./types";

// Obsidian: C1 is, den valgte strøm hvid (som hoved-/sammenligningsserien i diagrammerne); begge med mørk kant på fladen
const BLUE = "#63b3d1";
const GREEN = "#e8eaed";

export type SurfaceKind = "sharpe" | "tid";

export interface SurfaceSettings {
  persp: boolean;
  plane: boolean;
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="st-insuf">
      <div className="big-idle">{title}</div>
      <div className="dim">{text}</div>
    </div>
  );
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
  onActions: (a: SurfaceActions | null) => void;
  mock: boolean;
}) {
  if (props.kind === "tid") return <DecisionSurface {...props} />;
  const s = props.surface;
  if (!s)
    return (
      <div className="empty st-fill" role="status">
        <span className="st-spin" aria-hidden />
        {props.surfaceBusy ? "Serveren har travlt. Vent et øjeblik…" : "Henter overfladen…"}
      </div>
    );
  if (s.state === "error")
    return (
      <div className="empty st-fill" role="alert">
        <div className="dn">{s.error}</div>
        <button className="btn sm" onClick={props.onRetry}>
          PRØV IGEN
        </button>
      </div>
    );
  if (s.state === "none")
    return (
      <Empty
        title="SHARPE-OVERFLADEN ER IKKE UDGIVET ENDNU"
        text={`Quant skriver research/lab-surface.json med den rullende 12-måneders Sharpe for de 23 strømme og C1. Indtil da kan du se beslutningstids-overfladen (vælg den i det gule felt).${s.bad ? ` Filen havde ${s.bad} ugyldig(e) del(e).` : ""}`}
      />
    );
  return <SharpeSurface {...props} data={s.data} />;
}

function SharpeSurface(props: { data: SurfaceData; selected: LabCandidate | null; settings: SurfaceSettings; onActions: (a: SurfaceActions | null) => void; mock: boolean }) {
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
  const xTicks = data.months.map((m, i) => (m.endsWith("-01") && Number(m.slice(0, 4)) % 2 === 0 ? i : -1)).filter((i) => i >= 0);
  const zTicks = niceTicks(-M, M, 4).map((v) => ({ v, label: v.toFixed(1) }));
  const month = hover?.i ?? n - 1;
  const csv = () =>
    download(
      "lab-sharpe-overflade.csv",
      toCsv(
        ["Strøm", "Familie", "Navn", ...data.months],
        streams.map((s, j) => [s.id, s.family, s.label, ...rows[j]]),
      ),
    );
  return (
    <>
      <div className="lab-surf">
        <div className="lab-surf-main">
          <Surface3D
            title={`Rullende 12-mdrs Sharpe · ${streams.length} strømme · ${data.months[0]} → ${data.months[n - 1]}${props.mock ? " · TESTDATA" : ""}`}
            grid={grid}
            xLabels={data.months}
            yLabels={streams.map((s) => s.id)}
            yNames={streams.map((s) => `${s.id} ${s.label} (${FAMILY_LABEL[s.family] ?? s.family})`)}
            xTicks={xTicks}
            yTicks={streams.map((_, j) => j)}
            zTicks={zTicks}
            xName="tid"
            yName="strøm"
            zName="Sharpe 12 mdr"
            tone={(v) => v / (M * 0.7)}
            plane={props.settings.plane ? 0 : null}
            rows={[
              ...(c1 >= 0 ? [{ j: c1, color: BLUE }] : []),
              ...(sel >= 0 && sel !== c1 ? [{ j: sel, color: GREEN }] : []),
            ]}
            valueText={(v) => `Sharpe ${v.toFixed(2)}`}
            ariaLabel={`3D-overflade: rullende 12-måneders Sharpe for ${streams.length} strømme fra ${data.months[0]} til ${data.months[n - 1]}. Grå linje er C1, hvid er den valgte strøm`}
            onPick={(_, j) => setPicked(j)}
            onHover={setHover}
            persp={props.settings.persp}
            onActions={props.onActions}
            fileName="lab-sharpe-overflade.png"
          />
          <div className="lab-legend">
            <span>
              <i style={{ background: BLUE }} />
              {c1 >= 0 ? `${streams[c1].id} ${streams[c1].label}` : "C1 mangler"}
            </span>
            {sel >= 0 && sel !== c1 && (
              <span>
                <i style={{ background: GREEN }} />
                {streams[sel].id} {streams[sel].label} (klik på overfladen for at vælge en anden)
              </span>
            )}
            {props.settings.plane && <span className="dim">Gråt plan = Sharpe 0</span>}
          </div>
        </div>
        <div className="lab-surf-side">
          <MiniChart
            title={`${sel >= 0 ? streams[sel].id : "–"} OVER TID`}
            x={data.months}
            series={[
              ...(sel >= 0 ? [{ name: streams[sel].id, v: rows[sel], color: "red" as const }] : []),
              ...(c1 >= 0 && sel !== c1 ? [{ name: streams[c1].id, v: rows[c1], color: "blue" as const, markers: false, dashed: true }] : []),
            ]}
            refs={[{ y: 0, label: "0" }]}
            fmt={(v) => v.toFixed(2)}
            cursor={hover?.i ?? null}
          />
          <MiniChart
            title={`TVÆRSNIT ${data.months[month]}`}
            x={streams.map((s) => s.id)}
            series={[{ name: "Sharpe 12 mdr", v: rows.map((r) => r[month] ?? null), color: "red" }]}
            refs={[{ y: 0, label: "0" }]}
            fmt={(v) => v.toFixed(2)}
            cursor={hover?.j ?? null}
          />
        </div>
      </div>
      <details className="lab-fallback">
        <summary>Vis som tabel</summary>
        <div className="lab-tbl-wrap">
          <table className="tbl lab-tbl">
            <caption className="dim">Rullende 12-måneders Sharpe ved udgangen af hvert år (alle måneder: Handlinger → CSV)</caption>
            <thead>
              <tr>
                <th scope="col">Strøm</th>
                {data.months.map((m, i) => (m.endsWith("-12") || i === n - 1 ? <th key={m} scope="col">{m}</th> : null))}
              </tr>
            </thead>
            <tbody>
              {streams.map((s, j) => (
                <tr key={s.id} className={cls(j === sel && "on")}>
                  <th scope="row" title={s.label}>
                    {s.id} <span className="dim">{s.label}</span>
                  </th>
                  {data.months.map((m, i) =>
                    m.endsWith("-12") || i === n - 1 ? <td key={m}>{isNum(rows[j][i]) ? (rows[j][i] as number).toFixed(2) : "–"}</td> : null,
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn sm" onClick={csv}>
          ⤓ CSV (alle måneder)
        </button>
      </details>
    </>
  );
}

const EDGE_TICKS = [0, 8, 16, 24, 32];
const RATE_TICKS = [0, 8, 16, 24, 32];

function DecisionSurface(props: { candidates: LabCandidate[]; settings: SurfaceSettings; onActions: (a: SurfaceActions | null) => void }) {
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
      "lab-beslutningstid.csv",
      toCsv(
        ["Handler pr. år", ...dg.edges.map((e) => `edge ${e.toFixed(4)}R`)],
        dg.rates.map((r, j) => [r, ...dg.years[j].map((y) => +y.toFixed(2))]),
      ),
    );
  const near = (j: number) => dg.rates[j];
  return (
    <>
      <div className="lab-surf">
        <div className="lab-surf-main">
          <Surface3D
            title="År til en SPRT-afgørelse (Wald E[N] under H1) · σ 0.71R · α = β = 0.10"
            grid={grid}
            xLabels={dg.edges.map((e) => `${e.toFixed(3)}R`)}
            yLabels={dg.rates.map((r) => `${Math.round(r)}/år`)}
            yNames={dg.rates.map((r) => `${r.toFixed(1)} handler/år`)}
            xTicks={EDGE_TICKS}
            yTicks={RATE_TICKS}
            zTicks={[0, 1, 2, 3].map((v) => ({ v, label: `${10 ** v} år` }))}
            xName="sand edge pr. handel"
            yName="handler pr. år"
            zName="år til afgørelse (log)"
            tone={(v) => -(v - 1)}
            ramp="mono"
            plane={null}
            points={[{ x: xw(C1_EDGE), y: yw(C1_RATE), v: L(c1Years), color: BLUE, label: `C1 · ${yearsText(c1Years)}` }]}
            rowsAt={rates.map((c) => ({ yw: yw(c.perYear), values: dg.edges.map((e) => L(yearsToDecision(e, c.perYear))), color: GREEN }))}
            valueText={(v) => yearsText(10 ** v)}
            ariaLabel={`3D-overflade: år til en SPRT-afgørelse som funktion af sand edge (0.01 til 0.10R) og handler pr. år (10 til 100). C1 er markeret ved ${C1_RATE} handler om året: ${yearsText(c1Years)}`}
            onHover={setHover}
            persp={props.settings.persp}
            onActions={props.onActions}
            fileName="lab-beslutningstid.png"
          />
          <div className="lab-legend">
            <span>
              <i style={{ background: BLUE }} />
              C1: edge {C1_EDGE}R (out-of-sample) ved {C1_RATE} handler/år → {yearsText(c1Years)}
            </span>
            {rates.map((c) => (
              <span key={c.id}>
                <i style={{ background: GREEN }} />
                {c.id}: {c.perYear.toFixed(0)} handler/år (linje; kandidatens sande edge kendes ikke)
              </span>
            ))}
          </div>
        </div>
        <div className="lab-surf-side">
          <MiniChart
            title={`ÅR MOD HANDLER/ÅR · EDGE ${C1_EDGE}R`}
            x={dg.rates.map((r) => `${Math.round(r)}`)}
            series={[{ name: "år til afgørelse", v: dg.rates.map((r) => yearsToDecision(C1_EDGE, r)), color: "red" }]}
            yLog
            xMarks={[{ i: rateIdx(C1_RATE), label: `C1 ${C1_RATE}/år` }]}
            fmt={(v) => (v >= 10 ? `${Math.round(v)}` : v.toFixed(1))}
            cursor={hover?.j ?? null}
          />
          <MiniChart
            title={`ÅR MOD EDGE · ${hover ? Math.round(near(hover.j)) : C1_RATE} HANDLER/ÅR`}
            x={dg.edges.map((e) => e.toFixed(3))}
            series={[{ name: "år til afgørelse", v: dg.edges.map((e) => yearsToDecision(e, hover ? near(hover.j) : C1_RATE)), color: "red" }]}
            yLog
            xMarks={[{ i: edgeIdx(C1_EDGE), label: "C1 edge" }]}
            fmt={(v) => (v >= 10 ? `${Math.round(v)}` : v.toFixed(1))}
            cursor={hover?.i ?? null}
          />
        </div>
      </div>
      <p className="note lab-why">
        Flaskehalsen er frekvensen: med C1&apos;s edge tager en afgørelse ca. {yearsText(c1Years)} ved {C1_RATE} handler om året, men ca.{" "}
        {yearsText(yearsToDecision(C1_EDGE, 100))} ved 100. Hver kurve antager, at edge er den sande; er den mindre, tager det længere.
      </p>
      <details className="lab-fallback">
        <summary>Vis som tabel</summary>
        <div className="lab-tbl-wrap">
          <table className="tbl lab-tbl">
            <caption className="dim">År til en SPRT-afgørelse (H0: μ = 0 mod H1: μ = edge; σ {DECISION_SPRT.sigma}R, α = β = {DECISION_SPRT.alpha})</caption>
            <thead>
              <tr>
                <th scope="col">Handler/år</th>
                {[0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1].map((e) => (
                  <th key={e} scope="col">
                    {e.toFixed(2)}R
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[10, 20, 27, 40, 50, 75, 100].map((r) => (
                <tr key={r} className={cls(r === C1_RATE && "on")}>
                  <th scope="row">{r === C1_RATE ? `${r} (C1)` : r}</th>
                  {[0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1].map((e) => (
                    <td key={e}>{yearsText(yearsToDecision(e, r))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn sm" onClick={csv}>
          ⤓ CSV (hele gitteret)
        </button>
      </details>
    </>
  );
}

// ── 3) Forløb ──────────────────────────────────────────────────────────────
/** log-LR-sti fra historikken, men kun når der er ét punkt pr. observation (ellers kan den ikke regnes ærligt). */
export function llrPath(c: LabCandidate): number[] | null {
  const s = c.rule.sprt;
  const h = c.history ?? [];
  if (!s || h.length < 2 || h.length !== c.progress.n) return null;
  const k = (s.mu1 - s.mu0) / (s.sigma * s.sigma);
  return h.map((p, i) => (i + 1) * k * (p.cumMean - (s.mu0 + s.mu1) / 2));
}

export function ForloebTab({ c, surface, surfaceBusy }: { c: LabCandidate | null; surface: SurfaceLoad | null; surfaceBusy: boolean }) {
  if (!c) return <Empty title="INGEN KANDIDAT VALGT" text="Vælg en kandidat i det gule felt eller under 90) Kandidater." />;
  const h = c.history ?? [];
  return (
    <div className="lab-flow">
      {h.length < 2 && c.status !== "skygge" ? (
        <Empty title={`${STATUS_LABEL[c.status]} · INTET FORWARD-FORLØB`} text={`${c.id} er afgjort af Quant; der kommer ikke flere observationer. Begrundelsen står på oversigten.`} />
      ) : h.length < 2 ? (
        <Empty
          title="INGEN FORWARD-DATA ENDNU"
          text={`${c.id} har ${c.progress.n} ${obsWord(c, c.progress.n)} efter forseglingen den ${dayYear(c.sealedUtc.slice(0, 10))}. Forløbet tegnes, når Quant har de første observationer.`}
        />
      ) : (
        <ForwardCharts c={c} />
      )}
      <LookProgress c={c} />
      <p className="note">{waitText(c)}</p>
      <PreSealChart c={c} surface={surface} busy={surfaceBusy} />
    </div>
  );
}

function ForwardCharts({ c }: { c: LabCandidate }) {
  const h = c.history ?? [];
  const d = h.map((p) => p.date);
  const s = c.rule.sprt;
  const path = llrPath(c);
  const b = s ? bounds(s) : null;
  return (
    <>
      <MiniChart
        title={`${c.id} · LØBENDE GENNEMSNIT (${UNIT_LABEL[c.unit]})`}
        x={d}
        series={[{ name: "gennemsnit", v: h.map((p) => p.cumMean), color: "red" }]}
        refs={s ? [{ y: s.mu0, label: `μ0 ${fmtVal(s.mu0, c.unit)}` }, { y: s.mu1, label: `μ1 ${fmtVal(s.mu1, c.unit)}` }] : [{ y: 0, label: "0" }]}
        fmt={(v) => fmtVal(v, c.unit)}
        height={220}
      />
      {s && b ? (
        path ? (
          <MiniChart
            title={`${c.id} · LOG-LR MOD GRÆNSERNE`}
            x={d}
            series={[{ name: "log-LR", v: path, color: "red" }]}
            refs={[
              { y: b.upper, label: `A ${fmtSigned(b.upper)} · accepter μ1` },
              { y: 0, label: "0" },
              { y: b.lower, label: `B ${fmtSigned(b.lower)} · accepter μ0` },
            ]}
            fmt={(v) => fmtSigned(v)}
            height={220}
          />
        ) : (
          <Empty title="LOG-LR-STIEN KAN IKKE TEGNES" text="Historikken har ikke ét punkt pr. observation, så stien kan ikke regnes ærligt. Den nuværende log-LR står på oversigten." />
        )
      ) : (
        <MiniChart
          title={`${c.id} · LØBENDE t (KUN t VED ET KIG TÆLLER)`}
          x={d}
          series={[{ name: "t", v: h.map((p) => p.t), color: "red" }]}
          refs={[
            { y: c.rule.threshold, label: `grænse ${c.rule.threshold}` },
            { y: 0, label: "0" },
          ]}
          fmt={(v) => fmtSigned(v)}
          height={220}
        />
      )}
    </>
  );
}

/** Fremdrift mod næste kig (kun kig-regler i skygge; en SPRT kan afgøres efter hver observation). */
function LookProgress({ c }: { c: LabCandidate }) {
  if (c.status !== "skygge" || c.rule.sprt || !(c.progress.nextLookAt > 0)) return null;
  const { n, nChanged, looksUsed, nextLookAt } = c.progress;
  const bars: { label: string; have: number; need: number; unit: string }[] = [
    { label: looksUsed === 0 ? "FREM TIL FØRSTE KIG" : `FREM TIL KIG ${looksUsed + 1}`, have: n, need: nextLookAt, unit: obsWord(c, nextLookAt) },
  ];
  if (c.rule.minChanged !== undefined && nChanged !== undefined)
    bars.push({ label: "ÆNDREDE EXITS (KRAV)", have: nChanged, need: c.rule.minChanged, unit: "ændrede exits" });
  return (
    <div className="lab-prog-wrap">
      {bars.map((b) => {
        const f = Math.max(0, Math.min(1, b.need > 0 ? b.have / b.need : 0));
        return (
          <div key={b.label} className="lab-prog">
            <div className="lab-prog-h">
              <span>{b.label}</span>
              <b>
                {b.have} / {b.need} {b.unit}
              </b>
            </div>
            <div className="lab-g-track" role="progressbar" aria-label={b.label} aria-valuemin={0} aria-valuemax={b.need} aria-valuenow={b.have}>
              <i className="lab-prog-fill" style={{ width: `${(f * 100).toFixed(1)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Strømmens 12-mdrs Sharpe før forseglingen, med C1 som i dag som reference. Kun baggrund: tæller ikke i beslutningen. */
function PreSealChart({ c, surface, busy }: { c: LabCandidate; surface: SurfaceLoad | null; busy: boolean }) {
  const data = surface?.state === "ok" ? surface.data : null;
  const row = data ? sealedStreamOf(c.id, data.streams) : -1;
  const pre = useMemo(() => (data && row >= 0 ? preSealSeries(data, row, c.sealedUtc) : null), [data, row, c.sealedUtc]);
  const sealDay = dayYear(c.sealedUtc.slice(0, 10));
  if (!surface) return <p className="note dim">{busy ? "Serveren har travlt; historikken før forseglingen hentes om lidt …" : "Henter historikken før forseglingen …"}</p>;
  if (!data) return <p className="note dim">Historikken før forseglingen kan ikke vises: Sharpe-overfladen er ikke udgivet{surface.state === "error" ? ` (${surface.error})` : ""}.</p>;
  if (!pre) return <p className="note dim">{noStreamText(c.id)}</p>;
  const st = data.streams[row];
  const ctrl = c1Row(data.streams);
  return (
    <>
      <MiniChart
        title={`${st.id} · FØR FORSEGLING · TÆLLER IKKE`}
        x={pre.x}
        series={[
          { name: `${st.id} ${st.label}`, v: pre.stream, color: "dim" },
          ...(pre.ctrl ? [{ name: `${data.streams[ctrl].id} ${data.streams[ctrl].label}`, v: pre.ctrl, color: "blue" as const, markers: false, dashed: true }] : []),
        ]}
        refs={[{ y: 0, label: "0" }]}
        xMarks={[{ i: pre.sealAt, label: `FORSEGLET ${sealDay} · forward →`, side: "left" }]}
        fmt={(v) => v.toFixed(2)}
        height={220}
      />
      <p className="note dim">
        Grå: {st.id} {st.label}, rullende 12-måneders Sharpe fra Quants overflade (data til {data.months[data.months.length - 1]}).
        {pre.ctrl ? " Blå stiplet: C1 som i dag." : ""} Alt til venstre for stregen ligger før forseglingen den {sealDay} og tæller ikke i
        beslutningen. Til højre for stregen tegnes intet her
        {c.status === "skygge" ? "; forward-forløbet står øverst, når Quant har de første observationer." : "."}
      </p>
    </>
  );
}

// ── 4) Beslutningstid ──────────────────────────────────────────────────────
// v2: C1 er den hvide hovedkurve; de andre er grå, og hver anden er stiplet, så de kan skelnes uden farve
const EDGE_CURVES: { e: number; color: "red" | "amber" | "blue" | "green"; dashed?: boolean }[] = [
  { e: 0.02, color: "green", dashed: true },
  { e: C1_EDGE, color: "red" },
  { e: 0.06, color: "blue" },
  { e: 0.1, color: "amber", dashed: true },
];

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
    <div className="lab-tid">
      <div className="lab-tbl-wrap">
        <table className="tbl lab-tbl">
          <thead>
            <tr>
              <th scope="col">Kandidat</th>
              <th scope="col">Status</th>
              <th scope="col">Regel</th>
              <th scope="col">Rate</th>
              <th scope="col">n nu</th>
              <th scope="col">Næste beslutning</th>
              <th scope="col">Tid dertil</th>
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
                  <td>{STATUS_LABEL[c.status]}</td>
                  <td>{s ? `SPRT (${UNIT_LABEL[c.unit]})` : `t ≥ ${c.rule.threshold} ved kig`}</td>
                  <td>{rate ? `${Number.isInteger(rate) || rate >= 20 ? Math.round(rate) : rate.toFixed(1)} ${unitWord}/år` : "–"}</td>
                  <td>{c.progress.n}</td>
                  <td>{c.status !== "skygge" ? "afgjort" : s && e ? `typisk efter ca. ${fmtCount(Math.max(e.h0, e.h1))} ${unitWord}` : `n = ${c.progress.nextLookAt}`}</td>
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
      <ul className="lab-waits">
        {list.map((c) => (
          <li key={c.id}>
            <b>{c.id}</b> {waitText(c)}
          </li>
        ))}
      </ul>
      <MiniChart
        title="ÅR TIL EN SPRT-AFGØRELSE MOD HANDLER PR. ÅR"
        x={rates.map((r) => `${Math.round(r)}`)}
        series={EDGE_CURVES.map((c) => ({ name: `edge ${c.e.toFixed(3)}R`, v: rates.map((r) => yearsToDecision(c.e, r)), color: c.color, dashed: c.dashed, markers: c.e === C1_EDGE }))}
        yLog
        xMarks={mergeMarks([
          { i: (C1_RATE - 10) / 2.5, label: `C1 ${C1_RATE}/år` },
          ...candidateRates(candidates)
            .filter((c) => c.perYear >= 10 && c.perYear <= 100)
            .map((c) => ({ i: (c.perYear - 10) / 2.5, label: c.id })),
        ])}
        fmt={(v) => (v >= 10 ? `${Math.round(v)}` : v.toFixed(1))}
        height={240}
      />
      <p className="note">
        Walds tilnærmelse med de forseglede parametre fra C1&apos;s forward-monitor (σ {MONITOR.sigma}R, α = β = {MONITOR.alpha}), hvis edge er den sande.
        Kurverne viser, hvorfor en afgørelse typisk tager år: ved C1&apos;s edge og {C1_RATE} handler om året ca. {yearsText(yearsToDecision(C1_EDGE, C1_RATE))}.
        Kandidaternes egne regler (kig og grænser) står i tabellen; det er dem, der gælder.
      </p>
    </div>
  );
}

// ── 5) Runde 4 ─────────────────────────────────────────────────────────────
export function Runde4Tab({ r4, candidates }: { r4: Round4Summary | null; candidates: LabCandidate[] }) {
  if (!r4) return <Empty title="RUNDE 4-RESULTATERNE MANGLER" text="research/results-round4-insample.json kunne ikke læses i dette build." />;
  const max = Math.max(0.5, ...r4.rows.map((r) => Math.abs(r.sharpe)), Math.abs(r4.control.sharpe));
  const cand = new Set(candidates.map((c) => c.id.replace(/^R4-/, "")));
  const pct = (v: number) => `${((Math.abs(v) / max) * 50).toFixed(1)}%`;
  const Mark = ({ ok }: { ok: boolean }) => <span className={cls("lab-gate", ok ? "ok" : "no")}>{ok ? "✓" : "✗"}</span>;
  return (
    <div className="lab-r4">
      <div className="stat-row lab-stats">
        <div className="stat">
          <div className="l">IN-SAMPLE</div>
          <div className="v lab-ci">
            {r4.evalFrom ?? "–"} → {r4.evalTo ?? "–"}
          </div>
        </div>
        <div className="stat">
          <div className="l">ADOPTERBARE (QUANT)</div>
          <div className="v">
            {r4.eligibleCount} <small>/ {r4.rows.filter((r) => r.id !== "T01").length}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">GLOBAL PBO</div>
          <div className="v">{isNum(r4.pbo) ? r4.pbo.toFixed(3) : "–"}</div>
          <div className="unc">grænse &lt; {GATES.pbo}</div>
        </div>
        <div className="stat">
          <div className="l">C1-BAREN (M4)</div>
          <div className="v">{(r4.c1Bar * 100).toFixed(2)} %</div>
          <div className="unc">bedste af T01 og kontrollen</div>
        </div>
        <div className="stat">
          <div className="l">C1 SOM I DAG</div>
          <div className="v">Sharpe {r4.control.sharpe.toFixed(2)}</div>
          <div className="unc">kontrol, uden for N</div>
        </div>
      </div>
      <p className="note">
        En strøm er kun adopterbar, hvis ALLE grænser holder: Romano-Wolf p &lt; {GATES.rwP} · DSR (N = 23) ≥ {GATES.dsr} · global PBO &lt; {GATES.pbo} · M4 over
        C1-baren. ✓/✗ er tallene mod grænserne; den samlede afgørelse er Quants.
      </p>
      <div className="lab-tbl-wrap">
        <table className="tbl lab-tbl lab-r4-tbl">
          <thead>
            <tr>
              <th scope="col">Strøm</th>
              <th scope="col">Familie</th>
              <th scope="col" className="lab-bar-h">
                Sharpe (in-sample)
              </th>
              <th scope="col">RW p</th>
              <th scope="col">DSR</th>
              <th scope="col">M4</th>
              <th scope="col">Handler/år</th>
              <th scope="col">Adopterbar</th>
            </tr>
          </thead>
          <tbody>
            {r4.rows.map((r) => {
              const g = gateChecks(r, r4);
              return (
                <tr key={r.id} className={cls(cand.has(r.id) && "on")}>
                  <th scope="row">
                    {r.id} <span className="dim">{r.label}</span>
                    {cand.has(r.id) && <span className="chip lab-tag lab-cand">KANDIDAT</span>}
                  </th>
                  <td>{FAMILY_LABEL[r.family] ?? r.family}</td>
                  <td className="lab-bar">
                    <span className="lab-bar-axis" />
                    <span className={cls("lab-bar-v", r.sharpe >= 0 ? "pos" : "neg")} style={{ width: pct(r.sharpe) }} />
                    <span className="lab-bar-t">{r.sharpe.toFixed(2)}</span>
                  </td>
                  <td>
                    {r.rwP.toFixed(2)} <Mark ok={g.rw} />
                  </td>
                  <td>
                    {r.dsr23.toFixed(2)} <Mark ok={g.dsr} />
                  </td>
                  <td>
                    {(r.m4 * 100).toFixed(2)} % <Mark ok={g.m4} />
                  </td>
                  <td>{isNum(r.tradesPerYear) ? Math.round(r.tradesPerYear) : "–"}</td>
                  <td>{r.eligible ? <b className="amber">JA</b> : <span className="dim">nej</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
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
  if (r4?.protocolSha256) out.push({ file: "research/protocol-round4.json", what: "Runde 4-protokol (regler før data)", sha256: r4.protocolSha256, sealedUtc: null });
  if (r4?.frozenSha256) out.push({ file: "research/round4-frozen.json", what: "Frosne kandidater og in-sample-resultater (før hold-out)", sha256: r4.frozenSha256, sealedUtc: null });
  out.push({ file: "research/forward-monitor.json", what: "C1's forward-monitor (SPRT og KS)", sha256: MONITOR.sealSha256, sealedUtc: null });
  for (const c of sortCandidates(candidates)) {
    const known = out.find((s) => s.sha256 === c.sealHash);
    if (known) {
      known.what += ` · ${c.id}`;
      known.sealedUtc ??= c.sealedUtc;
    } else
      out.push({
        file: c.sealHash.startsWith("838c5280") ? "research/forward-candidates.json" : "kandidatens forsegling",
        what: c.id,
        sha256: c.sealHash,
        sealedUtc: c.sealedUtc,
      });
  }
  return out;
}

export function ProtokolTab({ seals, texts }: { seals: Seal[]; texts: ProtocolText[] }) {
  return (
    <div className="lab-proto">
      <div className="lab-tbl-wrap">
        <table className="tbl lab-tbl lab-seals">
          <caption className="dim">Segl: sha256 af filerne, som de var, da reglerne blev låst. En ny version kræver en ny fil med ny dato.</caption>
          <thead>
            <tr>
              <th scope="col">Fil</th>
              <th scope="col">Indhold</th>
              <th scope="col">sha256</th>
              <th scope="col">Forseglet (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {seals.map((s) => (
              <tr key={s.sha256 + s.file}>
                <th scope="row">{s.file}</th>
                <td>{s.what}</td>
                <td>
                  <code className="lab-hash">{s.sha256}</code>
                </td>
                <td>{s.sealedUtc ? s.sealedUtc.replace("T", " ").slice(0, 16) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-rules">
        {texts.map((t) => (
          <section key={t.key} className="lab-rule" id={`regel-${t.key}`}>
            <h3>{t.title}</h3>
            <div className="dim lab-rule-f">{t.file}</div>
            <p>{t.text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}


"use client";

// LAB: forhåndsregistrerede kandidater i skyggedrift (kun information).
// useLabStatus henter listen fra GET /api/lab (research/lab-status.json, skrevet af Quant); LabCards tegner
// kortene på fanen "Oversigt" på /lab. Testdata kun med ?mock=1 i udviklingstilstand.

import { useEffect, useMemo, useState } from "react";
import { cls, dayYear } from "@/lib/format";
import { isAbort, politeFetch } from "@/lib/politeFetch";
import { toCsv } from "@/lib/screens";
import { ViewBody, download } from "../stocks/AnalysisViews";
import {
  bounds,
  fmtSigned,
  fmtVal,
  labCsvRows,
  labLoadFrom,
  type LabLoad,
  llrOf,
  llrScale,
  obsWord,
  reasonWhen,
  sortCandidates,
  STATUS_LABEL,
  statusCounts,
  tScale,
  UNIT_LABEL,
  waitText,
} from "./logic";
import type { LabCandidate } from "./types";

export type LabStatusLoad = LabLoad | { state: "mock"; candidates: LabCandidate[]; asOf: string };

/**
 * Henter LAB-status én gang (ingen polling); retry() prøver igen. Ved 429 ventes der stille efter Retry-After
 * (busy = true imens), og forlades siden, afbrydes kaldet. mock = testdata (kun udvikling, ?mock=1).
 */
export function useLabStatus(mock: boolean): { load: LabStatusLoad | null; busy: boolean; retry: () => void } {
  const [tries, setTries] = useState(0);
  const [res, setRes] = useState<{ key: number; load: LabStatusLoad } | null>(null);
  const [waitKey, setWaitKey] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    const done = (load: LabStatusLoad) => live && setRes({ key: tries, load });
    if (mock && process.env.NODE_ENV !== "production") {
      void import("./mock").then((m) => done({ state: "mock", candidates: m.LAB_MOCK, asOf: m.LAB_MOCK_ASOF }));
    } else {
      politeFetch("/api/lab", { cache: "no-store" }, { signal: ac.signal, onWait: () => setWaitKey(tries) })
        .then(async (r) => done(labLoadFrom(r.status, await r.json().catch(() => null))))
        .catch((e) => !isAbort(e) && done({ state: "error", error: "Ingen forbindelse til serveren." }));
    }
    return () => {
      live = false;
      ac.abort();
    };
  }, [tries, mock]);
  const load = res && res.key === tries ? res.load : null;
  return { load, busy: !load && waitKey === tries, retry: () => setTries((n) => n + 1) };
}

/** Kandidaterne som CSV (komma som decimaltegn). */
export function downloadLabCsv(list: LabCandidate[]) {
  const { header, rows } = labCsvRows(sortCandidates(list));
  download("lab-kandidater.csv", toCsv(header, rows));
}

/** Oversigten: noter, tællinger og ét kort pr. kandidat (fanen "Oversigt" på /lab). */
export function LabCards(props: {
  candidates: LabCandidate[];
  /** Kandidater i kilden med en form, visningen ikke kender (vises ikke) */
  bad?: number;
  /** Hvornår Quant sidst opdaterede status (YYYY-MM-DD) */
  asOf?: string | null;
  mock?: boolean;
}) {
  const list = useMemo(() => sortCandidates(props.candidates), [props.candidates]);
  const counts = statusCounts(list);
  const csv = () => downloadLabCsv(list);
  return (
    <div className="lab-cards">
      <p className="note">
        Forhåndsregistrerede ændringer til strategien, som følges på forward-data, før nogen af dem må tages i brug. Kun information:
        LAB ændrer aldrig signal, parametre eller sizing.
      </p>
      <p className="note warn">
        Den evidens, en kandidat blev fundet på, tæller ikke. Kun data efter forseglingen indgår, og status sættes af Quant mod den
        forseglede regel. Fordi modellen kun handler få gange om måneden, tager en afgørelse typisk flere år.
      </p>
      {props.mock && (
        <div className="lab-mock" role="note">
          TESTDATA · opdigtet scenarie set fra {dayYear(props.asOf?.slice(0, 10) ?? null)} · vises kun i udviklingstilstand
        </div>
      )}
      <div className="scr-bar">
        <span className="scr-info">
          {list.length} {list.length === 1 ? "kandidat" : "kandidater"} · {counts.skygge} i skygge · {counts.godkendt} godkendt ·{" "}
          {counts.afvist} afvist
        </span>
        <span className="sp" />
        {props.asOf && !props.mock && <span className="scr-info dim">Status pr. {dayYear(props.asOf.slice(0, 10))}</span>}
        {list.length > 0 && (
          <button className="btn sm" onClick={csv} title="Hent alle kandidater som CSV">
            ⤓ CSV
          </button>
        )}
      </div>
      {!!props.bad && (
        <p className="note warn" role="status">
          {props.bad} {props.bad === 1 ? "kandidat" : "kandidater"} i filen havde en form, skærmen ikke kender, og vises ikke.
        </p>
      )}
      {list.length === 0 ? (
        <div className="st-insuf">
          <div className="big-idle">INGEN KANDIDATER REGISTRERET</div>
          <div className="dim">Der er ingen forseglede kandidater i skyggedrift lige nu.</div>
        </div>
      ) : (
        <div className="lab-list">
          {list.map((c) => (
            <CandidateCard key={c.id} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}

function CandidateCard({ c }: { c: LabCandidate }) {
  const { n, nChanged, looksUsed, nextLookAt } = c.progress;
  const sprt = c.rule.sprt;
  const llr = llrOf(c);
  const sealedDay = c.sealedUtc.slice(0, 10);
  const meanLabel = c.metric === "paired" ? "GNS. FORSKEL d" : "GENNEMSNIT";
  const head = `lab-h-${c.id}`;
  return (
    <section className={cls("panel lab-c", `lab-${c.status}`)} aria-labelledby={head}>
      <header className="panel-h lab-ch">
        <span className="t" id={head}>
          {c.id}
        </span>
        <span className={cls("chip", `lab-st-${c.status}`)}>{STATUS_LABEL[c.status]}</span>
        <span className="chip lab-tag">{c.metric === "paired" ? "PARRET" : "SELVSTÆNDIG"}</span>
        <span className="chip lab-tag">{UNIT_LABEL[c.unit]}</span>
        <span className="sp" />
        <span className="lab-seal" title={`Forseglet ${c.sealedUtc}\nsha256 ${c.sealHash}`}>
          FORSEGLET {dayYear(sealedDay)} · {c.sealHash.slice(0, 8)}…
        </span>
      </header>
      <div className="lab-b">
        <div className="lab-change">{c.change}</div>
        <div className="lab-reason">
          <span className="scr-l">STATUS FRA QUANT · {reasonWhen(c)}</span>
          <span>{c.reason}</span>
        </div>
        <div className="stat-row lab-stats">
          <div className="stat">
            <div className="l">{obsWord(c, 2).toUpperCase()}</div>
            <div className="v">
              {n}
              {c.rule.minPairs !== undefined && <small> / {c.rule.minPairs}</small>}
            </div>
            {c.rule.minPairs !== undefined && <div className="unc">mindst før første kig</div>}
          </div>
          {nChanged !== undefined && (
            <div className="stat">
              <div className="l">ÆNDREDE EXITS</div>
              <div className="v">
                {nChanged}
                {c.rule.minChanged !== undefined && <small> / {c.rule.minChanged}</small>}
              </div>
              <div className="unc">resten giver d = 0</div>
            </div>
          )}
          <div className="stat">
            <div className="l">{meanLabel}</div>
            <div className="v">{fmtVal(c.est.mean, c.unit)}</div>
            <div className="unc">± {fmtVal(c.est.se, c.unit, false)} (SE)</div>
          </div>
          {c.est.ci && (
            <div className="stat">
              <div className="l">95 %-INTERVAL</div>
              <div className="v lab-ci">
                {fmtVal(c.est.ci[0], c.unit)} … {fmtVal(c.est.ci[1], c.unit)}
              </div>
            </div>
          )}
          {sprt && llr ? (
            <div className="stat">
              <div className="l">LOG-LR</div>
              <div className="v">
                {llr.exact ? "" : "≈ "}
                {fmtSigned(llr.value)}
              </div>
              <div className="unc">
                grænser {fmtSigned(bounds(sprt).lower)} / {fmtSigned(bounds(sprt).upper)}
              </div>
            </div>
          ) : (
            <>
              <div className="stat">
                <div className="l">t</div>
                <div className="v">{fmtSigned(c.est.t)}</div>
                <div className="unc">kræver ≥ {c.rule.threshold} ved et kig</div>
              </div>
              <div className="stat">
                <div className="l">KIG BRUGT</div>
                <div className="v">
                  {looksUsed}
                  <small> / {c.rule.maxLooks}</small>
                </div>
                {c.status === "skygge" && <div className="unc">næste ved n = {nextLookAt}</div>}
              </div>
            </>
          )}
        </div>
        {sprt && llr ? <SprtGauge c={c} llr={llr.value} exact={llr.exact} /> : <TGauge c={c} />}
        <p className={cls("note lab-wait", c.status === "skygge" && "amber")}>{waitText(c)}</p>
        <Charts c={c} />
        <details className="lab-origin">
          <summary>Hvor kommer kandidaten fra?</summary>
          <p>{c.origin}</p>
          <p className="dim">Den evidens tæller ikke i beslutningen; kun data efter forseglingen den {dayYear(sealedDay)} gør.</p>
        </details>
      </div>
    </section>
  );
}

function Gauge(props: { pos: number; ticks: { pos: number; label: string; kind: "zero" | "limit" }[]; aria: string; ends: [string, string] }) {
  return (
    <div className="lab-g" role="img" aria-label={props.aria}>
      <div className="lab-g-track">
        {props.ticks.map((t) => (
          <i key={t.label} className={cls("lab-g-tick", t.kind)} style={{ left: `${(t.pos * 100).toFixed(2)}%` }}>
            <span>{t.label}</span>
          </i>
        ))}
        <b className="lab-g-dot" style={{ left: `${(props.pos * 100).toFixed(2)}%` }} />
      </div>
      <div className="lab-g-ends">
        <span>{props.ends[0]}</span>
        <span>{props.ends[1]}</span>
      </div>
    </div>
  );
}

function TGauge({ c }: { c: LabCandidate }) {
  const s = tScale(c.est.t, c.rule.threshold);
  return (
    <Gauge
      pos={s.pos}
      ticks={[
        { pos: s.zero, label: "0", kind: "zero" },
        { pos: s.limit, label: `grænse ${c.rule.threshold}`, kind: "limit" },
      ]}
      aria={`t er ${c.est.t.toFixed(2)}; grænsen ved et kig er ${c.rule.threshold}`}
      ends={[fmtSigned(s.lo, 1), fmtSigned(s.hi, 1)]}
    />
  );
}

function SprtGauge({ c, llr, exact }: { c: LabCandidate; llr: number; exact: boolean }) {
  const sprt = c.rule.sprt!;
  const b = bounds(sprt);
  const s = llrScale(llr, b.lower, b.upper);
  return (
    <>
      <Gauge
        pos={s.pos}
        ticks={[{ pos: s.zero, label: "0", kind: "zero" }]}
        aria={`log-LR er ${llr.toFixed(2)} mellem grænserne ${b.lower.toFixed(2)} og ${b.upper.toFixed(2)}`}
        ends={[
          `B ${fmtSigned(b.lower)} · accepter μ0 = ${fmtVal(sprt.mu0, c.unit)}`,
          `accepter μ1 = ${fmtVal(sprt.mu1, c.unit)} · A ${fmtSigned(b.upper)}`,
        ]}
      />
      <div className="lab-g-note dim">
        SPRT med α = {sprt.alpha}, β = {sprt.beta}, σ = {Number(sprt.sigma.toPrecision(4))} {UNIT_LABEL[c.unit]}.
        {exact ? "" : " log-LR er her regnet ud fra n og gennemsnittet (uden klipning af enkelte udfald)."}
      </div>
    </>
  );
}

function Charts({ c }: { c: LabCandidate }) {
  const h = c.history ?? [];
  if (h.length < 2) return null;
  const d = h.map((p) => p.date);
  const sprt = c.rule.sprt;
  const meanRefs = sprt
    ? [
        { y: sprt.mu0, label: `μ0 ${fmtVal(sprt.mu0, c.unit)}` },
        { y: sprt.mu1, label: `μ1 ${fmtVal(sprt.mu1, c.unit)}` },
      ]
    : [{ y: 0, label: "0" }];
  return (
    <div className={cls("lab-charts", !sprt && "two")}>
      <div className="lab-chart">
        <div className="scr-l">LØBENDE GENNEMSNIT ({UNIT_LABEL[c.unit]})</div>
        <ViewBody
          v={{ kind: "line", d, series: [{ name: "Løbende gennemsnit", v: h.map((p) => p.cumMean) }], unit: UNIT_LABEL[c.unit], refLines: meanRefs }}
        />
      </div>
      {!sprt && (
        <div className="lab-chart">
          <div className="scr-l">LØBENDE t</div>
          <ViewBody
            v={{
              kind: "line",
              d,
              series: [{ name: "t", v: h.map((p) => p.t) }],
              unit: "t",
              refLines: [
                { y: c.rule.threshold, label: `grænse ${c.rule.threshold}` },
                { y: 0, label: "0" },
              ],
            }}
          />
          <div className="dim lab-chart-note">Kun t ved et kig tæller. Når kurven krydser grænsen mellem to kig, betyder det intet.</div>
        </div>
      )}
    </div>
  );
}

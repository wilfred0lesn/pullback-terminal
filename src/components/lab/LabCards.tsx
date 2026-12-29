"use client";

// Lab: forhåndsregistrerede kandidater i skyggedrift (kun information).
// useLabStatus henter listen fra GET /api/lab (research/lab-status.json, skrevet af Quant). Candidate tegner én kandidat
// mod dens grænser. Testdata kun med ?mock=1 i udviklingstilstand.

import { useEffect, useState, type ReactNode } from "react";
import { dayYear, dk } from "@/lib/format";
import { isAbort, politeFetch } from "@/lib/politeFetch";
import { toCsv } from "@/lib/screens";
import { signed } from "../personal/format";
import { download } from "../stocks/AnalysisViews";
import { LimitDrawing } from "./LimitDrawing";
import { bounds, labCsvRows, labLoadFrom, type LabLoad, llrOf, obsWord, reasonWhen, sortCandidates, STATUS_LABEL, UNIT_FULL, waitText } from "./logic";
import { bare, plain, val } from "./tal";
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
        .catch((e) => !isAbort(e) && done({ state: "error", error: "No connection to the server." }));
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
  download("lab-candidates.csv", toCsv(header, rows));
}

/** En tom eller ventende side: hvad mangler, og hvad kan man gøre */
export function Idle({ title, text, role, children }: { title: string; text?: string; role?: "status" | "alert"; children?: ReactNode }) {
  return (
    <div className="lb-idle" role={role}>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

/** Oversigten: forbeholdene og hver kandidat mod sine grænser */
export function LabCards(props: {
  candidates: LabCandidate[];
  /** Kandidater i kilden med en form, visningen ikke kender (vises ikke) */
  bad?: number;
  /** Hvornår Quant sidst opdaterede status (YYYY-MM-DD) */
  asOf?: string | null;
  mock?: boolean;
  onOpen: (id: string) => void;
  onCsv: () => void;
}) {
  const list = props.candidates;
  return (
    <>
      <div className="lb-intro">
        <p>
          Pre-registered changes to the strategy. They are followed on new data before any of them may be used. The lines are the candidate&apos;s numbers, and the dimensions are the distance to the sealed limits.
        </p>
        <p className="warn">
          The evidence a candidate was found on does not count. Only data after the seal is used, and the status is set by Quant against the sealed rule. The model only trades a few times a month, so a decision typically takes several years.
        </p>
        <button className="btn sm" onClick={props.onCsv} disabled={!list.length}>
          Candidates as CSV
        </button>
      </div>
      {props.mock && (
        <p className="lb-say warn" role="note">
          Test data: an invented scenario seen from {dayYear(props.asOf?.slice(0, 10) ?? null)}. Only shown in development.
        </p>
      )}
      {!!props.bad && (
        <p className="lb-say warn" role="status">
          {props.bad} {props.bad === 1 ? "candidate" : "candidates"} in the file had a form this screen does not know and {props.bad === 1 ? "is" : "are"} not shown.
        </p>
      )}
      {list.length === 0 ? (
        <Idle title="No candidates registered" text="There are no sealed candidates in shadow trading right now." />
      ) : (
        list.map((c) => <Candidate key={c.id} c={c} onOpen={props.onOpen} />)
      )}
    </>
  );
}

/** Én kandidat: hvad den ændrer, tegningen mod grænserne og tallene */
export function Candidate({ c, onOpen }: { c: LabCandidate; onOpen?: (id: string) => void }) {
  const { n, nChanged, looksUsed, nextLookAt } = c.progress;
  const sprt = c.rule.sprt;
  const llr = llrOf(c);
  const sealed = dayYear(c.sealedUtc.slice(0, 10));
  const none = n === 0;
  const head = `lb-${c.id}`;
  return (
    <section className="lb-c" aria-labelledby={head}>
      <div className="lb-t">
        <h2 id={head}>
          {c.id} <span className={c.status === "afvist" ? "dim" : "white"}>{STATUS_LABEL[c.status]}</span>
        </h2>
        <p className="lb-change">{c.change}</p>
        <p>
          <span className="k">Quant {reasonWhen(c)}</span>
          {c.reason}
        </p>
        <p className={c.status === "skygge" ? "white" : undefined}>{waitText(c)}</p>
        <details>
          <summary>Where does the candidate come from?</summary>
          <p>{c.origin}</p>
          <p>That evidence does not count in the decision. Only data after the seal on {sealed} does.</p>
        </details>
        {onOpen && (
          <button className="btn sm" onClick={() => onOpen(c.id)}>
            See progress
          </button>
        )}
      </div>
      <div className="lb-m">
        <LimitDrawing c={c} />
      </div>
      <dl className="kv lb-k">
        <dt>Measured</dt>
        <dd>
          {c.metric === "paired" ? "paired" : "standalone"}, {UNIT_FULL[c.unit]}
        </dd>
        <dt>Number of {obsWord(c, 2)}</dt>
        <dd>
          <b>{n}</b>
          {c.rule.minPairs !== undefined && ` of at least ${c.rule.minPairs}`}
        </dd>
        {nChanged !== undefined && (
          <>
            <dt title="The rest give a difference of 0">Changed exits</dt>
            <dd>
              <b>{nChanged}</b>
              {c.rule.minChanged !== undefined && ` of at least ${c.rule.minChanged}`}
            </dd>
          </>
        )}
        <dt>{c.metric === "paired" ? "Average difference" : "Average"}</dt>
        <dd>{none ? "not measured yet" : <b>{val(c.est.mean, c.unit)}</b>}</dd>
        <dt>Standard error</dt>
        <dd>{none ? "not measured yet" : `± ${val(c.est.se, c.unit, false)}`}</dd>
        {c.est.ci && (
          <>
            <dt>95% interval</dt>
            <dd>
              {bare(c.est.ci[0], c.unit)} to {val(c.est.ci[1], c.unit)}
            </dd>
          </>
        )}
        {sprt && llr ? (
          <>
            <dt>log-LR</dt>
            <dd>
              <b>
                {llr.exact ? "" : "about "}
                {signed(llr.value, 2)}
              </b>
            </dd>
            <dt>Limits</dt>
            <dd>
              {signed(bounds(sprt).lower, 2)} and {signed(bounds(sprt).upper, 2)}
            </dd>
          </>
        ) : (
          <>
            <dt>t</dt>
            <dd>{none ? "not measured yet" : <b>{signed(c.est.t, 2)}</b>}</dd>
            <dt>Needed at a look</dt>
            <dd>at least {plain(c.rule.threshold)}</dd>
            <dt>Looks used</dt>
            <dd>
              <b>{looksUsed}</b> of {dk(c.rule.maxLooks)}
            </dd>
            {c.status === "skygge" && (
              <>
                <dt>Next look</dt>
                <dd>n = {nextLookAt}</dd>
              </>
            )}
          </>
        )}
        <dt>Sealed</dt>
        <dd title={c.sealedUtc}>
          {sealed}
        </dd>
        <dt>Seal</dt>
        <dd title={`sha256 ${c.sealHash}`}>{c.sealHash.slice(0, 8)}…</dd>
      </dl>
    </section>
  );
}

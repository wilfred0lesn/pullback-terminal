"use client";

// /lab: kandidaterne mod deres grænser, to 3D-overflader, forløb, beslutningstid, runde 4 og protokol.
// Kun information: Lab ændrer aldrig signal, parametre eller risiko.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { dayYear } from "@/lib/format";
import { isAbort, politeFetch } from "@/lib/politeFetch";
import { toCsv } from "@/lib/screens";
import { Fact, Sheet, Tabs } from "../sheet";
import { download } from "../stocks/AnalysisViews";
import { LAB_TABS, parseLabCmd, suggestLab, type LabCmd, type LabTab } from "./commands";
import { downloadLabCsv, Idle, LabCards, useLabStatus } from "./LabCards";
import { ForloebTab, ProtokolTab, Runde4Tab, sealsOf, SurfaceTab, TidTab, type SurfaceKind, type SurfaceSettings } from "./LabTabs";
import { sortCandidates, STATUS_LABEL, statusCounts } from "./logic";
import type { ProtocolText, Round4Summary } from "./round4";
import { surfaceLoadFrom, type SurfaceLoad } from "./surfaceData";
import type { LabCandidate } from "./types";

/** Hent overfladen første gang, den skal vises (ingen polling). mock = testdata (kun udvikling). */
function useSurface(enabled: boolean, mock: boolean) {
  const [tries, setTries] = useState(0);
  const [res, setRes] = useState<{ key: number; load: SurfaceLoad } | null>(null);
  const [waitKey, setWaitKey] = useState<number | null>(null);
  const want = enabled || res !== null;
  useEffect(() => {
    if (!want) return;
    let live = true;
    const ac = new AbortController();
    const done = (load: SurfaceLoad) => live && setRes({ key: tries, load });
    if (mock && process.env.NODE_ENV !== "production") {
      void import("./surfaceMock").then((m) => done({ state: "ok", data: m.makeSurfaceMock() }));
    } else {
      politeFetch("/api/lab/surface", { cache: "no-store" }, { signal: ac.signal, onWait: () => setWaitKey(tries) })
        .then(async (r) => done(surfaceLoadFrom(r.status, await r.json().catch(() => null))))
        .catch((e) => !isAbort(e) && done({ state: "error", error: "No connection to the server." }));
    }
    return () => {
      live = false;
      ac.abort();
    };
    // want forbliver sand, når der er et svar, så senere faneskift genbruger svaret (nyt kald kun ved Try again)
  }, [want, tries, mock]);
  const load = res && res.key === tries ? res.load : null;
  return { load, busy: !load && waitKey === tries, retry: () => setTries((n) => n + 1) };
}

export default function LabTerminal(props: { mock: boolean; initialTab: LabTab; round4: Round4Summary | null; protocol: ProtocolText[] }) {
  const router = useRouter();
  const status = useLabStatus(props.mock);
  const [tab, setTabState] = useState<LabTab>(props.initialTab);
  const [kind, setKind] = useState<SurfaceKind>("sharpe");
  const [settings, setSettings] = useState<SurfaceSettings>({ persp: true, plane: true });
  const [selId, setSelId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; warn: boolean } | null>(null);
  const surface = useSurface((tab === "overflade" && kind === "sharpe") || tab === "forloeb", props.mock);

  const flash = useCallback((text: string, warn = false) => {
    setMsg({ text, warn });
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 5000);
  }, []);

  const load = status.load;
  const candidates: LabCandidate[] = useMemo(() => (load && (load.state === "ok" || load.state === "mock") ? sortCandidates(load.candidates) : []), [load]);
  const asOf = load && (load.state === "ok" || load.state === "mock") ? load.asOf : null;
  const mockData = load?.state === "mock";
  const selected = candidates.find((c) => c.id === selId) ?? candidates.find((c) => c.status === "skygge") ?? candidates[0] ?? null;
  const counts = statusCounts(candidates);

  const setTab = useCallback((t: LabTab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "oversigt") u.searchParams.delete("tab");
    else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  }, []);

  const csvCandidates = () => (candidates.length ? downloadLabCsv(candidates) : flash("There are no candidates to save.", true));
  const csvSurface = () => {
    const s = surface.load;
    if (s?.state !== "ok") return flash("The Sharpe surface is not published yet.", true);
    download("lab-sharpe-surface.csv", toCsv(["Stream", "Family", "Name", ...s.data.months], s.data.streams.map((x, j) => [x.id, x.family, x.label, ...s.data.sharpe12[j]])));
  };

  const run = (c: LabCmd) => {
    switch (c.kind) {
      case "tab":
        return setTab(c.tab);
      case "surface":
        setKind(c.surface);
        return setTab("overflade");
      case "csv":
        return csvCandidates();
      case "go":
        return router.push(c.href);
      case "unknown":
        return flash(`Unknown command: ${c.text}. Try OVERVIEW, SURFACE, PROGRESS, TIME, ROUND4, PROTOCOL, CSV or TERMINAL.`, true);
    }
  };
  const runCmd = (raw: string) => {
    const c = parseLabCmd(raw);
    if (c) run(c);
  };
  const accepts = (raw: string) => {
    const c = parseLabCmd(raw);
    return !!c && c.kind !== "unknown";
  };

  return (
    <Sheet
      page="lab"
      className="labp"
      title="Lab"
      sub={props.mock ? "Local test data (development only): candidates and surface are invented" : "Information only. Lab never changes signals, parameters or risk"}
      tag={props.mock ? "Test data" : undefined}
      facts={
        <>
          <Fact k="Candidates">{load ? candidates.length : "–"}</Fact>
          <Fact k="In test">{load ? counts.skygge : "–"}</Fact>
          <Fact k="Rejected">{load ? counts.afvist : "–"}</Fact>
          <Fact k="Status as of">{asOf ? dayYear(asOf.slice(0, 10)) : "–"}</Fact>
        </>
      }
      tabs={<Tabs<LabTab> label="Views in Lab" value={tab} onPick={setTab} items={LAB_TABS.map((t) => ({ id: t.id, name: t.label }))} />}
      commands={{ run: runCmd, accepts, suggest: (r) => suggestLab(r) }}
      msg={msg}
    >
      {(tab === "overflade" || tab === "forloeb") && (
        <div className="lb-tools">
          <label>
            <span>Candidate</span>
            <select className="inp" value={selected?.id ?? ""} onChange={(e) => setSelId(e.target.value)} disabled={!candidates.length}>
              {!candidates.length && <option value="">None</option>}
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}, {STATUS_LABEL[c.status].toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          {tab === "overflade" && (
            <label>
              <span>Surface</span>
              <select className="inp" value={kind} onChange={(e) => setKind(e.target.value as SurfaceKind)}>
                <option value="sharpe">Rolling Sharpe (23 streams and C1)</option>
                <option value="tid">Years to a decision</option>
              </select>
            </label>
          )}
          <span className="sp" />
          {tab === "overflade" && kind === "sharpe" && (
            <button className="btn sm" onClick={csvSurface}>
              Surface as CSV
            </button>
          )}
          <button className="btn sm" onClick={csvCandidates} disabled={!candidates.length}>
            Candidates as CSV
          </button>
        </div>
      )}

      <div className="lb" role="region" aria-label={LAB_TABS.find((t) => t.id === tab)?.label}>
        {!load && tab !== "runde4" && tab !== "protokol" && tab !== "overflade" ? (
          <Idle role="status" title={status.busy ? "The server is busy. One moment…" : "Loading candidates…"} />
        ) : load?.state === "error" && (tab === "oversigt" || tab === "forloeb" || tab === "tid") ? (
          <Idle role="alert" title={load.error}>
            <button className="btn" onClick={status.retry}>
              Try again
            </button>
          </Idle>
        ) : tab === "oversigt" ? (
          load?.state === "none" ? (
            <Idle title="No Lab status yet" text="Quant publishes the status of the candidates when they are sealed. Until then there is nothing to show." />
          ) : (
            <LabCards candidates={candidates} bad={load?.state === "ok" ? load.bad : 0} asOf={asOf} mock={mockData} onCsv={csvCandidates} onOpen={(id) => (setSelId(id), setTab("forloeb"))} />
          )
        ) : tab === "overflade" ? (
          <SurfaceTab
            kind={kind}
            surface={surface.load}
            surfaceBusy={surface.busy}
            onRetry={surface.retry}
            candidates={candidates}
            selected={selected}
            settings={settings}
            onSettings={setSettings}
            mock={props.mock}
          />
        ) : tab === "forloeb" ? (
          <ForloebTab c={selected} surface={surface.load} surfaceBusy={surface.busy} />
        ) : tab === "tid" ? (
          <TidTab candidates={candidates} />
        ) : tab === "runde4" ? (
          <Runde4Tab r4={props.round4} candidates={candidates} />
        ) : (
          <ProtokolTab seals={sealsOf(props.round4, candidates)} texts={props.protocol} />
        )}
      </div>
    </Sheet>
  );
}

"use client";

// Quants FX-skærme (kun information — ændrer aldrig signal, parametre eller sizing):
//   FWD  forward-monitor: virker C1 stadig? (F1)
//   PASS pass-chance mod usikkerheden i edge + Kelly-reference (F2 + F3)
//   VOL  volatilitetskontekst (GARCH) pr. par (F4, beregnet på serveren: /api/fx/vol)
// Alt regnes dovent, når skærmen åbnes, ud fra det snapshot og den journal terminalen allerede har.

import { useEffect, useMemo, useRef, useState } from "react";
import { day } from "@/lib/format";
import type { AnalysisPanel } from "@/lib/quant/equity/types";
import {
  monitorPanels,
  runMonitor,
  type FwdJournalTrade,
  type FwdModelTrade,
} from "@/lib/quant/forward/monitor";
import { OOS_BENCHMARK } from "@/lib/quant/forward/oosBenchmark";
import type { McInput } from "@/lib/quant/montecarlo";
import {
  fxVolPanel,
  kellyFraction,
  kellyPanel,
  kellyRef,
  passSensitivityPanel,
  type FxVolCtx,
} from "@/lib/quant/riskref";
import { BUSY_TEXT, isAbort, politeFetch } from "@/lib/politeFetch";
import { runPassSensitivity, type PassSensEvent } from "@/lib/quant/passSensClient";
import type { Snapshot } from "@/lib/snapshot";
import type { TradeRow } from "@/lib/store";
import { Modal } from "./modals";
import { AnalysisCard, type LineView } from "./stocks/AnalysisViews";

/** Out-of-sample-referencen (hold-out + friske par), samme tal som FWD-panelets benchmark */
const OOS_MEAN =
  OOS_BENCHMARK.reduce((a, x) => a + x[2], 0) / OOS_BENCHMARK.length;
const signedR = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}R`;

function Grid({ panels, file }: { panels: AnalysisPanel[]; file: string }) {
  return (
    <div className="st-grid qs-grid">
      {panels.map((a) => (
        <AnalysisCard key={a.id} a={a} file={file} />
      ))}
    </div>
  );
}

function Busy({ text }: { text: string }) {
  return (
    <div className="empty st-fill" role="status">
      <span className="st-spin" aria-hidden />
      {text}
    </div>
  );
}

// ── FWD ────────────────────────────────────────────────────────────────────
export function FwdScreen(props: {
  snap: Snapshot;
  trades: TradeRow[];
  accountId: string;
  accountName: string;
  onClose: () => void;
}) {
  const { snap, trades, accountId } = props;
  const panels = useMemo(() => {
    const modelAll: FwdModelTrade[] = snap.model.trades.map((t) => ({
      sym: snap.model.syms[t[0]],
      signalDate: t[2],
      exitDate: t[4],
      r: t[7],
    }));
    const journal: FwdJournalTrade[] = trades
      .filter((x) => x.status === "closed" && x.account_id === accountId)
      .map((x) => ({
        sym: x.symbol,
        signalDate: x.signal_date,
        openedDate: x.opened_at.slice(0, 10),
        r: x.r_mult,
      }));
    return monitorPanels(runMonitor(modelAll, journal));
  }, [snap, trades, accountId]);
  return (
    <Modal
      title={`FWD · FORWARD-MONITOR · ${props.accountName}`}
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        Følger modellens handler efter start og sammenligner dem med backtesten.
        Kun information: monitoren ændrer aldrig signal, parametre eller sizing.
      </p>
      <Grid panels={panels} file="fwd" />
    </Modal>
  );
}

/** Visning: noter fra src/lib skriver horisonten i år ("Horisont 2.0 år."). Den erstattes af serverens horisont i handler, eller fjernes. */
function tradesHorizon(panel: AnalysisPanel, n: number | null): AnalysisPanel {
  if (!panel.note || !/Horisont\s+[\d.,]+\s+år\./.test(panel.note)) return panel;
  return { ...panel, note: panel.note.replace(/Horisont\s+[\d.,]+\s+år\./, n != null ? `Horisont: de næste ${n} handler.` : "").replace(/\s{2,}/g, " ").trim() };
}

// ── PASS (+ KELLY) ─────────────────────────────────────────────────────────
/** Tilføj out-of-sample-edge som lodret markør på kurven og som egen række med P(pass) (lineært mellem kurvens punkter). */
function withOos(panel: AnalysisPanel, points: { expR: number; pPass: number }[]): AnalysisPanel {
  if (points.length < 2) return panel;
  let i = -1;
  for (let k = 1; k < points.length; k++)
    if (points[k].expR >= OOS_MEAN && points[k - 1].expR <= OOS_MEAN) {
      i = k - 1 + (OOS_MEAN - points[k - 1].expR) / (points[k].expR - points[k - 1].expR);
      break;
    }
  if (i < 0) return panel;
  const k = Math.floor(i);
  const p = points[k].pPass + (i - k) * ((points[Math.min(k + 1, points.length - 1)]?.pPass ?? points[k].pPass) - points[k].pPass);
  return {
    ...panel,
    views: panel.views.map((v) =>
      v.kind === "stats"
        ? { ...v, rows: [...v.rows, { label: `P(pass) ved OOS-edge ${signedR(OOS_MEAN)}`, value: +(p * 100).toFixed(1), unit: "%" as const, digits: 0, hint: "mest ærlige bud" }] }
        : v.kind === "line"
          ? ({ ...v, xMarks: [{ i, label: `OOS ${signedR(OOS_MEAN)}`, color: "blue" }] } satisfies LineView)
          : v,
    ),
  };
}

export function PassScreen(props: {
  mcInput: McInput;
  horizonYears: number;
  /** Serverens horisont i handler (pass.horizonTrades fra /api/dashboard). Kun visning; null = ingen horisont vist. */
  horizonTrades?: number | null;
  riskUsd: number;
  bufferUsd: number;
  accountUsd: number;
  accountName: string;
  /** Hvilken edge Monte Carlo-panelet bruger (terminalens backtest eller TradingView-referencen) */
  edgeLabel: string;
  onClose: () => void;
}) {
  const { mcInput, horizonYears, riskUsd, bufferUsd, accountUsd } = props;
  const r = useMemo(() => mcInput.samples.map((s) => s.r), [mcInput]);
  const center = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
  const kelly = useMemo(() => {
    const p = kellyPanel(kellyRef(r, riskUsd, bufferUsd, accountUsd));
    if (p.status !== "ok" || !r.length) return p;
    // Samme handler forskudt til out-of-sample-edge (det mest ærlige bud på edge)
    const fOos = kellyFraction(r.map((x) => x - center + OOS_MEAN));
    return {
      ...p,
      views: p.views.map((v) =>
        v.kind === "stats"
          ? { ...v, rows: [...v.rows, { label: `Kelly f* ved OOS-edge ${signedR(OOS_MEAN)}`, value: +(fOos * 100).toFixed(2), unit: "%" as const, digits: 2, tone: "amber" as const, hint: "mest ærlige bud" }] }
          : v,
      ),
    };
  }, [r, center, riskUsd, bufferUsd, accountUsd]);
  // Simuleringen er tung (13 × Monte Carlo): den køres først, når man trykker BEREGN, i en web worker (Quants
  // passSensClient). Et groft første trin vises straks som "Foreløbigt" og erstattes af det fulde trin.
  type Prog = { stage: number; paths: number; done: number; total: number };
  const [sens, setSens] = useState<
    | { state: "idle" }
    | { state: "busy"; prog: Prog | null; prelim: { panel: AnalysisPanel; paths: number } | null }
    | { state: "ok"; panel: AnalysisPanel; paths: number }
    | { state: "error"; message: string }
  >({ state: "idle" });
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      cancelRef.current?.();
      cancelRef.current = null;
    },
    [],
  );
  const run = () => {
    cancelRef.current?.();
    setSens({ state: "busy", prog: null, prelim: null });
    const n = r.length;
    const sd = n > 1 ? Math.sqrt(r.reduce((a, x) => a + (x - center) ** 2, 0) / (n - 1)) : 0;
    const onEvent = (e: PassSensEvent) => {
      if (e.kind === "error") {
        cancelRef.current = null;
        setSens({ state: "error", message: e.message });
      } else if (e.kind === "progress") {
        setSens((cur) => (cur.state === "busy" ? { ...cur, prog: { stage: e.stage, paths: e.paths, done: e.done, total: e.total } } : cur));
      } else {
        const panel = tradesHorizon(withOos(passSensitivityPanel(e.result, center, horizonYears), e.result.points), props.horizonTrades ?? null);
        if (e.final) {
          cancelRef.current = null;
          setSens({ state: "ok", panel, paths: e.paths });
        } else {
          setSens((cur) => (cur.state === "busy" ? { ...cur, prelim: { panel, paths: e.paths } } : cur));
        }
      }
    };
    cancelRef.current = runPassSensitivity({ base: { ...mcInput, paths: 2000, keep: 0 }, center, se: n ? sd / Math.sqrt(n) : 0 }, onEvent);
  };
  const prog = sens.state === "busy" ? sens.prog : null;
  const progPct = prog ? Math.round((prog.done / Math.max(1, prog.total)) * 100) : 0;
  const shown = sens.state === "ok" ? sens.panel : sens.state === "busy" ? (sens.prelim?.panel ?? null) : null;
  return (
    <Modal
      title={`PASS · PASS-CHANCE OG KELLY · ${props.accountName}`}
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        Hvor meget afhænger pass-chancen af, at edge er usikker? Samme simulator
        og konto som Monte Carlo-panelet. Kun information, ikke en anbefaling om
        sizing.
      </p>
      <p className="note">
        Simulering ud fra historiske handler – usikker. Pass-chancen afhænger mere af den ukendte sande edge end af sizing. Se
        intervallet. Kelly er en teoretisk reference – ikke en anbefalet risiko.
      </p>
      <p className="note warn">
        To bud på edge: <b>{signedR(center)}</b> er Monte Carlo-panelets tal ({props.edgeLabel}) og indeholder handler fra de
        data, modellen blev udviklet på, så det er for optimistisk. <b>{signedR(OOS_MEAN)}</b> kommer kun fra{" "}
        {OOS_BENCHMARK.length} handler på par, modellen aldrig har set, og er det mest ærlige bud. Kurven er centreret om det
        første; den blå lodrette linje og de gule rækker viser det ærlige.
      </p>
      <div className="st-grid qs-grid">
        {shown ? (
          <div className="pass-wrap">
            {sens.state === "busy" && sens.prelim && (
              <div className="pass-prelim" role="status">
                <span className="chip solid-amber">FORELØBIGT</span>
                <span>
                  Foreløbigt ({sens.prelim.paths.toLocaleString("en-US")} stier) – forfines…
                  {prog && prog.paths > sens.prelim.paths && ` ${prog.done}/${prog.total} punkter med ${prog.paths.toLocaleString("en-US")} stier`}
                </span>
                <span className="pass-bar" aria-hidden>
                  <i style={{ width: `${prog && prog.paths > sens.prelim.paths ? progPct : 0}%` }} />
                </span>
              </div>
            )}
            <AnalysisCard a={shown} file="pass" />
          </div>
        ) : (
          <div className="panel st-a">
            <header className="panel-h">
              <span className="t">PASS-CHANCE MOD USIKKERHEDEN I EDGE</span>
            </header>
            <div className="panel-b">
              {sens.state === "busy" ? (
                <div className="pass-busy" role="status">
                  <Busy text={prog ? `Groft første trin: ${prog.done}/${prog.total} punkter (${prog.paths.toLocaleString("en-US")} stier)…` : "Starter beregningen…"} />
                  <span className="pass-bar" aria-hidden>
                    <i style={{ width: `${progPct}%` }} />
                  </span>
                </div>
              ) : sens.state === "error" ? (
                <div className="empty st-fill">
                  <div className="dn">Beregningen fejlede: {sens.message}</div>
                  <button className="btn pri" onClick={run}>
                    PRØV IGEN
                  </button>
                </div>
              ) : (
                <div className="empty st-fill">
                  <div className="dim">
                    {props.horizonTrades != null ? `Horisont: de næste ${props.horizonTrades} handler. ` : ""}13 punkter × 2000
                    stier. Tager typisk et par sekunder.
                  </div>
                  <button className="btn pri" onClick={run}>
                    BEREGN
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        <AnalysisCard a={kelly} file="kelly" />
      </div>
    </Modal>
  );
}

// ── VOL ────────────────────────────────────────────────────────────────────
interface VolResp {
  ok: boolean;
  asof?: string;
  syms?: string[];
  rows?: (FxVolCtx | null)[];
  error?: string;
}

export function VolScreen(props: { onClose: () => void }) {
  const [tries, setTries] = useState(0);
  const [res, setRes] = useState<{
    key: number;
    load:
      | { state: "ok"; asof: string; panel: AnalysisPanel }
      | { state: "error"; error: string };
  } | null>(null);
  const [waitKey, setWaitKey] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    // Ét kald, når skærmen åbnes; ved fejl prøver man selv igen. Kun 429 (serveren har travlt) ventes der
    // stille på efter Retry-After; lukkes skærmen imens, afbrydes ventetiden.
    politeFetch("/api/fx/vol", { cache: "no-store" }, { signal: ac.signal, onWait: () => setWaitKey(tries) })
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as VolResp | null;
        if (!live) return;
        if (r.status === 429)
          return setRes({ key: tries, load: { state: "error", error: BUSY_TEXT } });
        if (r.status === 401)
          return setRes({
            key: tries,
            load: {
              state: "error",
              error: "Sessionen er udløbet. Log ind igen.",
            },
          });
        if (!body?.ok || !body.rows || !body.syms)
          return setRes({
            key: tries,
            load: {
              state: "error",
              error:
                body?.error ?? `Kunne ikke hente volatilitet (${r.status}).`,
            },
          });
        setRes({
          key: tries,
          load: {
            state: "ok",
            asof: body.asof ?? "",
            panel: fxVolPanel(body.rows, body.syms),
          },
        });
      })
      .catch(
        (e) =>
          live &&
          !isAbort(e) &&
          setRes({
            key: tries,
            load: { state: "error", error: "Ingen forbindelse til serveren." },
          }),
      );
    return () => {
      live = false;
      ac.abort();
    };
  }, [tries]);
  const load = res && res.key === tries ? res.load : null;
  const busy = load?.state === "error" && load.error === BUSY_TEXT;
  return (
    <Modal
      title="VOL · VOLATILITETSKONTEKST PR. PAR"
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        Kun information: vol-filtre blev testet og forkastet i runde 3, så intet
        her påvirker signaler eller sizing.
        {load?.state === "ok" && load.asof
          ? ` Beregnet på dagsbarer pr. ${day(load.asof)}.`
          : ""}
      </p>
      {!load ? (
        <Busy text={waitKey === tries ? "Serveren har travlt. Vent et øjeblik…" : "Henter volatilitet…"} />
      ) : load.state === "error" ? (
        <div className="empty st-fill" role={busy ? "status" : "alert"}>
          <div className={busy ? "dim" : "dn"}>{load.error}</div>
          <button className="btn sm" onClick={() => setTries((n) => n + 1)}>
            PRØV IGEN
          </button>
        </div>
      ) : (
        <Grid panels={[load.panel]} file="vol" />
      )}
    </Modal>
  );
}

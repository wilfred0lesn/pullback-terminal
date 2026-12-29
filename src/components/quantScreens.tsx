"use client";

// Quants FX-skærme (kun information — ændrer aldrig signal, parametre eller sizing):
//   FWD  forward-monitor: virker C1 stadig? (F1)
//   PASS pass-chance mod usikkerheden i edge + Kelly-reference (F2 + F3)
//   VOL  volatilitetskontekst (GARCH) pr. par (F4, beregnet på serveren: /api/fx/vol)
// Alt regnes dovent, når skærmen åbnes, ud fra det snapshot og den journal terminalen allerede har.

import { useEffect, useMemo, useRef, useState } from "react";
import { day, num, rMult } from "@/lib/format";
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
import { AnalysisCard, analysisCsv, download, type LineView } from "./stocks/AnalysisViews";
import { toCsv } from "@/lib/screens";
import { Drawing, Line, Span } from "./drawing";

/** Out-of-sample-referencen (hold-out + friske par), samme tal som FWD-panelets benchmark */
const OOS_MEAN =
  OOS_BENCHMARK.reduce((a, x) => a + x[2], 0) / OOS_BENCHMARK.length;
const signedR = (x: number) => rMult(x, 3);

/** Teksterne fra src/lib er skrevet til regnearket. Her får de samme minus, R og procent som resten af siden; tallene er de samme. */
const tidy = (t: string) => t.replace(/(\d)R\b/g, "$1 R").replace(/(\d) %/g, "$1%").replace(/(^|[\s(/])-(?=\d)/g, "$1−");
function tidied(a: AnalysisPanel): AnalysisPanel {
  return {
    ...a,
    title: tidy(a.title),
    note: a.note && tidy(a.note),
    views: a.views.map((v) => (v.kind === "stats" ? { ...v, rows: v.rows.map((r) => ({ ...r, label: tidy(r.label), hint: r.hint && tidy(r.hint) })) } : v)),
  };
}

function Grid({ panels, file }: { panels: AnalysisPanel[]; file: string }) {
  return (
    <div className="st-grid qs-grid">
      {panels.map((a) => (
        <AnalysisCard key={a.id} a={tidied(a)} file={file} />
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
      title={`FWD · does the model still work? · ${props.accountName}`}
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        Follows the model&apos;s trades after the start and compares them with the backtest. Information only: the monitor never changes signals, parameters or sizing.
      </p>
      <Grid panels={panels} file="fwd" />
    </Modal>
  );
}

const HORIZON = /Hori[sz]ont?\s+[\d.,]+\s+(år|years?)\./;
/** Visning: noter fra src/lib skriver horisonten i år ("Horizon 2.0 years.", før "Horisont 2.0 år."). Den erstattes af serverens horisont i handler, eller fjernes. */
function tradesHorizon(panel: AnalysisPanel, n: number | null): AnalysisPanel {
  if (!panel.note || !HORIZON.test(panel.note)) return panel;
  return { ...panel, note: panel.note.replace(HORIZON, n != null ? `Horizon: the next ${n} trades.` : "").replace(/\s{2,}/g, " ").trim() };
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
        ? { ...v, rows: [...v.rows, { label: `P(pass) at OOS edge ${signedR(OOS_MEAN)}`, value: +(p * 100).toFixed(1), unit: "%" as const, digits: 0, hint: "most honest estimate" }] }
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
          ? { ...v, rows: [...v.rows, { label: `Kelly f* at OOS edge ${signedR(OOS_MEAN)}`, value: +(fOos * 100).toFixed(2), unit: "%" as const, digits: 2, tone: "amber" as const, hint: "most honest estimate" }] }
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
      title={`PASS · chance to pass · ${props.accountName}`}
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        How much does the chance to pass depend on the edge being uncertain? Same simulator and account as the Monte Carlo panel. Information only, not a recommendation on sizing.
      </p>
      <p className="note">
        A simulation from historical trades, and it is uncertain. The chance to pass depends more on the unknown true edge than on sizing. See the range. Kelly is a theoretical reference, not a recommended risk.
      </p>
      <p className="note warn">
        Two estimates of the edge: <b>{signedR(center)}</b> is the Monte Carlo panel&apos;s number ({props.edgeLabel}) and includes trades from the data the model was developed on, so it is too optimistic. <b>{signedR(OOS_MEAN)}</b> comes only from{" "}
        {OOS_BENCHMARK.length} trades on pairs the model has never seen, and is the most honest estimate. The curve is centred on the first one. The vertical line marked OOS and the rows with the OOS edge show the honest one.
      </p>
      <div className="st-grid qs-grid">
        {shown ? (
          <div className="pass-wrap">
            {sens.state === "busy" && sens.prelim && (
              <div className="pass-prelim" role="status">
                <span className="chip solid-amber">Preliminary</span>
                <span>
                  Preliminary ({sens.prelim.paths.toLocaleString("en-US")} paths), refining…
                  {prog && prog.paths > sens.prelim.paths && ` ${prog.done}/${prog.total} points with ${prog.paths.toLocaleString("en-US")} paths`}
                </span>
                <span className="pass-bar" aria-hidden>
                  <i style={{ width: `${prog && prog.paths > sens.prelim.paths ? progPct : 0}%` }} />
                </span>
              </div>
            )}
            <AnalysisCard a={tidied(shown)} file="pass" />
          </div>
        ) : (
          <div className="panel st-a">
            <header className="panel-h">
              <span className="t">Chance to pass against the uncertainty in the edge</span>
            </header>
            <div className="panel-b">
              {sens.state === "busy" ? (
                <div className="pass-busy" role="status">
                  <Busy text={prog ? `Rough first step: ${prog.done}/${prog.total} points (${prog.paths.toLocaleString("en-US")} paths)…` : "Starting the calculation…"} />
                  <span className="pass-bar" aria-hidden>
                    <i style={{ width: `${progPct}%` }} />
                  </span>
                </div>
              ) : sens.state === "error" ? (
                <div className="empty st-fill">
                  <div className="white">The calculation failed: {sens.message}</div>
                  <button className="btn pri" onClick={run}>
                    Try again
                  </button>
                </div>
              ) : (
                <div className="empty st-fill">
                  <div className="dim">
                    {props.horizonTrades != null ? `Horizon: the next ${props.horizonTrades} trades. ` : ""}13 points × 2000 paths. Usually takes a few seconds.
                  </div>
                  <button className="btn pri" onClick={run}>
                    Calculate
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        <AnalysisCard a={tidied(kelly)} file="kelly" />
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

/** Hvert par på den samme akse: prognosen som streg og det sandsynlige spænd bag den */
function VolRows({ a }: { a: AnalysisPanel }) {
  const rows = a.views.flatMap((v) => (v.kind === "stats" ? v.rows : [])).filter((r) => typeof r.value === "number" && r.ci);
  if (a.status !== "ok" || !rows.length) return <Grid panels={[a]} file="vol" />;
  const max = Math.max(...rows.map((r) => r.ci![1])) * 1.05;
  const csv = () => {
    const { header, rows: out } = analysisCsv(a);
    download("vol-" + a.id + ".csv", toCsv(header, out));
  };
  return (
    <>
      <div className="scr-bar">
        <span className="dim">Volatility per year. The line is the forecast, the field is 95% of the simulated outcomes.</span>
        <span className="sp" />
        <button type="button" className="btn sm" onClick={csv}>
          Save CSV
        </button>
      </div>
      <div className="scr-scroll">
        <table className="tbl static qs-vol">
          <thead>
            <tr>
              <th>Pair</th>
              <th>Forecast</th>
              <th className="l">0 to {num(max, 0)}%</th>
              <th>Range</th>
              <th className="l">Now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="white">{r.label}</td>
                <td className="white">{num(r.value as number, r.digits ?? 1)}%</td>
                <td className="l">
                  <Drawing height={20} label={`${num(r.ci![0], 1)} to ${num(r.ci![1], 1)} percent`}>
                    {({ w }) => (
                      <>
                        <Line x1={0} x2={w} y1={10} y2={10} kind="hair" />
                        <Span x0={0} x1={w} y={10} h={8} min={0} max={max} lo={r.ci![0]} hi={r.ci![1]} marks={[{ v: r.value as number, kind: "value" }]} />
                      </>
                    )}
                  </Drawing>
                </td>
                <td>
                  {num(r.ci![0], 1)} to {num(r.ci![1], 1)}%
                </td>
                <td className="l">{r.hint && tidy(r.hint)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {a.note && <p className="note">{tidy(a.note)}</p>}
    </>
  );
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
              error: "Your session has expired. Sign in again.",
            },
          });
        if (!body?.ok || !body.rows || !body.syms)
          return setRes({
            key: tries,
            load: {
              state: "error",
              error:
                body?.error ?? `Could not load volatility (${r.status}).`,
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
            load: { state: "error", error: "No connection to the server." },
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
      title="VOL · volatility per pair"
      size="xl"
      onClose={props.onClose}
    >
      <p className="note">
        Information only: volatility filters were tested and rejected in round 3, so nothing here affects signals or sizing.
        {load?.state === "ok" && load.asof
          ? ` Calculated on daily bars as of ${day(load.asof)}.`
          : ""}
      </p>
      {!load ? (
        <Busy text={waitKey === tries ? "The server is busy. Wait a moment…" : "Loading volatility…"} />
      ) : load.state === "error" ? (
        <div className="empty st-fill" role={busy ? "status" : "alert"}>
          <div className={busy ? "dim" : "dn"}>{load.error}</div>
          <button className="btn sm" onClick={() => setTries((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <VolRows a={load.panel} />
      )}
    </Modal>
  );
}

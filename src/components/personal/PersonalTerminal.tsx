"use client";

// MIN KANT: brugerens egen manuelle handel (FTMO's trading-journal.csv). Helt adskilt fra C1-modellen
// og aktiesiden: ingen tal herfra blandes med modellens, og intet her påvirker signaler eller sizing.
// Rapporten regnes på serveren (Quants funktioner); siden viser kun resultatet.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clock, cls, day } from "@/lib/format";
import { BUSY_TEXT, BusyError, isAbort, politeFetch } from "@/lib/politeFetch";
import { parseMoney, parseNumber } from "../calc/parse";
import { Modal } from "../modals";
import { Panel } from "../panels";
import { Side } from "../drawing";
import { HeadRow, Sheet, Tabs, useMemory } from "../sheet";
import {
  KANT_CMDS,
  parseKantCmd,
  suggestKant,
  type KantCmdId,
} from "./commands";
import { Compare, phase as accPhase } from "./Compare";
import { EdgeDrawing, EdgeFacts, EdgeMeasures, inOrder, sideWord } from "./EdgeDrawing";
import { defaultAccount } from "./edgeStats";
import { JOURNAL, ModelPanel } from "./ModelPanel";
import { f, glide, money, pct, sgnR, usd } from "./format";
import {
  isFullReport,
  type AnalyzedTrade,
  type ImportResp,
  type PassGrid,
  type PersonalAccount,
  type PersonalReport,
  type PersonalResp,
  type PersonalSummary,
  type PersonalWarnings,
  type Phase,
} from "./types";

const MAX_BYTES = 1024 * 1024;
const FEW = 30;
const LIST_STEP = 200;

// ── API ────────────────────────────────────────────────────────────────────
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await politeFetch(url, { cache: "no-store", ...init });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new Error("No connection to the server.");
  }
  if (res.status === 429) throw new BusyError();
  const body = (await res.json().catch(() => null)) as
    (T & { ok?: boolean; error?: string }) | null;
  if (res.status === 401)
    throw new Error("Your session has expired. Sign in again.");
  if (res.status === 413)
    throw new Error(body?.error ?? "The file is too large (at most 1 MB).");
  if (res.status === 415)
    throw new Error(body?.error ?? "The file must be a CSV file.");
  if (res.status === 404 && !body)
    throw new Error("My Edge is not set up on the server yet.");
  if (!body || body.ok !== true)
    throw new Error(body?.error || `Server error (${res.status}).`);
  return body;
}

interface Api {
  get: () => Promise<PersonalResp>;
  put: (a: PersonalAccount | null) => Promise<PersonalResp>;
  import: (f: File) => Promise<ImportResp>;
  delete: () => Promise<{ ok: true; deleted: number }>;
}

const realApi: Api = {
  get: () => call<PersonalResp>("/api/personal"),
  put: (account) =>
    call<PersonalResp>("/api/personal", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account }),
    }),
  // Rå CSV i kroppen (ikke multipart): serveren tæller bytes undervejs og stopper ved 1 MB
  import: (file) =>
    call<ImportResp>("/api/personal/import", {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: file,
    }),
  delete: () =>
    call("/api/personal", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "SLET" }),
    }),
};

// Kun i udvikling (?mock=1). NODE_ENV-tjekket fjerner importen i produktion, så testdata ikke ender i dens filer
const devMockApi: Api | null =
  process.env.NODE_ENV === "production"
    ? null
    : {
        get: () => import("./mock").then((m) => m.mockApi.get()),
        put: (a) => import("./mock").then((m) => m.mockApi.put(a)),
        import: (f) => import("./mock").then((m) => m.mockApi.import(f)),
        delete: () => import("./mock").then((m) => m.mockApi.delete()),
      };

// ── Formatering ────────────────────────────────────────────────────────────
const phaseText = (p: Phase) => (p === "funded" ? "Funded" : p === 1 ? "Challenge" : "Verification");
// Tidspunkter kommer som ISO UTC ("…Z"); de vises i dansk tid
const dkDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** "2026-11-17T09:12:00Z" → "Tue 17 Nov" (dansk dato) */
const dkDay = (iso: string | null | undefined) =>
  iso && Number.isFinite(Date.parse(iso))
    ? day(dkDateFmt.format(Date.parse(iso)))
    : "–";
const dt = (iso: string) =>
  `${dkDay(iso)} ${clock(Date.parse(iso), "Europe/Copenhagen", false)}`;

type Load =
  | { state: "loading" }
  | { state: "error"; error: string }
  | { state: "ok"; data: PersonalResp };

export default function PersonalTerminal({ mock }: { mock: boolean }) {
  const router = useRouter();
  const api = (mock && devMockApi) || realApi;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [msg, setMsg] = useState<{ text: string; warn: boolean } | null>(null);
  const [imp, setImp] = useState<
    | { state: "idle" }
    | { state: "busy"; name: string }
    | { state: "done"; name: string; res: ImportResp }
  >({ state: "idle" });
  const [confirmDel, setConfirmDel] = useState(false);
  const [help, setHelp] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const flash = useCallback((text: string, warn = false) => {
    setMsg({ text, warn });
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 7000);
  }, []);

  // Ét kald, når siden åbnes; derefter kun efter import, kontoændring eller sletning (ingen polling)
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    api.get().then(
      (data) => live && setLoad({ state: "ok", data }),
      (e: Error) =>
        live && !isAbort(e) && setLoad({ state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [api, tries]);

  const data = load.state === "ok" ? load.data : null;
  const pair = useMemory().pair;
  // Backend sender en midlertidig stub, indtil Quants rapport er koblet på; den vises ikke som rapport
  const report: PersonalReport | null =
    data && isFullReport(data.report) ? data.report : null;
  const goto = (id: string) =>
    window.setTimeout(
      () =>
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: glide(), block: "start" }),
      60,
    );

  const doImport = async (file: File) => {
    if (file.size > MAX_BYTES)
      return flash(
        `${file.name} is ${f(file.size / 1024 / 1024, 1)} MB. At most 1 MB per file.`,
        true,
      );
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv")
      return flash("Choose FTMO's trading-journal.csv (a CSV file).", true);
    setImp({ state: "busy", name: file.name });
    try {
      const res = await api.import(file);
      setImp({ state: "done", name: file.name, res });
      flash(
        `${res.added} new trades imported · ${res.duplicates} duplicates · ${res.rejectedCount} rejected.`,
      );
      setLoad({ state: "ok", data: await api.get() });
    } catch (e) {
      setImp({ state: "idle" });
      flash((e as Error).message, !(e instanceof BusyError));
    }
  };

  // Siden er allerede hentet, så en fejl her må ikke fjerne den
  const [retrying, setRetrying] = useState(false);
  const reload = async () => {
    setRetrying(true);
    try {
      const d = await api.get();
      setLoad({ state: "ok", data: d });
      if (!d.current)
        flash("Your current accounts still could not be read.", true);
      else if (!d.model)
        flash("The model's trades still could not be read.", true);
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    } finally {
      setRetrying(false);
    }
  };

  const saveAccount = async (a: PersonalAccount | null) => {
    try {
      setLoad({ state: "ok", data: await api.put(a) });
      flash(
        a
          ? `Account saved: ${usd(a.size)} · ${phaseText(a.phase)}.`
          : "Account reset.",
      );
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    }
  };

  const doDelete = async () => {
    try {
      const r = await api.delete();
      setConfirmDel(false);
      setImp({ state: "idle" });
      flash(`${r.deleted} trades deleted. Your data has been removed.`);
      setLoad({ state: "ok", data: await api.get() });
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    }
  };

  const runCode = (code: KantCmdId) => {
    switch (code) {
      case "IMPORT":
        goto("pk-import");
        return fileRef.current?.click();
      case "ACCOUNT":
        return goto("pk-konto");
      case "OVERVIEW":
        return goto("pk-overblik");
      case "COMPARE":
        return goto("pk-sammenlign");
      case "MODEL":
        return goto("pk-model");
      case "WARNINGS":
        return goto("pk-adv");
      case "PASS":
        return goto("pk-pass");
      case "TRADES":
        return goto("pk-handler");
      case "DELETE":
        return setConfirmDel(true);
      case "TERMINAL":
        return router.push("/");
      case "STOCKS":
        return router.push("/aktier");
      case "LAB":
        return router.push("/lab");
      case "HELP":
        return setHelp(true);
    }
  };
  const runCmd = (raw: string) => {
    const c = parseKantCmd(raw);
    if (!c) return;
    if ("unknown" in c)
      return flash(
        `Unknown command: ${c.unknown}. Type HELP for all codes.`,
        true,
      );
    runCode(c.code);
  };
  const accepts = (raw: string) => {
    const c = parseKantCmd(raw);
    return !!c && !("unknown" in c);
  };

  // Kilderne: hver konto, der handles nu, og den indlæste journal. De blandes aldrig.
  const accounts = data?.current?.accounts ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const pick = (id: string) => {
    setHot(null);
    setPicked(id);
  };
  const first = defaultAccount(accounts);
  const acc = picked === JOURNAL ? null : (accounts.find((a) => a.id === picked) ?? (first?.summary.n || !data?.count ? first : null));
  const isJournal = !!data && !acc;
  const source = acc?.id ?? JOURNAL;
  const summary = acc ? acc.summary : (report?.summary ?? null);
  const shown = useMemo(() => inOrder(acc ? acc.trades : (report?.trades ?? [])), [acc, report]);
  const one = (acc ? data?.model?.accounts[acc.id] : data?.model?.journal)?.one ?? null;
  const from = acc
    ? `${accPhase(acc.phase)}, ${usd(acc.acctSize)}`
    : data?.count
      ? `FTMO journal, imported ${dkDay(data.importedAt)}`
      : "Your own trading. Nothing here affects the model's signals or your risk";
  const warnings = report ? report.warnings.highRisk.length + report.warnings.dailyLoss.length + report.warnings.noSl.length : 0;
  const drawn = !!summary && shown.length > 0;

  return (
    <>
      <Sheet
        page="kant"
        kind="tegning"
        className="kant"
        title="My Edge"
        commands={{ run: runCmd, accepts, suggest: (r) => suggestKant(r) }}
        msg={msg}
        onHelp={() => setHelp(true)}
        right={<TradeColumn trades={shown} pair={pair} hot={hot} onHot={setHot} name={acc?.name ?? "the journal"} missing={load.state === "loading" ? "Loading…" : load.state === "error" ? "The trades could not be loaded." : undefined} />}
      >
        <div className={cls("kx", drawn && "is-full")}>
          <HeadRow
            title="My Edge"
            sub={from}
            tag={mock ? "Test data" : undefined}
            tabs={
              data && (accounts.length > 0 || data.count > 0) ? (
                <Tabs<string>
                  label="Trades from"
                  value={source}
                  onPick={pick}
                  items={[...accounts.map((a) => ({ id: a.id, name: a.name })), { id: JOURNAL, name: "Journal" }]}
                />
              ) : undefined
            }
            controls={drawn && summary.fewTrades ? <p className="kx-few">{fewText(summary)}</p> : drawn ? <p className="kx-few is-calm">{`${summary.n} trades from ${dkDay(summary.from)} to ${dkDay(summary.to)}`}</p> : undefined}
          />
          {drawn ? (
            <>
              <EdgeDrawing
                trades={shown}
                summary={summary}
                pair={pair}
                hot={hot}
                onHot={setHot}
                onPick={(i) => document.getElementById(`kx-${i}`)?.scrollIntoView({ block: "nearest" })}
              />
              <EdgeMeasures summary={summary} trades={shown} one={one} />
            </>
          ) : load.state === "loading" ? (
            <Idle role="status" title="Loading your trades" />
          ) : load.state === "error" ? (
            <Idle role={load.error === BUSY_TEXT ? "status" : "alert"} title="Your trades could not be loaded" text={load.error}>
              <button className="btn pri" onClick={() => setTries((n) => n + 1)}>
                Try again</button>
            </Idle>
          ) : acc ? (
            <Idle title={`No closed trades on ${acc.name} yet`} text="Trades are added when they are closed. You then see your total result in R here, and how certain it is." />
          ) : data && data.count > 0 && !report ? (
            <Idle title={`${data.count} trades imported`} text="The report is not ready on the server yet. Try again shortly.">
              <button className="btn pri" disabled={retrying} onClick={reload}>
                {retrying ? "Loading…" : "Load again"}
              </button>
            </Idle>
          ) : (
            <Idle title="No trades yet" text="Get your journal in FTMO's Client Area under Trading Journal, Export, CSV. Then import the file here.">
              <button className="btn pri" onClick={() => fileRef.current?.click()}>
                Choose trading-journal.csv</button>
            </Idle>
          )}
        </div>

        <nav className="kx-nav" aria-label="Sections">
          {NAV.map((t) => (
            <button key={t.id} type="button" className="part" disabled={t.id === "DELETE" && !data?.count} title={`Type ${t.id}`} onClick={() => runCode(t.id)}>
              {t.name}
              {t.id === "WARNINGS" && warnings > 0 && <b className="kx-n">{warnings}</b>}
            </button>
          ))}
        </nav>

        {summary && summary.n > 0 && (
          <Panel id="pk-overblik" title="Overview" meta={isJournal ? "the journal" : acc?.name}>
            <EdgeFacts s={summary} />
            <p className="note">{isJournal ? "Trades from your imported FTMO journal." : "Trades registered here or fetched from MT5."} My Edge is kept apart from the model. Nothing here affects the model&apos;s signals or your risk.</p>
            {summary.notes
              .filter((n) => !summary.fewTrades || !/få handler|few trades/i.test(n))
              .map((n) => (
                <p key={n} className="note">
                  {n}
                </p>
              ))}
          </Panel>
        )}
        {data && (
          <>
            <Compare
              report={report}
              journal={report ? "ok" : data.count > 0 ? "pending" : "none"}
              current={data.current}
              onRetry={reload}
              retrying={retrying}
              onImport={() => fileRef.current?.click()}
              picked={source}
              onPick={pick}
            />
            <ModelPanel report={report} current={data.current} model={data.model} onRetry={reload} retrying={retrying} picked={source} onPick={pick} />
          </>
        )}
        {report && (
          <>
            <Warnings w={report.warnings} trades={report.trades} />
            <PassTable p={report.pass} account={report.account} />
          </>
        )}
        {shown.length > 0 && <TradeList key={source} trades={shown} name={isJournal ? "the journal" : (acc?.name ?? "")} />}
        <div className="grid">
          <div className="col-6">
            <ImportPanel imp={imp} fileRef={fileRef} onFile={doImport} hasData={!!data?.count} first={!!data && !data.count} />
          </div>
          <div className="col-6">
            <AccountPanel
              key={`${load.state}${JSON.stringify(data?.account ?? null)}`}
              account={data?.account ?? null}
              assumed={report?.account.assumed ?? !data?.account}
              missing={load.state === "loading" ? "loading…" : load.state === "error" ? "could not be loaded" : undefined}
              onSave={saveAccount}
            />
          </div>
        </div>
      </Sheet>

      {confirmDel && (
        <DeleteModal
          count={data?.count ?? 0}
          onCancel={() => setConfirmDel(false)}
          onConfirm={doDelete}
        />
      )}
      {help && <HelpModal onClose={() => setHelp(false)} />}
    </>
  );
}

/** Rækkefølgen er den samme som på siden */
const NAV: { id: KantCmdId; name: string }[] = [
  { id: "OVERVIEW", name: "Overview" },
  { id: "COMPARE", name: "Compare" },
  { id: "MODEL", name: "Model" },
  { id: "WARNINGS", name: "Warnings" },
  { id: "PASS", name: "Pass" },
  { id: "TRADES", name: "Trades" },
  { id: "IMPORT", name: "Import" },
  { id: "ACCOUNT", name: "Account" },
  { id: "DELETE", name: "Delete" },
];

const fewText = (s: PersonalSummary) =>
  s.nWithR < s.n
    ? `Only ${s.nWithR} of ${s.n} trades can be measured in R. That is too few to know your edge. At least ${FEW} are needed.`
    : `${s.n} ${s.n === 1 ? "trade is" : "trades are"} too few to know your edge. At least ${FEW} are needed.`;

/** Intet at tegne: sig hvorfor, og giv den knap, der hjælper */
function Idle({ title, text, role, children }: { title: string; text?: string; role?: "status" | "alert"; children?: ReactNode }) {
  return (
    <div className="kx-idle" role={role}>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

// ── Handlerne til højre: samme numre som søjlerne ──────────────────────────
const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Copenhagen", day: "numeric", month: "short" });
const shortDay = (iso: string) => (Number.isFinite(Date.parse(iso)) ? dateFmt.format(Date.parse(iso)).replace("Sept", "Sep") : "–");
/** Hele dage fra åbning til lukning */
const held = (t: AnalyzedTrade) => {
  const d = (Date.parse(t.closeTime) - Date.parse(t.openTime)) / 864e5;
  return !Number.isFinite(d) ? "–" : d < 1 ? "<1" : f(d, 0);
};

function TradeColumn(p: { trades: AnalyzedTrade[]; pair?: string; hot: number | null; onHot: (i: number | null) => void; name: string; /** Handlerne er ikke hentet: hvorfor */ missing?: string }) {
  if (!p.trades.length) return <p className="empty">{p.missing ?? `Trades from ${p.name} appear here when there are any.`}</p>;
  return (
    <table className="tbl static kx-list" aria-label={`Closed trades from ${p.name}, oldest first`} onPointerLeave={() => p.onHot(null)}>
      <thead>
        <tr>
          <th scope="col">No.</th>
          <th scope="col" className="l">
            Pair
          </th>
          <th scope="col" className="l">
            Side
          </th>
          <th scope="col">Closed</th>
          <th scope="col">Days</th>
          <th scope="col">USD</th>
          <th scope="col">R</th>
        </tr>
      </thead>
      <tbody>
        {p.trades.map((t, i) => (
          <tr key={t.id} id={`kx-${i}`} className={cls(i === p.hot && "on", t.symbol.toUpperCase() === p.pair && "is-pair")} onPointerEnter={() => p.onHot(i)}>
            <td>{i + 1}</td>
            <td className="l">{t.symbol}</td>
            <td className="l">
              <Side side={t.side === "buy" ? 1 : -1} label={false} /> {sideWord(t)}
            </td>
            <td>{shortDay(t.closeTime)}</td>
            <td>{held(t)}</td>
            <td>{money(Math.round(t.profitUsd), true)}</td>
            <td>{t.inR && t.r !== null ? sgnR(t.r).replace(" R", "") : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Import ─────────────────────────────────────────────────────────────────
function ImportPanel(props: {
  imp:
    | { state: "idle" }
    | { state: "busy"; name: string }
    | { state: "done"; name: string; res: ImportResp };
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFile: (f: File) => void;
  hasData: boolean;
  /** Der er ingen journal endnu, så importen er det næste at gøre */
  first: boolean;
}) {
  const [over, setOver] = useState(false);
  const { imp, fileRef, onFile, hasData, first } = props;
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };
  return (
    <Panel
      id="pk-import"
      title="Import"
      meta="FTMO trading-journal.csv, at most 1 MB"
    >
      <div
        className={cls("pk-drop", over && "over")}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            pick(e.target.files);
            e.target.value = "";
          }}
        />
        {imp.state === "busy" ? (
          <div role="status">
            Importing {imp.name}…
          </div>
        ) : (
          <>
            <button
              className={cls("btn", first && "pri")}
              onClick={() => fileRef.current?.click()}
            >
              {hasData ? "Import new journal" : "Choose file"}
            </button>
            <div className="dim">
              or drag the file here. Trades you have already imported are skipped.
            </div>
          </>
        )}
      </div>
      {imp.state === "done" && (
        <div className="pk-imp-res" role="status">
          <div className="stat-row">
            <div className="stat">
              <div className="l">New</div>
              <div className="v">{imp.res.added}</div>
            </div>
            <div className="stat">
              <div className="l">Duplicates</div>
              <div className="v">{imp.res.duplicates}</div>
            </div>
            <div className="stat">
              <div className="l">Rejected</div>
              <div className={cls("v", imp.res.rejectedCount > 0 && "amber")}>
                {imp.res.rejectedCount}
              </div>
            </div>
            <div className="stat">
              <div className="l">In total</div>
              <div className="v">{imp.res.total}</div>
            </div>
          </div>
          {imp.res.rejected.length > 0 && (
            <details className="pk-rej">
              <summary>Rejected lines</summary>
              <ul>
                {imp.res.rejected.map((r) => (
                  <li key={r.line}>
                    <b>line {r.line}</b>{" "}
                    <span className="dim">{r.reason}</span>
                  </li>
                ))}
                {imp.res.rejectedCount > imp.res.rejected.length && (
                  <li className="dim">
                    … and {imp.res.rejectedCount - imp.res.rejected.length} more
                  </li>
                )}
              </ul>
            </details>
          )}
        </div>
      )}
    </Panel>
  );
}

// ── Konto ──────────────────────────────────────────────────────────────────
const DEFAULT_ACC: PersonalAccount = {
  size: 10000,
  phase: 1,
  dailyLossPct: 5,
  maxLossPct: 10,
};

function AccountPanel(props: {
  account: PersonalAccount | null;
  assumed: boolean;
  /** Kontoen er ikke hentet: hvorfor. Så er felterne tomme, for de kendes ikke. */
  missing?: string;
  onSave: (a: PersonalAccount | null) => Promise<void>;
}) {
  const init = props.account ?? DEFAULT_ACC;
  const known = !props.missing;
  const field = (v: string) => ({ value: known ? v : "", disabled: !known });
  const [size, setSize] = useState(String(init.size));
  const [phase, setPhase] = useState<Phase>(init.phase);
  const [daily, setDaily] = useState(String(init.dailyLossPct));
  const [max, setMax] = useState(String(init.maxLossPct));
  const [busy, setBusy] = useState(false);
  const err = !(parseMoney(size) >= 1000 && parseMoney(size) <= 2_000_000)
    ? "Account size: 1,000 to 2,000,000"
    : !(parseNumber(daily) > 0 && parseNumber(daily) <= 50) || !(parseNumber(max) > 0 && parseNumber(max) <= 50)
      ? "Loss limits: above 0 and at most 50%"
      : null;
  const changed = parseMoney(size) !== init.size || phase !== init.phase || parseNumber(daily) !== init.dailyLossPct || parseNumber(max) !== init.maxLossPct;
  const save = async () => {
    if (err) return;
    setBusy(true);
    // Øvrige felter (fx csvTimeZone/dailyResetZone) bevares uændret
    await props.onSave({
      ...props.account,
      size: parseMoney(size),
      phase,
      dailyLossPct: parseNumber(daily),
      maxLossPct: parseNumber(max),
    });
    setBusy(false);
  };
  return (
    <Panel
      id="pk-konto"
      title="Account" meta={props.missing ? props.missing : props.assumed ? "not set, calculated with 10k in Challenge" : "saved"}
    >
      <div className="form pk-form">
        <label className="full">
          Account size in $
          <input
            className="inp"
            inputMode="numeric"
            {...field(size)}
            onChange={(e) => setSize(e.target.value)}
          />
        </label>
        <label className="full">
          Phase
          <select
            className="inp"
            {...field(String(phase))}
            onChange={(e) =>
              setPhase(
                e.target.value === "funded"
                  ? "funded"
                  : (Number(e.target.value) as 1 | 2),
              )
            }
          >
            {!known && <option value="">Not loaded</option>}
            <option value="1">Challenge (phase 1)</option>
            <option value="2">Verification (phase 2)</option>
            <option value="funded">Funded</option>
          </select>
        </label>
        <label>
          Daily loss %
          <input
            className="inp"
            inputMode="decimal"
            {...field(daily)}
            onChange={(e) => setDaily(e.target.value)}
          />
        </label>
        <label>
          Max loss %
          <input
            className="inp"
            inputMode="decimal"
            {...field(max)}
            onChange={(e) => setMax(e.target.value)}
          />
        </label>
      </div>
      {err && <div className="err">{err}</div>}
      <div className="pk-actions">
        <span className="dim">Used for the warnings and the pass table.</span>
        <button
          className={cls("btn sm", changed && "pri")}
          disabled={!known || busy || !!err}
          onClick={save}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Panel>
  );
}

// ── Advarsler ──────────────────────────────────────────────────────────────
function Warnings({
  w,
  trades,
}: {
  w: PersonalWarnings;
  trades: AnalyzedTrade[];
}) {
  const byId = useMemo(() => new Map(trades.map((t) => [t.id, t])), [trades]);
  const label = (id: string) => {
    const t = byId.get(id);
    return t ? `${t.symbol} ${dkDay(t.openTime)}` : id;
  };
  const total = w.highRisk.length + w.dailyLoss.length + w.noSl.length;
  return (
    <Panel
      id="pk-adv"
      title="Warnings" meta={total ? `${total} in the journal` : "none in the journal"}
    >
      {total === 0 ? (
        <div className="empty">
          <div className="dim">
            No trades above 2% risk, no days above the daily loss limit and no trades without a stop.
          </div>
        </div>
      ) : (
        <div className="pk-warn">
          <WarnRow
            n={w.highRisk.length}
            title={w.highRisk.length === 1 ? "trade with risk above 2%" : "trades with risk above 2%"} hint="FTMO allows it, but then a few losses in a row can cost a large part of the buffer."
          >
            {w.highRisk.map((x) => (
              <span key={x.id} className="chip">
                {label(x.id)} · {f(x.riskPct, 2)}%
              </span>
            ))}
          </WarnRow>
          <WarnRow
            n={w.dailyLoss.length}
            title={w.dailyLoss.length === 1 ? "day when the daily loss limit could have been exceeded" : "days when the daily loss limit could have been exceeded"} hint="Realised loss plus the risk on all open stops the same day, if every stop had been hit."
          >
            {w.dailyLoss.map((x) => (
              <span key={x.date} className="chip">
                {day(x.date)} · loss {usd(x.lossUsd)} / limit {usd(x.limitUsd)}
              </span>
            ))}
          </WarnRow>
          <WarnRow
            n={w.noSl.length}
            title={w.noSl.length === 1 ? "trade without a stop" : "trades without a stop"} hint="Without a stop, risk and R cannot be calculated. The trades count in the result in dollars, but not in average R, E[R]."
          >
            {w.noSl.map((id) => (
              <span key={id} className="chip">
                {label(id)}
              </span>
            ))}
          </WarnRow>
        </div>
      )}
    </Panel>
  );
}

function WarnRow(props: {
  n: number;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  if (!props.n) return null;
  return (
    <div className="pk-warn-row">
      <div>
        <b className="white">{props.n}</b> {props.title}
        <div className="dim">{props.hint}</div>
      </div>
      <div className="pk-chips">{props.children}</div>
    </div>
  );
}

// ── Pass-tabel ─────────────────────────────────────────────────────────────
function PassTable({
  p,
  account,
}: {
  p: PassGrid | null;
  account: PersonalAccount & { assumed: boolean };
}) {
  if (!p) {
    return (
      <Panel id="pk-pass" title="Chance to pass">
        <div className="empty">
          <div className="dim">
            Needs more trades with a usable R (with a stop). The chance to pass is calculated when there are enough.
          </div>
        </div>
      </Panel>
    );
  }
  const cell = (e: number, r: number) =>
    p.cells.find((c) => c.edgeFrac === e && c.riskPct === r);
  const edgeText = (e: number) =>
    e === 1
      ? "Your E[R] (100%)"
      : e === 0
        ? "No edge (0%)"
        : `${e === 0.5 ? "Half" : "Part of your"} E[R] (${f(e * 100, 0)}%)`;
  return (
    <Panel
      id="pk-pass"
      title="Chance to pass"
      meta={`Challenge within ${p.horizonMonths} months, from the journal, ${usd(account.size)}${account.assumed ? " (assumed)" : ""}, ${f(p.paths, 0)} simulated runs`}
    >
      <p className="note">
        Simulated from your own trades (E[R] {sgnR(p.meanR, 3)},{" "}
        {f(p.tradesPerDay, 2)} trades per trading day). The rows show what happens if your real edge is only half as good or does not exist, which is realistic with few trades. Each cell: the chance to pass / the chance to lose the account. The marked cell is your current risk with half E[R] as a cautious estimate.
      </p>
      <div className="pk-scroll">
        <table className="tbl static pk-pass">
          <thead>
            <tr>
              <th className="l">Your edge at a risk of</th>
              {p.riskPcts.map((r) => (
                <th
                  key={r}
                  className={cls(p.chosen.riskPct === r && "pk-col-on")}
                >
                  {f(r, 1)}%
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.edgeFracs.map((e) => (
              <tr key={e}>
                <td className="l">{edgeText(e)}</td>
                {p.riskPcts.map((r) => {
                  const c = cell(e, r);
                  const on = p.chosen.riskPct === r && p.chosen.edgeFrac === e;
                  return (
                    <td
                      key={r}
                      className={cls("pk-cell", on && "on")}
                      aria-current={on ? "true" : undefined}
                      title={
                        c
                          ? `Passes ${pct(c.pPass, 1)} · daily loss ${pct(c.pDaily, 1)} · max loss ${pct(c.pMax, 1)} · undecided ${pct(c.pOpen, 1)}${Number.isFinite(c.medDaysToPass) ? ` · median ${Math.round(c.medDaysToPass)} trading days` : ""}`
                          : undefined
                      }
                    >
                      {c ? (
                        <>
                          <b>{pct(c.pPass)}</b>
                          <span className="dim"> / loses {pct(c.pLose)}</span>
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.note && <p className="note">{p.note}</p>}
    </Panel>
  );
}

// ── Handler ────────────────────────────────────────────────────────────────
const FLAG_TEXT: Record<string, [string, string]> = {
  "no-sl": ["No stop", "No stop loss: risk and R cannot be calculated"],
  scratch: [
    "Scratch",
    "Very small lot or under 60 seconds: does not count in R",
  ],
  "sl-moved": [
    "Stop moved",
    "The stop is at or past the entry: the initial risk is not known",
  ],
  "no-value": [
    "No value",
    "The value per price unit cannot be derived (closed at the entry or profit 0)",
  ],
  "risk-high": ["> 2%", "Risk above 2% of the balance"],
};

function TradeList({ trades, name }: { trades: AnalyzedTrade[]; name: string }) {
  const [shown, setShown] = useState(LIST_STEP);
  // Nyeste først, men med samme numre som i tegningen
  const rows = trades.map((t, i) => ({ t, nr: i + 1 })).reverse().slice(0, shown);
  return (
    <Panel id="pk-handler" title="Trades" meta={`${trades.length} from ${name}, newest first`} bodyClass="flush pk-scroll">
      <table className="tbl static">
        <thead>
          <tr>
            <th>No.</th>
            <th className="l">Pair</th>
            <th className="l">Side</th>
            <th>USD</th>
            <th>R</th>
            <th className="l">Closed</th>
            <th>Lots</th>
            <th>Risk</th>
            <th className="l">Flags</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ t, nr }) => (
            <tr key={t.id}>
              <td>{nr}</td>
              <td className="l">{t.symbol}</td>
              <td className="l">
                <Side side={t.side === "buy" ? 1 : -1} label={false} /> {sideWord(t)}
              </td>
              <td>{money(t.profitUsd, true)}</td>
              <td className={cls(!t.inR && "dim")}>{t.r !== null ? sgnR(t.r) : "–"}</td>
              <td className="l">{dt(t.closeTime)}</td>
              <td>{f(t.volume, 2)}</td>
              <td className={cls(t.riskPct !== null && t.riskPct > 2 && "white")}>{t.riskPct === null ? "–" : `${f(t.riskPct, 2)}%`}</td>
              <td className="l">
                {t.flags.map((fl) => (
                  <span key={fl} className="chip pk-flag" title={FLAG_TEXT[fl]?.[1]}>
                    {FLAG_TEXT[fl]?.[0] ?? fl}
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {trades.length > shown && (
        <button className="btn sm pk-more" onClick={() => setShown((n) => n + LIST_STEP)}>
          Show {Math.min(LIST_STEP, trades.length - shown)} more
        </button>
      )}
    </Panel>
  );
}

// ── Slet ───────────────────────────────────────────────────────────────────
function DeleteModal(props: {
  count: number;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // Serveren får altid sin egen bekræftelse (SLET); her godtages ordet på begge sprog
  const ok = ["DELETE", "SLET"].includes(text.trim().toUpperCase());
  return (
    <Modal title="Delete my data" onClose={props.onCancel}>
      <p>
        Deletes all your {props.count} imported trades from My Edge. This cannot be undone, but you can always import the journal again. The C1 model, your FX journal and the Stocks page are not affected.
      </p>
      <label className="pk-del">
        <span>
          Type <b>Delete</b> to confirm
        </span>
        <input
          className="inp"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Type Delete to confirm"
        />
      </label>
      <div className="modal-f">
        <button className="btn" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          className="btn danger"
          disabled={!ok || busy}
          onClick={async () => {
            setBusy(true);
            await props.onConfirm();
            setBusy(false);
          }}
        >
          {busy ? "Deleting…" : "Delete all"}
        </button>
      </div>
    </Modal>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Help · My Edge" onClose={onClose}>
      <div className="help">
        <p>
          My Edge shows statistics for your own manual trading, from FTMO&apos;s trading journal. It is completely separate from the C1 model: no numbers are mixed, and nothing here changes signals or sizing. Type anywhere to use the command line.
        </p>
        <table className="tbl static help-codes">
          <tbody>
            {KANT_CMDS.map((c) => (
              <tr key={c.code}>
                <td className="l">
                  <b>{c.code}</b>{" "}
                  <span className="dim">
                    {c.alias.filter((x) => x.length > 1).join(" · ")}
                  </span>
                </td>
                <td className="l">{c.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h4>How to read the numbers</h4>
        <p>
          R = the result relative to the risk you took (distance to the stop). Numbers in brackets are 95% intervals, ± is the standard error. t above about 2 means that E[R] is clearly different from 0. Below {FEW} trades all numbers are very uncertain.
        </p>
      </div>
    </Modal>
  );
}

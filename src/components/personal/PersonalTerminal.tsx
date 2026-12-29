"use client";

// MIN KANT: brugerens egen manuelle handel (FTMO's trading-journal.csv). Helt adskilt fra C1-modellen
// og aktiesiden: ingen tal herfra blandes med modellens, og intet her påvirker signaler eller sizing.
// Rapporten regnes på serveren (Quants funktioner); siden viser kun resultatet.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clock, cls, day } from "@/lib/format";
import { BUSY_TEXT, BusyError, isAbort, politeFetch } from "@/lib/politeFetch";
import { CommandLine } from "../CommandLine";
import { Modal } from "../modals";
import { Panel } from "../panels";
import { Mt5Live } from "../labui/Mt5Live";
import { ScreenTabs } from "../stocks/ScreenTabs";
import { useTypeToCommand } from "../useTypeToCommand";
import {
  KANT_CMDS,
  parseKantCmd,
  suggestKant,
  type KantCmdId,
} from "./commands";
import { Compare } from "./Compare";
import { ModelPanel } from "./ModelPanel";
import { f, pct, sgnR, usd } from "./format";
import {
  isFullReport,
  type AnalyzedTrade,
  type Est,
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
    throw new Error("Ingen forbindelse til serveren.");
  }
  if (res.status === 429) throw new BusyError();
  const body = (await res.json().catch(() => null)) as
    (T & { ok?: boolean; error?: string }) | null;
  if (res.status === 401)
    throw new Error("Sessionen er udløbet. Log ind igen.");
  if (res.status === 413)
    throw new Error(body?.error ?? "Filen er for stor (højst 1 MB).");
  if (res.status === 415)
    throw new Error(body?.error ?? "Filen skal være en CSV-fil.");
  if (res.status === 404 && !body)
    throw new Error("MIN KANT er ikke sat op på serveren endnu.");
  if (!body || body.ok !== true)
    throw new Error(body?.error || `Serverfejl (${res.status}).`);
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
const phaseText = (p: Phase) => (p === "funded" ? "FUNDED" : `FASE ${p}`);
// Tidspunkter kommer som ISO UTC ("…Z"); de vises i dansk tid
const dkDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** "2026-11-17T09:12:00Z" → "TIR 17 NOV" (dansk dato) */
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
  const [now, setNow] = useState<number | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useTypeToCommand(cmdRef, isSlash);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
  }, []);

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
  // Backend sender en midlertidig stub, indtil Quants rapport er koblet på; den vises ikke som rapport
  const report: PersonalReport | null =
    data && isFullReport(data.report) ? data.report : null;
  const trades = useMemo(
    () =>
      [...(report?.trades ?? [])].sort((a, b) =>
        b.closeTime.localeCompare(a.closeTime),
      ),
    [report],
  );

  const goto = (id: string) =>
    window.setTimeout(
      () =>
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      60,
    );

  const doImport = async (file: File) => {
    if (file.size > MAX_BYTES)
      return flash(
        `${file.name} er ${f(file.size / 1024 / 1024, 1)} MB. Højst 1 MB pr. fil.`,
        true,
      );
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv")
      return flash("Vælg FTMO's trading-journal.csv (en CSV-fil).", true);
    setImp({ state: "busy", name: file.name });
    try {
      const res = await api.import(file);
      setImp({ state: "done", name: file.name, res });
      flash(
        `${res.added} nye handler indlæst · ${res.duplicates} dubletter · ${res.rejectedCount} afvist.`,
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
        flash("Dine nuværende konti kunne stadig ikke læses.", true);
      else if (!d.model)
        flash("Modellens handler kunne stadig ikke læses.", true);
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
          ? `Konto gemt: ${usd(a.size)} · ${phaseText(a.phase)}.`
          : "Konto nulstillet.",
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
      flash(`${r.deleted} handler slettet. Dine data er fjernet.`);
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
      case "KONTO":
        return goto("pk-konto");
      case "OVERBLIK":
        return goto("pk-overblik");
      case "SAMMENLIGN":
        return goto("pk-sammenlign");
      case "MODEL":
        return goto("pk-model");
      case "ADVARSLER":
        return goto("pk-adv");
      case "PASS":
        return goto("pk-pass");
      case "HANDLER":
        return goto("pk-handler");
      case "SLET":
        return setConfirmDel(true);
      case "FX":
        return router.push("/");
      case "AKT":
        return router.push("/aktier");
      case "LAB":
        return router.push("/lab");
      case "HJÆLP":
        return setHelp(true);
    }
  };
  const runCmd = (raw: string) => {
    const c = parseKantCmd(raw);
    if (!c) return;
    if ("unknown" in c)
      return flash(
        `Ukendt kommando: ${c.unknown}. Skriv HJÆLP for alle koder.`,
        true,
      );
    runCode(c.code);
  };
  const accepts = (raw: string) => {
    const c = parseKantCmd(raw);
    return !!c && !("unknown" in c);
  };

  const s = report?.summary ?? null;
  const compare = data && (
    <>
    <Compare
      report={report}
      journal={report ? "ok" : data.count > 0 ? "pending" : "none"}
      current={data.current}
      onRetry={reload}
      retrying={retrying}
      onImport={() => fileRef.current?.click()}
    />
    <ModelPanel
      report={report}
      current={data.current}
      model={data.model}
      onRetry={reload}
      retrying={retrying}
    />
    </>
  );

  return (
    <div className="term kant fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · MIN KANT</div>
            <div className="brand-sub">DIN EGEN HANDEL</div>
          </div>
        </div>
        <ScreenTabs active="kant" />
        <div className="kpis">
          <div className="kpi">
            <span className="kpi-l">HANDLER</span>
            <span className="kpi-v">{data ? data.count : "–"}</span>
          </div>
          <div className="kpi">
            <span className="kpi-l">E[R]</span>
            <span className="kpi-v">
              {s?.expR ? sgnR(s.expR.value, 3) : "–"}
            </span>
          </div>
          <div className="kpi">
            <span className="kpi-l">KONTO</span>
            <span className="kpi-v">
              {data?.account
                ? `${usd(data.account.size)} · ${phaseText(data.account.phase)}`
                : "–"}
            </span>
          </div>
          <div className="kpi opt">
            <span className="kpi-l">IMPORTERET</span>
            <span className="kpi-v">{dkDay(data?.importedAt)}</span>
          </div>
        </div>
        <div className="clocks">
          <div className="clock clock-main">
            <span className="kpi-l">KBH</span>
            <span className="kpi-v">
              {now ? clock(now, "Europe/Copenhagen") : "--:--:--"}
            </span>
          </div>
        </div>
      </header>

      <Mt5Live />

      <nav className="fnbar" aria-label="Sektioner">
        {(
          [
            "IMPORT",
            "KONTO",
            "OVERBLIK",
            "SAMMENLIGN",
            "MODEL",
            "ADVARSLER",
            "PASS",
            "HANDLER",
          ] as const
        ).map((c) => (
          <button
            key={c}
            className="fn"
            onClick={() => runCode(c)}
            title={`${c} <GO>`}
          >
            {c}
          </button>
        ))}
        <button
          className="fn"
          onClick={() => setConfirmDel(true)}
          disabled={!data?.count}
        >
          SLET
        </button>
        <button className="fn" onClick={() => setHelp(true)}>
          <b>?)</b>HJÆLP
        </button>
        <CommandLine
          syms={[]}
          onRun={runCmd}
          inputRef={cmdRef}
          suggestFn={(r) => suggestKant(r)}
          accepts={accepts}
          placeholder="IMPORT · KONTO · SAMMENLIGN · MODEL · PASS · HANDLER · SLET · FX · HJÆLP"
        />
      </nav>

      <div
        className={cls("banner", msg?.warn ? "warn" : mock ? "warn" : "idle")}
        role="status"
      >
        <span className="tag">{mock ? "TESTDATA" : "MIN KANT"}</span>
        <span className="grow">
          {msg?.text ??
            (mock
              ? "Lokale testdata (kun udvikling). Intet her er dine rigtige handler."
              : "Din egen manuelle handel fra FTMO's journal. Holdes helt adskilt fra C1-modellen: intet her påvirker signaler eller sizing.")}
        </span>
        {s?.from && s.to && (
          <span className="dim">
            {dkDay(s.from)} → {dkDay(s.to)}
          </span>
        )}
      </div>

      <main className="grid">
        <div className="stack col-3 pk-side">
          <ImportPanel
            imp={imp}
            fileRef={fileRef}
            onFile={doImport}
            hasData={!!data?.count}
          />
          <AccountPanel
            key={JSON.stringify(data?.account ?? null)}
            account={data?.account ?? null}
            assumed={report?.account.assumed ?? !data?.account}
            disabled={load.state !== "ok"}
            onSave={saveAccount}
          />
        </div>
        <div className="stack col-9">
          {load.state === "loading" ? (
            <Panel title="MIN KANT">
              <div className="empty st-fill" role="status">
                <span className="st-spin" aria-hidden />
                Henter dine handler…
              </div>
            </Panel>
          ) : load.state === "error" ? (
            <Panel title="MIN KANT">
              <div
                className="empty st-fill"
                role={load.error === BUSY_TEXT ? "status" : "alert"}
              >
                <div className={load.error === BUSY_TEXT ? "dim" : "dn"}>
                  {load.error}
                </div>
                <button
                  className="btn sm"
                  onClick={() => setTries((n) => n + 1)}
                >
                  PRØV IGEN
                </button>
              </div>
            </Panel>
          ) : data && data.count > 0 && !report ? (
            <Panel title="MIN KANT" id="pk-overblik">
              <div className="empty st-fill">
                <div className="big-idle">{data.count} HANDLER INDLÆST</div>
                <div className="dim">
                  Rapporten er ikke klar på serveren endnu. Prøv igen om lidt.
                </div>
                <button
                  className="btn sm"
                  disabled={retrying}
                  onClick={reload}
                >
                  {retrying ? "HENTER…" : "HENT IGEN"}
                </button>
              </div>
            </Panel>
          ) : !report || !s ? (
            <Panel title="MIN KANT" id="pk-overblik">
              <div className="empty st-fill">
                <div className="big-idle">INGEN HANDLER ENDNU</div>
                <div className="dim">
                  Hent din journal i FTMO&apos;s Client Area (Trading Journal →
                  Export → CSV), og indlæs filen under IMPORT til venstre.
                </div>
                <button
                  className="btn pri"
                  onClick={() => fileRef.current?.click()}
                >
                  VÆLG TRADING-JOURNAL.CSV
                </button>
              </div>
            </Panel>
          ) : (
            <Overview s={s} />
          )}
          {/* Fast plads, så valgt konto og enhed bliver husket. Uden journal vises kontoens egne tal stadig */}
          {compare}
          {report && s && (
            <>
              <Warnings w={report.warnings} trades={trades} />
              <PassTable p={report.pass} account={report.account} />
              <TradeList trades={trades} />
            </>
          )}
        </div>
      </main>

      {confirmDel && (
        <DeleteModal
          count={data?.count ?? 0}
          onCancel={() => setConfirmDel(false)}
          onConfirm={doDelete}
        />
      )}
      {help && <HelpModal onClose={() => setHelp(false)} />}
    </div>
  );
}
const isSlash = (k: string) => k === "/";

// ── Import ─────────────────────────────────────────────────────────────────
function ImportPanel(props: {
  imp:
    | { state: "idle" }
    | { state: "busy"; name: string }
    | { state: "done"; name: string; res: ImportResp };
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFile: (f: File) => void;
  hasData: boolean;
}) {
  const [over, setOver] = useState(false);
  const { imp, fileRef, onFile, hasData } = props;
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };
  return (
    <Panel
      id="pk-import"
      title="IMPORT"
      meta="FTMO trading-journal.csv · højst 1 MB"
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
            <span className="st-spin" aria-hidden /> Indlæser {imp.name}…
          </div>
        ) : (
          <>
            <button
              className="btn pri"
              onClick={() => fileRef.current?.click()}
            >
              {hasData ? "INDLÆS NY JOURNAL" : "VÆLG FIL"}
            </button>
            <div className="dim">
              eller træk filen herind. Handler, du allerede har indlæst,
              springes over.
            </div>
          </>
        )}
      </div>
      {imp.state === "done" && (
        <div className="pk-imp-res" role="status">
          <div className="stat-row">
            <div className="stat">
              <div className="l">NYE</div>
              <div className="v">{imp.res.added}</div>
            </div>
            <div className="stat">
              <div className="l">DUBLETTER</div>
              <div className="v">{imp.res.duplicates}</div>
            </div>
            <div className="stat">
              <div className="l">AFVIST</div>
              <div className={cls("v", imp.res.rejectedCount > 0 && "amber")}>
                {imp.res.rejectedCount}
              </div>
            </div>
            <div className="stat">
              <div className="l">I ALT</div>
              <div className="v">{imp.res.total}</div>
            </div>
          </div>
          {imp.res.rejected.length > 0 && (
            <details className="pk-rej">
              <summary>Afviste linjer</summary>
              <ul>
                {imp.res.rejected.map((r) => (
                  <li key={r.line}>
                    <b>linje {r.line}</b>{" "}
                    <span className="dim">{r.reason}</span>
                  </li>
                ))}
                {imp.res.rejectedCount > imp.res.rejected.length && (
                  <li className="dim">
                    … og {imp.res.rejectedCount - imp.res.rejected.length} flere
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
  disabled: boolean;
  onSave: (a: PersonalAccount | null) => Promise<void>;
}) {
  const init = props.account ?? DEFAULT_ACC;
  const [size, setSize] = useState(String(init.size));
  const [phase, setPhase] = useState<Phase>(init.phase);
  const [daily, setDaily] = useState(String(init.dailyLossPct));
  const [max, setMax] = useState(String(init.maxLossPct));
  const [busy, setBusy] = useState(false);
  const num = (v: string) => Number(v.replace(",", "."));
  const err = !(num(size) >= 1000 && num(size) <= 2_000_000)
    ? "Kontostørrelse: 1000–2000000"
    : !(num(daily) > 0 && num(daily) <= 50) || !(num(max) > 0 && num(max) <= 50)
      ? "Tabsgrænser: over 0 og højst 50 %"
      : null;
  const save = async () => {
    if (err) return;
    setBusy(true);
    // Øvrige felter (fx csvTimeZone/dailyResetZone) bevares uændret
    await props.onSave({
      ...props.account,
      size: num(size),
      phase,
      dailyLossPct: num(daily),
      maxLossPct: num(max),
    });
    setBusy(false);
  };
  return (
    <Panel
      id="pk-konto"
      title="KONTO"
      meta={props.assumed ? "ikke sat · regnet med 10k fase 1" : "gemt"}
    >
      <div className="form pk-form">
        <label className="full">
          KONTOSTØRRELSE ($)
          <input
            className="inp"
            inputMode="numeric"
            value={size}
            onChange={(e) => setSize(e.target.value)}
          />
        </label>
        <label className="full">
          FASE
          <select
            className="inp"
            value={String(phase)}
            onChange={(e) =>
              setPhase(
                e.target.value === "funded"
                  ? "funded"
                  : (Number(e.target.value) as 1 | 2),
              )
            }
          >
            <option value="1">Fase 1 (Challenge)</option>
            <option value="2">Fase 2 (Verification)</option>
            <option value="funded">Funded</option>
          </select>
        </label>
        <label>
          DAGLIGT TAB %
          <input
            className="inp"
            inputMode="decimal"
            value={daily}
            onChange={(e) => setDaily(e.target.value)}
          />
        </label>
        <label>
          MAKS TAB %
          <input
            className="inp"
            inputMode="decimal"
            value={max}
            onChange={(e) => setMax(e.target.value)}
          />
        </label>
      </div>
      {err && <div className="err">{err}</div>}
      <div className="pk-actions">
        <span className="dim">Bruges til advarsler og pass-tabellen.</span>
        <button
          className="btn sm pri"
          disabled={props.disabled || busy || !!err}
          onClick={save}
        >
          {busy ? "GEMMER…" : "GEM"}
        </button>
      </div>
    </Panel>
  );
}

// ── Overblik ───────────────────────────────────────────────────────────────
function Ci({ e, d, asPct }: { e: Est; d: number; asPct?: boolean }) {
  const v = (x: number) => (asPct ? (x * 100).toFixed(d) : x.toFixed(d));
  if (!e.ci && e.se === undefined) return null;
  return (
    <div className="unc" title="95 %-interval / standardfejl">
      {e.ci ? `[${v(e.ci[0])} – ${v(e.ci[1])}]` : ""}
      {e.se !== undefined ? ` ± ${v(e.se)} SE` : ""}
    </div>
  );
}

function Overview({ s }: { s: PersonalSummary }) {
  return (
    <Panel
      id="pk-overblik"
      title="OVERBLIK"
      meta={`${s.n} handler · ${s.nWithR} med brugbar R`}
    >
      {s.fewTrades && (
        <p className="note warn">
          <b>For få handler.</b> Kun {s.nWithR} handler kan bruges til R (under{" "}
          {FEW}). Usikkerheden er så stor, at tallene næsten intet siger om din
          kant endnu. Se på intervallerne i [klammer], ikke kun tallet.
        </p>
      )}
      <div className="stat-row pk-stats">
        <div className="stat">
          <div className="l">HANDLER</div>
          <div className="v">{s.n}</div>
          <div className="unc">{s.nWithR} i R</div>
        </div>
        <div className="stat">
          <div className="l">NETTO</div>
          <div className="v">{usd(s.netUsd)}</div>
        </div>
        <div className="stat">
          <div className="l">E[R]</div>
          <div className="v">{s.expR ? sgnR(s.expR.value, 3) : "–"}</div>
          {s.expR && <Ci e={s.expR} d={3} />}
        </div>
        <div className="stat">
          <div className="l">t</div>
          <div className="v">{s.expR ? f(s.expR.t, 2) : "–"}</div>
          {s.expR && (
            <div className="unc">
              {Math.abs(s.expR.t) >= 2
                ? "tydeligt forskellig fra 0"
                : "ikke tydeligt forskellig fra 0"}
            </div>
          )}
        </div>
        <div className="stat">
          <div className="l">VINDERE</div>
          <div className="v">{s.win ? pct(s.win.value) : "–"}</div>
          {s.win && <Ci e={s.win} d={0} asPct />}
        </div>
        <div className="stat">
          <div className="l">PROFIT FACTOR</div>
          <div className="v">{s.pf ? f(s.pf.value, 2) : "–"}</div>
          {s.pf && <Ci e={s.pf} d={2} />}
        </div>
        <div className="stat">
          <div className="l">HANDLER/MÅNED</div>
          <div className="v">
            {s.tradesPerMonth !== null ? f(s.tradesPerMonth, 1) : "–"}
          </div>
        </div>
        <div className="stat">
          <div className="l">RISIKO PR. HANDEL</div>
          <div className="v">
            {s.riskPct ? `${f(s.riskPct.median, 2)}%` : "–"}
          </div>
          {s.riskPct && (
            <div className="unc">
              min {f(s.riskPct.min, 2)} · maks {f(s.riskPct.max, 2)}
            </div>
          )}
        </div>
        <div className="stat">
          <div className="l">TOP-3 ANDEL</div>
          <div
            className={cls(
              "v",
              s.top3Share !== null && s.top3Share > 0.5 && "amber",
            )}
          >
            {s.top3Share !== null ? pct(s.top3Share) : "–"}
          </div>
          <div className="unc">af gevinsten fra 3 handler</div>
        </div>
      </div>
      {s.notes
        .filter((n) => !s.fewTrades || !/få handler/i.test(n))
        .map((n) => (
          <p key={n} className="note">
            {n}
          </p>
        ))}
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
      title="ADVARSLER"
      meta={total ? `${total} i alt` : "ingen"}
    >
      {total === 0 ? (
        <div className="empty">
          <div className="dim">
            Ingen handler over 2 % risiko, ingen dage over den daglige
            tabsgrænse og ingen handler uden SL.
          </div>
        </div>
      ) : (
        <div className="pk-warn">
          <WarnRow
            n={w.highRisk.length}
            title="Risiko over 2 % pr. handel"
            hint="FTMO tillader det, men få tab i træk kan så koste en stor del af bufferen."
          >
            {w.highRisk.map((x) => (
              <span key={x.id} className="chip">
                {label(x.id)} · {f(x.riskPct, 2)}%
              </span>
            ))}
          </WarnRow>
          <WarnRow
            n={w.dailyLoss.length}
            title="Dage, hvor det daglige tab kunne være overskredet"
            hint="Realiseret tab plus risikoen på alle åbne stop samme dag, hvis alle stop var ramt."
          >
            {w.dailyLoss.map((x) => (
              <span key={x.date} className="chip">
                {day(x.date)} · tab {usd(x.lossUsd)} / grænse {usd(x.limitUsd)}
              </span>
            ))}
          </WarnRow>
          <WarnRow
            n={w.noSl.length}
            title="Handler uden stop loss"
            hint="Uden SL kan risiko og R ikke beregnes; handlerne tæller med i P/L, men ikke i E[R]."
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
        <b className="amber">{props.n}</b> {props.title}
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
      <Panel id="pk-pass" title="PASS-CHANCE">
        <div className="empty">
          <div className="dim">
            Kræver flere handler med brugbar R (med SL). Pass-chancen beregnes,
            når der er nok.
          </div>
        </div>
      </Panel>
    );
  }
  const cell = (e: number, r: number) =>
    p.cells.find((c) => c.edgeFrac === e && c.riskPct === r);
  const edgeText = (e: number) =>
    e === 1
      ? "Din E[R] (100 %)"
      : e === 0
        ? "Ingen kant (0 %)"
        : `Halv E[R] (${f(e * 100, 0)} %)`;
  return (
    <Panel
      id="pk-pass"
      title="PASS-CHANCE"
      meta={`fase 1 inden for ${p.horizonMonths} mdr. · ${usd(account.size)}${account.assumed ? " (antaget)" : ""} · ${p.paths} stier`}
    >
      <p className="note">
        Simuleret ud fra dine egne handler (E[R] {sgnR(p.meanR, 3)},{" "}
        {f(p.tradesPerDay, 2)} handler pr. handelsdag). Rækkerne viser, hvad der
        sker, hvis din rigtige kant kun er halvt så god eller slet ingen,
        hvilket er realistisk med få handler. Hver celle: chancen for at bestå /
        chancen for at miste kontoen. Den markerede celle er din nuværende
        risiko med halv E[R] som forsigtigt bud.
      </p>
      <div className="pk-scroll">
        <table className="tbl static pk-pass">
          <thead>
            <tr>
              <th className="l">EDGE \ RISIKO</th>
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
                          ? `Består ${pct(c.pPass, 1)} · dagligt tab ${pct(c.pDaily, 1)} · maks tab ${pct(c.pMax, 1)} · uafklaret ${pct(c.pOpen, 1)}${Number.isFinite(c.medDaysToPass) ? ` · median ${Math.round(c.medDaysToPass)} handelsdage` : ""}`
                          : undefined
                      }
                    >
                      {c ? (
                        <>
                          <b>{pct(c.pPass)}</b>
                          <span className="dim"> / mister {pct(c.pLose)}</span>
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
  "no-sl": ["UDEN SL", "Ingen stop loss: risiko og R kan ikke beregnes"],
  scratch: [
    "SCRATCH",
    "Meget lille lot eller under 60 sekunder: tæller ikke i R",
  ],
  "sl-moved": [
    "SL FLYTTET",
    "SL ligger på eller forbi entry: den oprindelige risiko kendes ikke",
  ],
  "no-value": [
    "UDEN VÆRDI",
    "Værdien pr. prisenhed kan ikke udledes (lukket på entry eller profit 0)",
  ],
  "risk-high": ["> 2 %", "Risiko over 2 % af balancen"],
};

function TradeList({ trades }: { trades: AnalyzedTrade[] }) {
  const [shown, setShown] = useState(LIST_STEP);
  const rows = trades.slice(0, shown);
  return (
    <Panel
      id="pk-handler"
      title="HANDLER"
      meta={`${trades.length} · nyeste først`}
    >
      {trades.length === 0 ? (
        <div className="empty">
          <div className="dim">
            Handlerne vises her, når serveren sender listen.
          </div>
        </div>
      ) : (
        <div className="pk-tbl-wrap">
          <table className="tbl pk-trades">
            <thead>
              <tr>
                <th className="l">LUKKET</th>
                <th className="l">SYMBOL</th>
                <th className="l">RETNING</th>
                <th>LOT</th>
                <th>RISIKO</th>
                <th>R</th>
                <th>P/L</th>
                <th className="l">MÆRKER</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="l">{dt(t.closeTime)}</td>
                  <td className="l">{t.symbol}</td>
                  <td className="l">{t.side === "buy" ? "KØB" : "SALG"}</td>
                  <td>{f(t.volume, 2)}</td>
                  <td
                    className={cls(
                      t.riskPct !== null && t.riskPct > 2 && "amber",
                    )}
                  >
                    {t.riskPct !== null ? `${f(t.riskPct, 2)}%` : "–"}
                  </td>
                  <td className={cls(!t.inR && "dim")}>
                    {t.r !== null ? sgnR(t.r) : "–"}
                  </td>
                  <td>{usd(t.profitUsd)}</td>
                  <td className="l">
                    {t.flags.map((fl) => (
                      <span
                        key={fl}
                        className="chip pk-flag"
                        title={FLAG_TEXT[fl]?.[1]}
                      >
                        {FLAG_TEXT[fl]?.[0] ?? fl}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {trades.length > shown && (
            <button
              className="btn sm"
              onClick={() => setShown((n) => n + LIST_STEP)}
            >
              VIS {Math.min(LIST_STEP, trades.length - shown)} FLERE
            </button>
          )}
        </div>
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
  const ok = text.trim().toUpperCase() === "SLET";
  return (
    <Modal title="SLET MINE DATA" onClose={props.onCancel}>
      <p>
        Sletter alle dine {props.count} importerede handler fra MIN KANT. Det
        kan ikke fortrydes, men du kan altid indlæse journalen igen.
        C1-modellen, din FX-journal og aktiesiden påvirkes ikke.
      </p>
      <label className="pk-del">
        Skriv <b>SLET</b> for at bekræfte
        <input
          className="inp"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Skriv SLET for at bekræfte"
        />
      </label>
      <div className="modal-f">
        <button className="btn" onClick={props.onCancel}>
          ANNULLER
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
          {busy ? "SLETTER…" : "SLET ALT"}
        </button>
      </div>
    </Modal>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="HJÆLP · MIN KANT" onClose={onClose}>
      <div className="help">
        <p>
          MIN KANT viser statistik for din egen manuelle handel ud fra
          FTMO&apos;s trading-journal. Den er helt adskilt fra C1-modellen:
          ingen tal blandes, og intet her ændrer signaler eller sizing. Skriv
          hvor som helst for at bruge kommandolinjen.
        </p>
        <table className="tbl static">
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
        <h4>Sådan læses tallene</h4>
        <p>
          R = resultat i forhold til den risiko, du tog (afstand til SL). Tal i
          [klammer] er 95 %-intervaller, ± er standardfejl. t over cirka 2
          betyder, at E[R] tydeligt adskiller sig fra 0. Under {FEW} handler er
          alle tal meget usikre.
        </p>
      </div>
    </Modal>
  );
}

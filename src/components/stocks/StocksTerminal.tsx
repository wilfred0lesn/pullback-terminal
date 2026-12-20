"use client";

// AKTIER: den samlede, separate aktieside. Venstre: favoritter (pr. bruger, i databasen) og deres struktur (PCA).
// Højre: varmekort / screener / brancher / bevægelser (prods visninger) eller én aktie (DES) med Quants analyser.
// Analyserne er beskrivende — ingen handelssignaler. FX-terminalen er urørt bortset fra fanerne og koderne.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EqPeriod, EqRow, EqSnapshot } from "@/lib/equity/types";
import { EQ_BENCHMARK, EQ_UNIVERSE } from "@/lib/equity/universe";
import { EQ_PERIODS, pctText } from "@/lib/equity/view";
import { clock, cls, day, move } from "@/lib/format";
import type { AnalysisPanel as Analysis } from "@/lib/quant/equity/types";
import { Spark } from "../charts";
import { CommandLine } from "../CommandLine";
import { HeatMap, Movers, pickSnapshot, Screener, Sectors, Seg, Stock, TABS, useJson } from "../equity";
import { Modal } from "../modals";
import { Panel } from "../panels";
import { useTypeToCommand } from "../useTypeToCommand";
import { BUSY_TEXT, BusyError, isAbort, politeFetch, type PoliteOpts } from "@/lib/politeFetch";
import { AnalysisCard } from "./AnalysisViews";
import { STOCK_CMDS, parseStockCmd, suggestStock, type StockView } from "./commands";
import { Mt5Live } from "../labui/Mt5Live";
import { ScreenTabs } from "./ScreenTabs";

const MAX_FAV = 20;
const BENCH = EQ_BENCHMARK.sym;
/** Quants rækkefølge; ukendte id'er fra serveren vises bagefter */
const ANALYSIS_ORDER = ["perf", "market", "vol", "dist", "sharpe", "trend", "regime"];
const ANALYSIS_SKELETON: [string, string][] = [
  ["perf", "Afkast og drawdown"],
  ["market", "Markedsrisiko mod SPY"],
  ["vol", "Volatilitet og GARCH-prognose"],
  ["dist", "Fordeling og halerisiko"],
  ["sharpe", "Sharpe med usikkerhed"],
  ["trend", "Trend og random walk-test"],
  ["regime", "Volatilitetsregime (HMM)"],
];

type Load<T> = { state: "loading" } | { state: "error"; error: string } | { state: "ok"; data: T };
interface FavItem {
  sym: string;
  benchmark?: boolean;
}
interface Favs {
  items: FavItem[];
  structure?: Analysis;
}

/** Fælles JSON-kald mod /api/equity/*: {ok:true,...} eller {ok:false,error}. 404 uden JSON = ruten findes ikke endnu. */
/** Ved 429 venter kaldet stille (Retry-After) og prøver igen; giver serveren stadig ikke plads, kastes BusyError. */
async function api<T>(url: string, init?: RequestInit, opts?: PoliteOpts): Promise<T> {
  let res: Response;
  try {
    res = await politeFetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...init?.headers } }, opts);
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new Error("Ingen forbindelse til serveren.");
  }
  if (res.status === 429) throw new BusyError();
  const body = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (res.status === 401) throw new Error("Sessionen er udløbet. Log ind igen.");
  if (res.status === 404 && !body) throw new Error("Funktionen er ikke sat op på serveren endnu.");
  if (!body || body.ok !== true) throw new Error(body?.error || `Serverfejl (${res.status}).`);
  return body;
}


const UNIVERSE = [...EQ_UNIVERSE, EQ_BENCHMARK].map((u) => ({ sym: u.sym, name: u.name }));
const KNOWN = new Set(UNIVERSE.map((u) => u.sym));
const known = (s: string) => KNOWN.has(s);
const nameOf = (s: string) => UNIVERSE.find((u) => u.sym === s)?.name ?? s;

export default function StocksTerminal({ initialSym, initialView }: { initialSym: string | null; initialView: StockView | null }) {
  const router = useRouter();
  const snapLoad = useJson<EqSnapshot | null>("/api/equity/snapshot", pickSnapshot);
  const snap = snapLoad.state === "ok" ? snapLoad.data : null;
  const [favs, setFavs] = useState<Load<Favs>>({ state: "loading" });
  const [sym, setSym] = useState<string | null>(initialSym && known(initialSym) ? initialSym : null);
  const [view, setView] = useState<StockView>(initialView ?? "map");
  const [period, setPeriod] = useState<EqPeriod>("d1");
  const [sector, setSector] = useState("");
  const [msg, setMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  // Skriv hvor som helst på siden → kommandolinjen får fokus og forslag ("/" fokuserer uden at skrive)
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

  // "/" eller ⌘K/Ctrl+K fokuserer kommandolinjen, som i FX-terminalen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        if (document.querySelector('[aria-modal="true"]')) return;
        e.preventDefault();
        cmdRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Adressen følger visningen, så et link/bogmærke åbner det samme (?s=AAPL eller ?v=map)
  useEffect(() => {
    try {
      window.history.replaceState(null, "", sym ? `/aktier?s=${encodeURIComponent(sym)}` : `/aktier?v=${view}`);
    } catch {
      // indlejret visning: adressen kan ikke ændres
    }
  }, [sym, view]);

  const flash = useCallback((text: string, warn = false) => {
    setMsg({ text, warn });
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 6000);
  }, []);

  const reloadFavs = useCallback(async () => {
    try {
      const d = await api<Favs>("/api/equity/watchlist");
      setFavs({ state: "ok", data: d });
    } catch (e) {
      setFavs({ state: "error", error: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    // Afbrydes, når siden forlades, så en ventende genhentning (429) ikke sender kald bagefter
    const ac = new AbortController();
    api<Favs>("/api/equity/watchlist", undefined, { signal: ac.signal }).then(
      (d) => setFavs({ state: "ok", data: d }),
      (e: Error) => !isAbort(e) && setFavs({ state: "error", error: e.message }),
    );
    return () => ac.abort();
  }, []);

  const favSyms = useMemo(() => (favs.state === "ok" ? favs.data.items.map((i) => i.sym) : []), [favs]);
  const count = favs.state === "ok" ? favs.data.items.filter((i) => !i.benchmark).length : 0;

  const add = async (s: string) => {
    if (!known(s)) return flash(`${s} er ikke i terminalens aktieunivers.`, true);
    if (favSyms.includes(s)) return flash(`${s} er allerede blandt favoritterne.`);
    if (count >= MAX_FAV) return flash(`Højst ${MAX_FAV} favoritter. Fjern en først.`, true);
    setBusy(s);
    try {
      await api("/api/equity/watchlist", { method: "POST", body: JSON.stringify({ sym: s }) });
      await reloadFavs();
      flash(`${s} tilføjet til favoritter.`);
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (s: string) => {
    if (s === BENCH) return flash(`${BENCH} er benchmark og kan ikke fjernes.`, true);
    if (!favSyms.includes(s)) return flash(`${s} er ikke blandt favoritterne.`);
    setBusy(s);
    try {
      await api(`/api/equity/watchlist?sym=${encodeURIComponent(s)}`, { method: "DELETE" });
      await reloadFavs();
      flash(`${s} fjernet fra favoritter.`);
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    } finally {
      setBusy(null);
    }
  };

  const goto = (id: string) => window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  const show = (s: string) => {
    setSym(s);
    goto("st-main");
  };

  const runCmd = (raw: string) => {
    const c = parseStockCmd(raw, known);
    if (!c) return;
    switch (c.kind) {
      case "show":
        return show(c.sym);
      case "view":
        setSym(null);
        setView(c.view);
        return goto("st-main");
      case "analyses":
        if (c.sym) setSym(c.sym);
        return goto("st-ana");
      case "add":
        return void add(c.sym);
      case "del":
        return void remove(c.sym);
      case "fx":
        return router.push("/");
      case "kant":
        return router.push("/kant");
      case "lab":
        return router.push("/lab");
      case "help":
        return setHelp(true);
      default:
        flash(`Ukendt kommando: ${c.text}. Skriv HJÆLP for alle koder.`, true);
    }
  };
  const accepts = (raw: string) => {
    const c = parseStockCmd(raw, known);
    return !!c && c.kind !== "unknown";
  };

  const row = sym && snap ? (snap.rows.find((r) => r.sym === sym) ?? null) : null;
  const code = TABS.find(([t]) => t === view)?.[2] ?? "IMAP";

  return (
    <div className="term stocks fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · AKTIER</div>
            <div className="brand-sub">BESKRIVENDE ANALYSE</div>
          </div>
        </div>
        <ScreenTabs active="aktier" />
        <div className="kpis">
          <div className="kpi">
            <span className="kpi-l">{sym ? "AKTIE" : "VISNING"}</span>
            <span className="kpi-v amber">{sym ?? code}</span>
          </div>
          {row && (
            <>
              <div className="kpi">
                <span className="kpi-l">KURS · {row.ccy}</span>
                <span className="kpi-v">{row.px.toFixed(2)}</span>
              </div>
              <div className="kpi">
                <span className="kpi-l">1 DAG</span>
                <span className={cls("kpi-v", move(row.chg.d1))}>{pctText(row.chg.d1)}</span>
              </div>
            </>
          )}
          <div className="kpi">
            <span className="kpi-l">CLOSE</span>
            <span className="kpi-v">{snap ? day(snap.lastClosed) : "–"}</span>
          </div>
          <div className="kpi">
            <span className="kpi-l">FAVORITTER</span>
            <span className="kpi-v">
              {count}/{MAX_FAV}
            </span>
          </div>
        </div>
        <div className="clocks">
          <div className="clock opt">
            <span className="kpi-l">NYC</span>
            <span className="kpi-v">{now ? clock(now, "America/New_York", false) : "--:--"}</span>
          </div>
          <div className="clock clock-main">
            <span className="kpi-l">KBH</span>
            <span className="kpi-v">{now ? clock(now, "Europe/Copenhagen") : "--:--:--"}</span>
          </div>
        </div>
      </header>

      <Mt5Live />

      <nav className="fnbar" aria-label="Visninger">
        <button className="fn" onClick={() => goto("st-watch")}>
          <b>★</b>FAVORITTER
        </button>
        {TABS.map(([t, text, c]) => (
          <button
            key={t}
            className="fn"
            aria-pressed={!sym && view === t}
            onClick={() => {
              setSym(null);
              setView(t);
            }}
            title={`${c} <GO>`}
          >
            <b>{c}</b> {text}
          </button>
        ))}
        <button className="fn" onClick={() => setHelp(true)}>
          <b>?)</b>HJÆLP
        </button>
        <CommandLine
          syms={favSyms}
          onRun={runCmd}
          inputRef={cmdRef}
          suggestFn={(r) => suggestStock(r, UNIVERSE)}
          accepts={accepts}
          placeholder="AAPL · ADD MSFT · DEL TSLA · IMAP · EQS · FX · HJÆLP"
        />
      </nav>

      <div className={cls("banner", msg?.warn ? "warn" : "idle")} role="status">
        <span className="tag">AKTIER</span>
        <span className="grow">
          {msg?.text ??
            (snap
              ? `Dagskurser for ${snap.rows.length} amerikanske aktier, opdateres én gang dagligt efter close i New York.`
              : snapLoad.state === "error"
                ? snapLoad.error
                : "Henter aktiedata…")}
        </span>
        {snap && (
          <span className="dim">
            {snap.source} · close {day(snap.lastClosed)}
          </span>
        )}
      </div>

      <main className="grid">
        <div className="stack col-3 st-side">
          <FavPanel favs={favs} snap={snap} sel={sym} busy={busy} count={count} onPick={show} onAdd={add} onRemove={remove} onRetry={reloadFavs} />
          {favs.state === "ok" && <StructurePanel a={favs.data.structure} n={count} />}
        </div>
        <div className="stack col-9" id="st-main">
          {snapLoad.state === "loading" ? (
            <Panel title="AKTIER">
              <Loading text="Henter aktiedata…" />
            </Panel>
          ) : snapLoad.state === "error" ? (
            <Panel title="AKTIER">
              <ErrorBox text={snapLoad.error} />
            </Panel>
          ) : !snap ? (
            <Panel title="AKTIER">
              <Empty big="INGEN DATA" text="Der er ingen aktiedata endnu. De hentes efter næste børsluk i USA." />
            </Panel>
          ) : sym && row ? (
            <Panel title={`DES · ${row.sym}`} meta={row.name} className="st-des">
              <Stock
                snap={snap}
                row={row}
                onBack={() => setSym(null)}
                onPick={show}
                actions={<FavToggle sym={row.sym} on={favSyms.includes(row.sym)} busy={busy === row.sym} full={count >= MAX_FAV} onAdd={add} onRemove={remove} />}
              >
                <Analyses sym={row.sym} />
              </Stock>
            </Panel>
          ) : sym === BENCH ? (
            <Panel title={`DES · ${BENCH}`} meta={EQ_BENCHMARK.name}>
              <div className="scr-bar">
                <button className="btn sm" onClick={() => setSym(null)}>
                  ← TILBAGE
                </button>
                <span className="dim">{BENCH} er benchmark for markedsrisiko og indgår ikke i varmekort og screener.</span>
              </div>
              <Analyses sym={BENCH} />
            </Panel>
          ) : sym ? (
            <Panel title="AKTIER">
              <ErrorBox text={`Der er ingen data for ${sym} i dag.`} onRetry={() => setSym(null)} retryText="SE ALLE AKTIER" />
            </Panel>
          ) : (
            <Panel
              title={`AKTIER · ${code}`}
              className="st-views"
              right={view !== "screen" ? <Seg value={period} label="Periode" options={EQ_PERIODS} onChange={setPeriod} /> : undefined}
            >
              {view === "map" && <HeatMap snap={snap} period={period} onPick={show} />}
              {view === "screen" && <Screener snap={snap} sector={sector} onSector={setSector} onPick={show} />}
              {view === "sectors" && (
                <Sectors
                  snap={snap}
                  period={period}
                  onSector={(s) => {
                    setSector(s);
                    setView("screen");
                  }}
                />
              )}
              {view === "movers" && <Movers snap={snap} period={period} onPick={show} />}
            </Panel>
          )}
        </div>
      </main>

      {help && <HelpModal onClose={() => setHelp(false)} />}
    </div>
  );
}

const isSlash = (k: string) => k === "/";

function FavToggle(props: { sym: string; on: boolean; busy: boolean; full: boolean; onAdd: (s: string) => void; onRemove: (s: string) => void }) {
  if (props.sym === BENCH) return null;
  return (
    <button
      className={cls("btn sm", props.on && "pri")}
      disabled={props.busy || (!props.on && props.full)}
      onClick={() => (props.on ? props.onRemove(props.sym) : props.onAdd(props.sym))}
      title={props.on ? "Fjern fra favoritter" : props.full ? `Højst ${MAX_FAV} favoritter` : "Tilføj til favoritter"}
      aria-pressed={props.on}
    >
      {props.on ? "★ FAVORIT" : "☆ FAVORIT"}
    </button>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="empty st-fill" role="status">
      <span className="st-spin" aria-hidden />
      {text}
    </div>
  );
}
function Empty({ big, text }: { big: string; text: string }) {
  return (
    <div className="empty st-fill">
      <div className="big-idle">{big}</div>
      <div>{text}</div>
    </div>
  );
}
function ErrorBox({ text, onRetry, retryText = "PRØV IGEN" }: { text: string; onRetry?: () => void; retryText?: string }) {
  // Serveren har travlt (429): en rolig besked, ikke en fejl
  const busy = text === BUSY_TEXT;
  return (
    <div className="empty st-fill" role={busy ? "status" : "alert"}>
      <div className={busy ? "dim" : "dn"}>{text}</div>
      {onRetry && (
        <button className="btn sm" onClick={onRetry}>
          {retryText}
        </button>
      )}
    </div>
  );
}

// ── Favoritter ─────────────────────────────────────────────────────────────
function FavPanel(props: {
  favs: Load<Favs>;
  snap: EqSnapshot | null;
  sel: string | null;
  busy: string | null;
  count: number;
  onPick: (s: string) => void;
  onAdd: (s: string) => void;
  onRemove: (s: string) => void;
  onRetry: () => void;
}) {
  const { favs } = props;
  return (
    <Panel id="st-watch" className="st-watch-p" title="FAVORITTER" meta={`${props.count}/${MAX_FAV} + ${BENCH}`} bodyClass="flush">
      <SymbolSearch onAdd={props.onAdd} full={props.count >= MAX_FAV} taken={favs.state === "ok" ? favs.data.items.map((i) => i.sym) : []} />
      {favs.state === "loading" ? (
        <Loading text="Henter favoritter…" />
      ) : favs.state === "error" ? (
        <ErrorBox text={favs.error} onRetry={props.onRetry} />
      ) : favs.data.items.length === 0 ? (
        <Empty big="INGEN FAVORITTER" text="Søg efter en aktie ovenfor, eller skriv ADD AAPL." />
      ) : (
        <div className="st-watch-scroll">
          <table className="tbl st-watch">
            <thead>
              <tr>
                <th>SYMBOL</th>
                <th>KURS</th>
                <th>1D</th>
                <th className="st-opt" aria-label="Minigraf" />
                <th aria-label="Fjern" />
              </tr>
            </thead>
            <tbody>
              {favs.data.items.map((it) => (
                <FavRow
                  key={it.sym}
                  it={it}
                  row={props.snap?.rows.find((r) => r.sym === it.sym) ?? null}
                  sel={props.sel === it.sym}
                  busy={props.busy === it.sym}
                  onPick={props.onPick}
                  onRemove={props.onRemove}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function FavRow({ it, row, sel, busy, onPick, onRemove }: { it: FavItem; row: EqRow | null; sel: boolean; busy: boolean; onPick: (s: string) => void; onRemove: (s: string) => void }) {
  return (
    <tr className={cls(sel && "sel")} onClick={() => onPick(it.sym)} aria-selected={sel}>
      <td className="l">
        <button className="st-sym" onClick={() => onPick(it.sym)} title={nameOf(it.sym)}>
          <b className="white">{it.sym}</b>
          {it.benchmark && <span className="st-bm">BENCHMARK</span>}
          <span className="st-name">{row?.name ?? nameOf(it.sym)}</span>
        </button>
      </td>
      <td>{row ? row.px.toFixed(2) : <span className="dim">–</span>}</td>
      <td className={move(row?.chg.d1)}>{row ? pctText(row.chg.d1) : "–"}</td>
      <td className="st-opt">{row && row.spark.length > 1 ? <Spark data={row.spark} w={60} h={16} /> : null}</td>
      <td>
        {!it.benchmark && (
          <button
            className="st-x"
            disabled={busy}
            aria-label={`Fjern ${it.sym}`}
            title={`Fjern ${it.sym}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(it.sym);
            }}
          >
            {busy ? "…" : "✕"}
          </button>
        )}
      </td>
    </tr>
  );
}

/** Søg i terminalens aktieunivers (lokalt, ingen kald til datakilden). */
function SymbolSearch({ onAdd, full, taken }: { onAdd: (s: string) => void; full: boolean; taken: string[] }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const k = q.trim().toUpperCase();
  const hits = useMemo(() => {
    if (!k) return [];
    const pool = EQ_UNIVERSE.filter((u) => !taken.includes(u.sym));
    const a = pool.filter((u) => u.sym.startsWith(k));
    const b = pool.filter((u) => !u.sym.startsWith(k) && u.name.toUpperCase().includes(k));
    return [...a, ...b].slice(0, 10);
  }, [k, taken]);
  const pick = (s: string) => {
    onAdd(s);
    setQ("");
    setActive(0);
  };
  return (
    <div className="st-search">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const h = hits[Math.min(active, hits.length - 1)];
          if (h) pick(h.sym);
        }}
      >
        <input
          className="inp"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && hits.length) {
              e.preventDefault();
              setActive((a) => Math.min(hits.length - 1, a + 1));
            } else if (e.key === "ArrowUp" && hits.length) {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Escape") {
              setQ("");
            }
          }}
          placeholder={full ? `Fuld (${MAX_FAV}): fjern en først` : "Søg og tilføj: symbol eller navn"}
          aria-label="Søg efter aktie"
          disabled={full}
          spellCheck={false}
          autoComplete="off"
        />
      </form>
      {k && (
        <ul className="st-hits" role="listbox" aria-label="Søgeresultater">
          {hits.length === 0 ? (
            <li className="dim">Ingen aktier i universet matcher “{q.trim()}”</li>
          ) : (
            hits.map((h, i) => (
              <li
                key={h.sym}
                role="option"
                aria-selected={i === active}
                className={cls(i === active && "on")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(h.sym);
                }}
              >
                <b>{h.sym}</b>
                <span className="st-name">{h.name}</span>
                <span className="dim">{h.exchange}</span>
                <kbd>+ TILFØJ</kbd>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

// ── Analyser ───────────────────────────────────────────────────────────────
interface AnalysisResp {
  sym: string;
  asof: string | number;
  analyses: Analysis[];
}

function Analyses({ sym }: { sym: string }) {
  const [res, setRes] = useState<{ key: string; load: Load<AnalysisResp> } | null>(null);
  const [tries, setTries] = useState(0);
  const key = `${sym}#${tries}`;
  const [waitKey, setWaitKey] = useState<string | null>(null);
  useEffect(() => {
    // Skifter man aktie, afbrydes både kaldet og en eventuel ventetid (429), så den gamle aktie ikke hentes igen
    const ac = new AbortController();
    api<AnalysisResp>(`/api/equity/analysis?sym=${encodeURIComponent(sym)}`, undefined, { signal: ac.signal, onWait: () => setWaitKey(key) }).then(
      (data) => setRes({ key, load: { state: "ok", data } }),
      (e: Error) => !isAbort(e) && setRes({ key, load: { state: "error", error: e.message } }),
    );
    return () => ac.abort();
  }, [sym, key]);
  const load: Load<AnalysisResp> = res && res.key === key ? res.load : { state: "loading" };
  const loadingText = waitKey === key ? "Serveren har travlt. Vent et øjeblik…" : "Beregner…";

  return (
    <section id="st-ana" className="st-ana" aria-label="Analyser">
      <h3 className="eq-h">ANALYSER · BESKRIVENDE STATISTIK PÅ DAGSKURSER</h3>
      {load.state === "loading" ? (
        <div className="st-grid">
          {ANALYSIS_SKELETON.map(([id, title]) => (
            <Panel key={id} title={title.toUpperCase()} className="st-a">
              <Loading text={loadingText} />
            </Panel>
          ))}
        </div>
      ) : load.state === "error" ? (
        <Panel title="ANALYSER">
          <ErrorBox text={load.error} onRetry={() => setTries((n) => n + 1)} />
        </Panel>
      ) : load.data.analyses.length === 0 ? (
        <Panel title="ANALYSER">
          <Empty big="INGEN ANALYSER" text={`Der er endnu ikke nok kurshistorik til at beregne analyser for ${sym}.`} />
        </Panel>
      ) : (
        <div className="st-grid">
          {[...load.data.analyses]
            .sort((a, b) => rank(a.id) - rank(b.id))
            .map((a) => (
              <AnalysisCard key={a.id} a={a} file={sym} />
            ))}
        </div>
      )}
    </section>
  );
}
const rank = (id: string) => {
  const i = ANALYSIS_ORDER.indexOf(id);
  return i < 0 ? 99 : i;
};

function StructurePanel({ a, n }: { a: Analysis | undefined; n: number }) {
  if (!a) {
    return (
      <Panel title="FAVORITTERNES STRUKTUR" className="st-struct">
        <div className="st-insuf">
          <div className="dim">{n < 3 ? "Kræver mindst 3 favoritter." : "Beregnes ved næste daglige opdatering."}</div>
        </div>
      </Panel>
    );
  }
  return <AnalysisCard a={a} file="favoritter" extra="st-struct" />;
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="HJÆLP · AKTIESIDEN" onClose={onClose}>
      <div className="help">
        <p>
          Begynd bare at skrive hvor som helst på siden, så får den gule kommandolinje fokus og viser forslag. Enter = &lt;GO&gt;. Er det skrevne ikke selv en
          gyldig kode, køres det øverste forslag. Esc rydder linjen.
        </p>
        <table className="tbl static">
          <tbody>
            <tr>
              <td className="l">
                <b>AAPL</b>
              </td>
              <td className="l">Vis aktien (chart, nøgletal og analyser). Den behøver ikke være favorit.</td>
            </tr>
            {STOCK_CMDS.map((c) => (
              <tr key={c.code}>
                <td className="l">
                  <b>{c.code}</b> <span className="dim">{c.alias.filter((x) => x.length > 1).join(" · ")}</span>
                </td>
                <td className="l">{c.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h4>Om analyserne</h4>
        <p>
          Analyserne er beskrivende statistik på dagskurser. Tal i [klammer] er 95 %-intervaller, ± er standardfejl. Intet i analyserne er et købs- eller salgssignal,
          og FX-modellen bruger ikke aktiedata.
        </p>
        <p className="dim">
          Favoritterne gemmes på din bruger i databasen og følger med til alle dine enheder. {BENCH} er altid med som benchmark. Kun aktier i terminalens univers (
          {EQ_UNIVERSE.length} amerikanske aktier) kan vælges.
        </p>
      </div>
    </Modal>
  );
}

"use client";

// AKTIER: den samlede, separate aktieside. Venstre: favoritter (pr. bruger, i databasen) og deres struktur (PCA).
// Højre: varmekort / screener / brancher / bevægelser (prods visninger) eller én aktie (DES) med Quants analyser.
// Analyserne er beskrivende — ingen handelssignaler. FX-terminalen er urørt bortset fra fanerne og koderne.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EqPeriod, EqRow, EqSnapshot } from "@/lib/equity/types";
import { EQ_BENCHMARK, EQ_UNIVERSE } from "@/lib/equity/universe";
import { EQ_PERIODS } from "@/lib/equity/view";
import { cls, day, dk, move } from "@/lib/format";
import type { AnalysisPanel as Analysis } from "@/lib/quant/equity/types";
import { Spark } from "../charts";
import { HeatMap, Movers, pickSnapshot, Screener, Sectors, Seg, Stock, TABS, useJson } from "../equity";
import { Modal } from "../modals";
import { Panel } from "../panels";
import { BUSY_TEXT, BusyError, isAbort, politeFetch, type PoliteOpts } from "@/lib/politeFetch";
import { AnalysisCard } from "./AnalysisViews";
import { glide } from "../personal/format";
import { pctDa } from "./tal";
import { STOCK_CMDS, parseStockCmd, suggestStock, type StockView } from "./commands";
import { Fact, Sheet, Tabs } from "../sheet";

const MAX_FAV = 20;
const BENCH = EQ_BENCHMARK.sym;
/** Quants rækkefølge; ukendte id'er fra serveren vises bagefter */
const ANALYSIS_ORDER = ["perf", "market", "vol", "dist", "sharpe", "trend", "regime"];
const ANALYSIS_SKELETON: [string, string][] = [
  ["perf", "Return and drawdown"],
  ["market", "Market risk against SPY"],
  ["vol", "Volatility and GARCH forecast"],
  ["dist", "Distribution and tail risk"],
  ["sharpe", "Sharpe with uncertainty"],
  ["trend", "Trend and random walk test"],
  ["regime", "Volatility regime (HMM)"],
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
    throw new Error("No connection to the server.");
  }
  if (res.status === 429) throw new BusyError();
  const body = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (res.status === 401) throw new Error("Your session has expired. Sign in again.");
  if (res.status === 404 && !body) throw new Error("This function is not set up on the server yet.");
  if (!body || body.ok !== true) throw new Error(body?.error || `Server error (${res.status}).`);
  return body;
}


const UNIVERSE = [...EQ_UNIVERSE, EQ_BENCHMARK].map((u) => ({ sym: u.sym, name: u.name }));
const KNOWN = new Set(UNIVERSE.map((u) => u.sym));
const known = (s: string) => KNOWN.has(s);
const nameOf = (s: string) => UNIVERSE.find((u) => u.sym === s)?.name ?? s;

export default function StocksTerminal({ initialSym, initialView }: { initialSym: string | null; initialView: StockView | null }) {
  const router = useRouter();
  // Et nyt forsøg er en ny adresse, så useJson henter igen
  const [tries, setTries] = useState(0);
  const snapLoad = useJson<EqSnapshot | null>(tries ? `/api/equity/snapshot?try=${tries}` : "/api/equity/snapshot", pickSnapshot);
  const snap = snapLoad.state === "ok" ? snapLoad.data : null;
  const [favs, setFavs] = useState<Load<Favs>>({ state: "loading" });
  const [sym, setSym] = useState<string | null>(initialSym && known(initialSym) ? initialSym : null);
  const [view, setView] = useState<StockView>(initialView ?? "map");
  const [period, setPeriod] = useState<EqPeriod>("d1");
  const [sector, setSector] = useState("");
  const [msg, setMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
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
    if (!known(s)) return flash(`${s} is not among the terminal's stocks.`, true);
    if (favSyms.includes(s)) return flash(`${s} is already a favourite.`);
    if (count >= MAX_FAV) return flash(`At most ${MAX_FAV} favourites. Remove one first.`, true);
    setBusy(s);
    try {
      await api("/api/equity/watchlist", { method: "POST", body: JSON.stringify({ sym: s }) });
      await reloadFavs();
      flash(`${s} added to favourites.`);
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (s: string) => {
    if (s === BENCH) return flash(`${BENCH} is the benchmark and cannot be removed.`, true);
    if (!favSyms.includes(s)) return flash(`${s} is not a favourite.`);
    setBusy(s);
    try {
      await api(`/api/equity/watchlist?sym=${encodeURIComponent(s)}`, { method: "DELETE" });
      await reloadFavs();
      flash(`${s} removed from favourites.`);
    } catch (e) {
      flash((e as Error).message, !(e instanceof BusyError));
    } finally {
      setBusy(null);
    }
  };

  const goto = (id: string) => window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: glide(), block: "start" }), 60);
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
        flash(`Unknown command: ${c.text}. Type HELP for all codes.`, true);
    }
  };
  const accepts = (raw: string) => {
    const c = parseStockCmd(raw, known);
    return !!c && c.kind !== "unknown";
  };

  const row = sym && snap ? (snap.rows.find((r) => r.sym === sym) ?? null) : null;
  const [, name, code] = TABS.find(([t]) => t === view) ?? TABS[0];

  return (
    <>
      <Sheet
        page="aktier"
        className="stocks"
        title="Stocks"
        sub={snap ? `Daily prices for ${snap.rows.length} US stocks, updated once a day after the New York close. Descriptions of the market, not signals` : snapLoad.state === "error" ? snapLoad.error : snapLoad.state === "loading" ? "Loading stock data…" : "Daily prices for US stocks, updated once a day after the New York close"}
        facts={
          <>
            {row && (
              <>
                <Fact k={`${row.sym} in ${row.ccy}`}>{dk(row.px, 2)}</Fact>
                <Fact k="1 day" tone={move(row.chg.d1)}>
                  {pctDa(row.chg.d1)}
                </Fact>
              </>
            )}
            <Fact k="Latest close" sub={snap?.source}>
              {snap ? day(snap.lastClosed) : "–"}
            </Fact>
            <Fact k="Favourites">
              {favs.state === "ok" ? `${count} of ${MAX_FAV}` : "–"}
            </Fact>
          </>
        }
        tabs={
          <Tabs<StockView>
            label="Views"
            value={sym ? null : view}
            onPick={(t) => {
              setSym(null);
              setView(t);
            }}
            items={TABS.map(([id, name, c]) => ({ id, name, code: c }))}
          />
        }
        commands={{ run: runCmd, accepts, suggest: (r) => suggestStock(r, UNIVERSE), placeholder: "stock, sheet or function" }}
        msg={msg}
        onHelp={() => setHelp(true)}
      >
        <div className={cls("grid", view === "screen" && !sym && "is-wide")}>
        <div className="stack col-3 st-side">
          <FavPanel favs={favs} snap={snap} sel={sym} busy={busy} count={count} onPick={show} onAdd={add} onRemove={remove} onRetry={reloadFavs} />
          {favs.state === "ok" && <StructurePanel a={favs.data.structure} n={count} />}
        </div>
        <div className="stack col-9" id="st-main">
          {snapLoad.state === "loading" ? (
            <Panel title="Stocks">
              <Loading text="Loading stock data…" />
            </Panel>
          ) : snapLoad.state === "error" ? (
            <Panel title="Stocks">
              <ErrorBox text={snapLoad.error} onRetry={() => setTries((n) => n + 1)} />
            </Panel>
          ) : !snap ? (
            <Panel title="Stocks">
              <Empty big="No data" text="There is no stock data yet. It is loaded after the next US market close." />
            </Panel>
          ) : sym && row ? (
            <Panel title={row.sym} meta={row.name} className="st-des">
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
            <Panel title={BENCH} meta={EQ_BENCHMARK.name}>
              <div className="scr-bar">
                <button className="btn sm" onClick={() => setSym(null)}>
                  Back
                </button>
                <span className="dim">{BENCH} is the benchmark for market risk and is not part of the heat map and the screener.</span>
              </div>
              <Analyses sym={BENCH} />
            </Panel>
          ) : sym ? (
            <Panel title="Stocks">
              <ErrorBox text={`There is no data for ${sym} today.`} onRetry={() => setSym(null)} retryText="See all stocks" />
            </Panel>
          ) : (
            <Panel
              title={name}
              meta={`type ${code}`}
              className="st-views"
              right={view !== "screen" ? <Seg value={period} label="Period" options={EQ_PERIODS} onChange={setPeriod} /> : undefined}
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
        </div>
      </Sheet>

      {help && <HelpModal onClose={() => setHelp(false)} />}
    </>
  );
}

function FavToggle(props: { sym: string; on: boolean; busy: boolean; full: boolean; onAdd: (s: string) => void; onRemove: (s: string) => void }) {
  if (props.sym === BENCH) return null;
  return (
    <button
      className="btn sm"
      disabled={props.busy || (!props.on && props.full)}
      onClick={() => (props.on ? props.onRemove(props.sym) : props.onAdd(props.sym))}
      title={props.on ? "Remove from favourites" : props.full ? `At most ${MAX_FAV} favourites` : "Add to favourites"}
      aria-pressed={props.on}
    >
      {props.on ? "Remove favourite" : "Add favourite"}
    </button>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="empty" role="status">
      {text}
    </div>
  );
}
function Empty({ big, text }: { big: string; text: string }) {
  return (
    <div className="empty">
      <div className="big">{big}</div>
      <p>{text}</p>
    </div>
  );
}
function ErrorBox({ text, onRetry, retryText = "Try again" }: { text: string; onRetry?: () => void; retryText?: string }) {
  // Serveren har travlt (429): en rolig besked, ikke en fejl
  const busy = text === BUSY_TEXT;
  return (
    <div className="empty" role={busy ? "status" : "alert"}>
      <p className={busy ? undefined : "white"}>{text}</p>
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
    <Panel id="st-watch" className="st-watch-p" title="Favourites" meta={favs.state === "ok" ? `${props.count} of ${MAX_FAV}, and ${BENCH}` : favs.state === "error" ? "could not be loaded" : "loading…"} bodyClass="flush">
      <SymbolSearch onAdd={props.onAdd} full={props.count >= MAX_FAV} taken={favs.state === "ok" ? favs.data.items.map((i) => i.sym) : []} />
      {favs.state === "loading" ? (
        <Loading text="Loading favourites…" />
      ) : favs.state === "error" ? (
        <ErrorBox text={favs.error} onRetry={props.onRetry} />
      ) : favs.data.items.length === 0 ? (
        <Empty big="No favourites" text="Search for a stock above, or type ADD AAPL." />
      ) : (
        <div className="st-watch-scroll">
          <table className="tbl st-watch">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Price</th>
                <th>1D</th>
                <th className="st-opt" aria-label="Small chart" />
                <th aria-label="Remove" />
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
          {it.benchmark && <span className="st-bm">Benchmark</span>}
          <span className="st-name">{row?.name ?? nameOf(it.sym)}</span>
        </button>
      </td>
      <td>{row ? dk(row.px, 2) : <span className="dim">–</span>}</td>
      <td className={move(row?.chg.d1)}>{row ? pctDa(row.chg.d1) : "–"}</td>
      <td className="st-opt">{row && row.spark.length > 1 ? <Spark data={row.spark} w={60} h={16} /> : null}</td>
      <td>
        {!it.benchmark && (
          <button
            className="st-x"
            disabled={busy}
            aria-label={`Remove ${it.sym}`}
            title={`Remove ${it.sym}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(it.sym);
            }}
          >
            {busy ? "…" : "×"}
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
          placeholder={full ? `Full (${MAX_FAV}): remove one first` : "Search and add: symbol or company"}
          aria-label="Search for a stock"
          disabled={full}
          spellCheck={false}
          autoComplete="off"
        />
      </form>
      {k && (
        <ul className="st-hits" role="listbox" aria-label="Search results">
          {hits.length === 0 ? (
            <li className="dim">No stock in the terminal matches “{q.trim()}”</li>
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
                <kbd>+ Add</kbd>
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
  const loadingText = waitKey === key ? "The server is busy. One moment…" : "Calculating…";

  return (
    <section id="st-ana" className="st-ana" aria-label="Analyses">
      <h3 className="eq-h">Analyses: descriptive statistics on daily prices</h3>
      {load.state === "loading" ? (
        <div className="sa-grid">
          {ANALYSIS_SKELETON.map(([id, title]) => (
            <Panel key={id} title={title} className="st-a">
              <Loading text={loadingText} />
            </Panel>
          ))}
        </div>
      ) : load.state === "error" ? (
        <Panel title="Analyses">
          <ErrorBox text={load.error} onRetry={() => setTries((n) => n + 1)} />
        </Panel>
      ) : load.data.analyses.length === 0 ? (
        <Panel title="Analyses">
          <Empty big="No analyses" text={`There is not enough price history yet to calculate analyses for ${sym}.`} />
        </Panel>
      ) : (
        <div className="sa-grid">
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
      <Panel title="Structure of the favourites (PCA)" className="st-struct">
        <div className="sa-idle">
          <div className="dim">{n < 3 ? "Needs at least 3 favourites." : "Calculated at the next daily update."}</div>
        </div>
      </Panel>
    );
  }
  return <AnalysisCard a={a} file="favourites" extra="st-struct" />;
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Help for Stocks" onClose={onClose}>
      <div className="help">
        <p>
          Just start typing anywhere on the page. The command line at the bottom shows suggestions, and Enter runs the top one if what you typed is not a valid code itself. Esc clears the line.
        </p>
        <table className="tbl static help-codes">
          <tbody>
            <tr>
              <td className="l">
                <b>AAPL</b>
              </td>
              <td className="l">Show the stock (chart, key numbers and analyses). It does not have to be a favourite.</td>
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
        <h4>About the analyses</h4>
        <p>
          The analyses are descriptive statistics on daily prices. Numbers in brackets are 95% intervals, ± is the standard error. Nothing in the analyses is a buy or sell signal, and the FX model does not use stock data.
        </p>
        <p className="dim">
          Favourites are stored on your user in the database and follow you to all your devices. {BENCH} is always included as the benchmark. Only the terminal&apos;s own stocks ({EQ_UNIVERSE.length} US stocks) can be chosen.
        </p>
      </div>
    </Modal>
  );
}

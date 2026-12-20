"use client";

// /lab-ui: ét valgt par (konteksten) deles af alle instrumenter, på desktop og i mobil-cockpittet.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardResponse } from "@/lib/dashboard-types";
import { cls, countdown, day, pct, px, short, signed, usd } from "@/lib/format";
import { byDepth, lossLadder, toFeed, type LabFeed } from "@/lib/labui/feed";
import { viewFromLive, type PairView } from "@/lib/labui/model";
import { demoHeartbeat, mt5Status, type DemoMode } from "@/lib/labui/mt5";
import type { Snapshot } from "@/lib/snapshot";
import { ScreenTabs } from "../stocks/ScreenTabs";
import { ArcGraph } from "./ArcGraph";
import { DemoSwitch, Mt5Card, Mt5Strip, type Mt5Props } from "./Mt5";
import { Bus, Guards, LossRuler } from "./Panels";
import { STAGE_WORD, Cell, Head, Segs, Side } from "./bits";
import { StructureChart } from "./StructureChart";

export type ViewMode = "auto" | "desktop" | "mobile";

const MQ = "(max-width: 860px)";
const subMq = (cb: () => void) => {
  const m = window.matchMedia(MQ);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/** Ur der tikker hvert sekund: `ms` siden start og rigtig tid (0 før første tik, så server og klient er ens). */
function useTick() {
  const [t, set] = useState({ ms: 0, real: 0 });
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => set({ ms: Date.now() - t0, real: Date.now() }), 1000);
    return () => clearInterval(id);
  }, []);
  return t;
}

/** App-shell offline: kun i produktion, kun for /lab-ui. Rører ikke /sw.js (notifikationer, scope "/"). */
function useOfflineShell() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/lab-ui-sw.js", { scope: "/lab-ui" })
      .then(async (reg) => {
        const sw = reg.active ?? reg.waiting ?? reg.installing;
        // Filer hentet før workeren tog over, skal også med i cachen
        const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.includes("/_next/static/"));
        sw?.postMessage({ type: "shell", urls });
      })
      .catch(() => {}); // uden worker virker siden som før, bare ikke offline
  }, []);
}

async function loadLive(): Promise<LabFeed | string> {
  try {
    const [a, b] = await Promise.all([fetch("/api/snapshot"), fetch("/api/dashboard")]);
    if (!a.ok || !b.ok) return a.status === 401 || b.status === 401 ? "Ikke logget ind" : "Serveren svarede ikke";
    const snap = ((await a.json()) as { snapshot: Snapshot | null }).snapshot;
    const dash = (await b.json()) as DashboardResponse;
    if (!snap) return "Intet snapshot på serveren";
    const view = dash.ok ? viewFromLive(snap, dash.dashboard) : null;
    return view ? toFeed(snap, view, Date.now(), false) : "Ingen konto med beregnet buffer";
  } catch {
    return "Ingen forbindelse";
  }
}

interface Shared {
  feed: LabFeed;
  pair: PairView;
  sel: string;
  onSel: (s: string) => void;
  mt5: Mt5Props;
  closeIn: string;
}

export default function Cockpit({ demo, ssrMobile, initialView, initialMt5 }: { demo: LabFeed; ssrMobile: boolean; initialView: ViewMode; initialMt5: DemoMode }) {
  const tick = useTick();
  useOfflineShell();
  const narrow = useSyncExternalStore(subMq, () => window.matchMedia(MQ).matches, () => ssrMobile);
  const [viewMode, setViewMode] = useState<ViewMode>(initialView);
  const [live, setLive] = useState<LabFeed | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Heartbeat forankres, da tilstanden blev valgt, så STALE/OFFLINE bliver ældre, mens man ser på
  const [sim, setSim] = useState({ mode: initialMt5, from: 0 });
  const feed = live ?? demo;
  const [sel, onSel] = useState(() => byDepth(demo.view.pairs)[0].s.sym);
  const pair = feed.view.pairs.find((p) => p.s.sym === sel) ?? feed.view.pairs[0];

  const now = feed.synthetic ? feed.at + tick.ms : Math.max(feed.at, tick.real);
  const beating = sim.mode === "live" || sim.mode === "signal" || sim.mode === "halted";
  const t0 = beating ? tick.ms - (tick.ms % 8000) : sim.from;
  const hb = demoHeartbeat(sim.mode, t0);
  const mt5: Mt5Props = { hb, st: mt5Status(hb, tick.ms), mode: sim.mode, onMode: (mode) => setSim({ mode, from: tick.ms }) };

  const goLive = async () => {
    setBusy(true);
    const r = await loadLive();
    setBusy(false);
    if (typeof r === "string") return setMsg(r);
    setMsg(null);
    setLive(r);
    // Rigtige kontotal må ikke stå ved siden af et simuleret LIVE
    setSim({ mode: "feed", from: 0 });
  };

  const mobile = viewMode === "mobile" || (viewMode === "auto" && narrow);
  const framed = mobile && !narrow;
  const shared: Shared = { feed, pair, sel: pair.s.sym, onSel, mt5, closeIn: countdown(feed.nextCloseMs - now) };

  const bar = (
    <div className={cls("ob-src", feed.synthetic && "syn")} role="note">
      {narrow ? <Link href="/">← TERMINAL</Link> : <ScreenTabs active="cockpit" />}
      <b>{feed.synthetic ? "ILLUSTRATIVE / SYNTHETIC DATA" : "LIVE DATA · KUN LÆSNING"}</b>
      <span className="txt">{feed.synthetic ? "Opdigtede kurser og konto, rigtig C1-motor" : `Hentet for ${Math.max(0, Math.round((now - feed.at) / 1000))}s siden`}</span>
      {msg && <span className="fail">{msg}</span>}
      <span className="sp" />
      <button onClick={goLive} disabled={busy}>
        {busy ? "HENTER" : feed.synthetic ? "HENT LIVE" : "OPDATER"}
      </button>
      {!feed.synthetic && <button onClick={() => setLive(null)}>SYNTETISK</button>}
      {!narrow && (
        <button onClick={() => setViewMode(mobile ? "desktop" : "mobile")}>{mobile ? "VIS DESKTOP" : "VIS MOBIL"}</button>
      )}
    </div>
  );

  return (
    <div className={cls("ob", mobile && "is-mobile", framed && "is-framed")} data-theme="obsidian">
      {mobile ? (
        framed ? (
          <>
            {bar}
            <div className="ob-phone">
              <Mobile {...shared} />
            </div>
          </>
        ) : (
          <Mobile {...shared} bar={bar} />
        )
      ) : (
        <>
          {bar}
          <Desktop {...shared} />
        </>
      )}
    </div>
  );
}

function PairLine({ pair, zIn }: { pair: PairView; zIn: number }) {
  const { s } = pair;
  return (
    <div className="ob-pairline">
      <b className="sym">{s.sym}</b>
      <b className="px">{px(pair.price, s.digits)}</b>
      <span className={s.chgPct >= 0 ? "ob-long" : "ob-short"}>{signed(s.chgPct)}%</span>
      <Side side={pair.side} />
      <span>z {signed(s.z)} / {short(zIn)}</span>
      <span>score {signed(s.score)}</span>
      <span className={`tag is-${pair.stage}`}>{STAGE_WORD[pair.stage]}</span>
    </div>
  );
}

function Desktop({ feed, pair, sel, onSel, mt5, closeIn }: Shared) {
  const g = feed.view.guard;
  return (
    <main className="ob-desk">
      <h1 className="ob-sr">FTMO-QS cockpit</h1>
      <Mt5Strip {...mt5} />
      <DemoSwitch mode={mt5.mode} onMode={mt5.onMode} />
      <div className="ob-main">
        <section className="arc">
          <Head t="Eksponering og korrelation" />
          <ArcGraph feed={feed} sel={sel} onSel={onSel} />
        </section>
        <div className="right">
          <section className="nums">
            <Cell k="Plads i dag" sub={g.dayLossLimitUsd ? `af ${usd(g.dayLossLimitUsd, 0)}` : undefined}>{usd(g.dayLossRoomUsd, 0)}</Cell>
            <Cell k="Buffer" sub={`balance ${usd(g.balanceUsd, 0)}`}>{usd(g.cushionUsd, 0)}</Cell>
            <Cell k="Risiko pr. ny handel" sub={g.capPct === null ? undefined : `loft ${pct(g.capPct * 100, 1)}`}>{usd(g.riskPerTradeUsd, 0)}</Cell>
            <Cell k="Daglig close om" sub={`lukket ${day(feed.lastClosed)}`}>{closeIn}</Cell>
          </section>
          <section>
            <Head t="Dagens tabsgrænse" />
            <LossRuler g={g} />
          </section>
          <section className="chart">
            <Head t="Struktur, dagsbars">
              <span className="aside">kun visning, indgår ikke i C1</span>
            </Head>
            <PairLine pair={pair} zIn={feed.zIn} />
            <StructureChart p={pair} regimeThr={feed.regimeThr} />
          </section>
        </div>
      </div>
      <section>
        <Head t="Signalbus" />
        <Bus pairs={feed.view.pairs} guard={g} sel={sel} onSel={onSel} />
      </section>
    </main>
  );
}

// ── Mobil ──────────────────────────────────────────────────────────────────

const TABS = [
  { id: "status", label: "STATUS", d: "M4 18a8 8 0 1 1 16 0M12 18l4-6" },
  { id: "pairs", label: "PAR", d: "M7 4v16M5 8h4v7H5zM17 3v17M15 6h4v9h-4z" },
  { id: "corr", label: "EKSPONERING", d: "M6 3v18M6 5a7 7 0 0 1 0 14M6 9a3 3 0 0 1 0 6" },
  { id: "bus", label: "BUS", d: "M3 6h18M3 12h11M3 18h6M21 6v0M14 10v4M9 16v4" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function Deck({ pairs, sel, onSel }: { pairs: PairView[]; sel: string; onSel: (s: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const idx = pairs.findIndex((p) => p.s.sym === sel);
  const step = (el: HTMLElement) => (el.firstElementChild as HTMLElement).offsetWidth + 8;
  useEffect(() => {
    const el = ref.current;
    // Kun når valget kom udefra; ellers ville rulningen kæmpe mod fingeren
    if (el && idx >= 0 && Math.round(el.scrollLeft / step(el)) !== idx) el.scrollLeft = idx * step(el);
  }, [idx]);
  return (
    <div
      ref={ref}
      className="ob-deck"
      role="region"
      aria-label="Par, stryg til siden"
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        const p = pairs[Math.round(el.scrollLeft / step(el))];
        if (p && p.s.sym !== sel) onSel(p.s.sym);
      }}
    >
      {pairs.map((p) => (
        <article key={p.s.sym} className={cls("ob-card", p.s.sym === sel && "sel")}>
          <header>
            <b>{p.s.sym}</b>
            <span className={`tag is-${p.stage}`}>{STAGE_WORD[p.stage]}</span>
          </header>
          <div className="quote">{px(p.price, p.s.digits)}</div>
          <footer>
            <Side side={p.side} />
            <span>z {signed(p.s.z)}</span>
            <span className={p.s.chgPct >= 0 ? "ob-long" : "ob-short"}>{signed(p.s.chgPct)}%</span>
          </footer>
          <p>{p.why}</p>
        </article>
      ))}
    </div>
  );
}

function Mobile({ feed, pair, sel, onSel, mt5, closeIn, bar }: Shared & { bar?: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>("status");
  const g = feed.view.guard;
  const deck = useMemo(() => byDepth(feed.view.pairs), [feed.view.pairs]);
  const ladder = lossLadder(g);
  const at = deck.findIndex((p) => p.s.sym === sel);
  return (
    <div className="ob-app">
      <h1 className="ob-sr">FTMO-QS cockpit</h1>
      {bar}
      {tab !== "status" && (
        <button className={`ob-mini st-${mt5.st.halted && mt5.st.state === "live" ? "halted" : mt5.st.state}`} onClick={() => setTab("status")}>
          <i /> MT5 {mt5.st.halted ? "HALTED" : mt5.st.label}
          {mt5.mode !== "feed" && <em>SIMULERET</em>}
          <span>{closeIn}</span>
        </button>
      )}
      <main key={tab}>
        {tab === "status" && (
          <>
            <Mt5Card {...mt5} />
            <DemoSwitch mode={mt5.mode} onMode={mt5.onMode} />
            <section className="ob-flat hero">
              <span className="k">Plads til dagens tabsgrænse</span>
              <strong>{usd(g.dayLossRoomUsd, 0)}</strong>
              <Segs v={g.dayLossRoomUsd !== null && g.dayLossLimitUsd ? g.dayLossRoomUsd / g.dayLossLimitUsd : null} n={32} />
              <LossRuler g={g} />
            </section>
            <section className="ob-flat hero">
              <span className="k">Daglig close om</span>
              <strong>{closeIn}</strong>
            </section>
            <section className="ob-flat two">
              <Cell k="Buffer">{usd(g.cushionUsd, 0)}</Cell>
              <Cell k="Pr. ny handel">{usd(g.riskPerTradeUsd, 0)}</Cell>
            </section>
            <section className="ob-flat">
              <Guards g={g} />
            </section>
          </>
        )}
        {tab === "pairs" && (
          <>
            <Deck pairs={deck} sel={sel} onSel={onSel} />
            <div className="ob-pos" aria-label={`Par ${at + 1} af ${deck.length}`}>
              {deck.map((p, i) => (
                <i key={p.s.sym} className={cls(`is-${p.stage}`, i === at && "on")} />
              ))}
            </div>
            <StructureChart p={pair} regimeThr={feed.regimeThr} bars={48} />
            <p className="ob-key">Grå bånd: demand/supply. Fuld linje: BOS, stiplet: CHOCH. Kun visning, indgår ikke i C1.</p>
          </>
        )}
        {tab === "corr" && (
          <>
            <ArcGraph feed={feed} sel={sel} onSel={onSel} compact />
            <LossRuler g={g} />
            {ladder && ladder.share > 1 && <p className="ob-key bad">Værste tilfælde er over dagsgrænsen.</p>}
          </>
        )}
        {tab === "bus" && (
          <Bus
            compact
            pairs={feed.view.pairs}
            guard={g}
            sel={sel}
            onSel={(s) => {
              onSel(s);
              setTab("pairs");
            }}
          />
        )}
      </main>
      <nav aria-label="Cockpit">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d={t.d} />
            </svg>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

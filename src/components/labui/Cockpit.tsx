"use client";

// /lab-ui: ét valgt par (konteksten) deles af alle instrumenter, på desktop og i mobil-cockpittet.

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DashboardResponse } from "@/lib/dashboard-types";
import { cls, countdown, day, move, px, short, signed, usd } from "@/lib/format";
import { byDepth, toFeed, type LabFeed } from "@/lib/labui/feed";
import { viewFromLive, type PairView } from "@/lib/labui/model";
import { demoHeartbeat, mt5Status, type DemoMode } from "@/lib/labui/mt5";
import { watchStatus, type Mt5Watch } from "@/lib/mt5watch";
import type { Snapshot } from "@/lib/snapshot";
import { Sheet } from "../sheet";
import { Area, Tal } from "../timeluck/bits";
import { Mt5Chain, statusWord, type Mt5Props } from "./Mt5";
import { Bus, Corr, Exposure, Guards, LossRuler } from "./Panels";
import { STAGE_WORD, SideWord } from "./bits";
import { StructureChart } from "./StructureChart";

export type ViewMode = "auto" | "desktop" | "mobile";

const MQ = "(max-width: 899px)";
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
    if (!a.ok || !b.ok) return a.status === 401 || b.status === 401 ? "Not signed in" : "The server did not answer";
    const snap = ((await a.json()) as { snapshot: Snapshot | null }).snapshot;
    const dash = (await b.json()) as DashboardResponse;
    if (!snap) return "No snapshot on the server";
    const view = dash.ok ? viewFromLive(snap, dash.dashboard) : null;
    return view ? toFeed(snap, view, Date.now(), false) : "No account with a calculated buffer";
  } catch {
    return "No connection";
  }
}

interface Shared {
  feed: LabFeed;
  pair: PairView;
  onSel: (s: string) => void;
  /** Forbindelsen til MT5, faktisk eller simuleret */
  link: ReactNode;
  /** Forbindelsen i ét ord */
  word: string;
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
  const [watch, setWatch] = useState<Mt5Watch | null>(null);
  const pair = feed.view.pairs.find((p) => p.s.sym === sel) ?? feed.view.pairs[0];

  const now = feed.synthetic ? feed.at + tick.ms : Math.max(feed.at, tick.real);
  const beating = sim.mode === "live" || sim.mode === "signal" || sim.mode === "halted";
  const t0 = beating ? tick.ms - (tick.ms % 8000) : sim.from;
  const hb = demoHeartbeat(sim.mode, t0);
  const mt5: Mt5Props = { hb, st: mt5Status(hb, tick.ms), mode: sim.mode, onMode: (mode) => setSim({ mode, from: tick.ms }) };
  // En simuleret forbindelse er valgt og kendt med det samme. Meldingen fra Mac'en hentes af linjen i hovedet. De første sekunder må ikke ligne en afbrydelse.
  const loading = sim.mode === "feed" && !watch && tick.ms < 3000;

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
  const shared: Shared = {
    feed,
    pair,
    onSel,
    link: <Mt5Chain {...mt5} watch={watch} now={tick.real} loading={loading} />,
    word: sim.mode === "feed" ? (loading ? "loading status" : statusWord(watch ? watchStatus(watch, tick.real) : mt5.st)) : `${statusWord(mt5.st)}, simulated`,
    closeIn: countdown(feed.nextCloseMs - now),
  };

  return (
    <Sheet
      page="cockpit"
      onWatch={setWatch}
      title="MT5 Cockpit"
      sub={feed.synthetic ? "Invented prices and account, the model's real rules" : `Real numbers, read only. Loaded ${Math.max(0, Math.round((now - feed.at) / 1000))} s ago`}
      tag={feed.synthetic ? "Invented data" : undefined}
      msg={msg ? { text: msg, warn: true } : null}
      controls={
        <span className="tools">
          <button type="button" className="btn" onClick={goLive} disabled={busy}>
            {busy ? "Loading" : feed.synthetic ? "Load real numbers" : "Refresh"}
          </button>
          {!feed.synthetic && (
            <button type="button" className="btn" onClick={() => setLive(null)}>
              Show invented data
            </button>
          )}
          {!narrow && (
            <button type="button" className="btn" onClick={() => setViewMode(mobile ? "desktop" : "mobile")}>
              {mobile ? "Show large screen" : "Show phone"}
            </button>
          )}
        </span>
      }
    >
      {mobile ? (
        <div className={cls("ck is-mobile", framed && "is-framed")}>
          <Mobile {...shared} />
        </div>
      ) : (
        <div className="ck">
          <Desktop {...shared} />
        </div>
      )}
    </Sheet>
  );
}

function PairLine({ pair, zIn }: { pair: PairView; zIn: number }) {
  const { s } = pair;
  return (
    <div className="ck-pair">
      <b>{s.sym}</b>
      <b>{px(pair.price, s.digits)}</b>
      <span className={move(s.chgPct)}>{signed(s.chgPct)}%</span>
      <SideWord side={pair.side} />
      <span>z {signed(s.z)}, signal at {short(zIn)}</span>
      <span>score {signed(s.score)}</span>
      <span className={cls("tag", (pair.stage === "ready" || pair.stage === "active") && "is-active")}>{STAGE_WORD[pair.stage]}</span>
    </div>
  );
}

function Numbers({ feed, closeIn }: Pick<Shared, "feed" | "closeIn">) {
  const g = feed.view.guard;
  return (
    <div className="tal-row col-12 ck-nums">
      <Tal k="Room today" v={usd(g.dayLossRoomUsd, 0)} dim={g.dayLossRoomUsd === null} s={g.dayLossLimitUsd ? `of ${usd(g.dayLossLimitUsd, 0)}` : undefined} />
      <Tal k="Buffer" v={usd(g.cushionUsd, 0)} dim={g.cushionUsd === null} s={`balance ${usd(g.balanceUsd, 0)}`} />
      <Tal k="Risk per new trade" v={usd(g.riskPerTradeUsd, 0)} dim={g.riskPerTradeUsd === null} />
      <Guards g={g} />
      <Tal k="Daily close in" v={closeIn} s={`last closed ${day(feed.lastClosed)}`} />
    </div>
  );
}

const KEY = "Grey bands are zones where the price turned (demand and supply). BOS is a break in the direction of the trend, CHOCH against it. Dashed is the signal limit. Zones and breaks are only for viewing and are not part of the model C1.";

function Desktop({ feed, pair, onSel, link, closeIn }: Shared) {
  const sel = pair.s.sym;
  return (
    <div className="grid">
      {link}
      <Numbers feed={feed} closeIn={closeIn} />
      <Area title={`${sel}, day by day`} className="col-8 ck-main" flush>
        <PairLine pair={pair} zIn={feed.zIn} />
        <p className="note ck-key">{pair.why}</p>
        <StructureChart p={pair} regimeThr={feed.regimeThr} />
        <p className="note ck-key">{KEY}</p>
      </Area>
      <Area title={`Moves with ${sel}`} aside="correlation from −1 to +1" className="col-4" flush>
        <Corr feed={feed} sel={sel} onSel={onSel} />
      </Area>
      <Area title="Each pair's way to an order" className="col-8" flush>
        <Bus pairs={feed.view.pairs} sel={sel} onSel={onSel} />
      </Area>
      <div className="col-4 stack">
        <Area title="Today's loss limit">
          <LossRuler g={feed.view.guard} />
        </Area>
        <Area title="Open risk per currency">
          <Exposure positions={feed.view.positions} />
        </Area>
      </div>
    </div>
  );
}

// ── Telefon ────────────────────────────────────────────────────────────────

const TABS = [
  { id: "status", label: "Status" },
  { id: "pairs", label: "Pairs" },
  { id: "corr", label: "Exposure" },
  { id: "bus", label: "To an order" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function Mobile({ feed, pair, onSel, link, word, closeIn }: Shared) {
  const [tab, setTab] = useState<Tab>("status");
  const g = feed.view.guard;
  const sel = pair.s.sym;
  const deck = useMemo(() => byDepth(feed.view.pairs), [feed.view.pairs]);
  const at = deck.findIndex((p) => p.s.sym === sel);
  const step = (d: number) => onSel(deck[(at + d + deck.length) % deck.length].s.sym);
  return (
    <>
      <nav className="ck-tabs" aria-label="Cockpit">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={cls(tab === t.id && "on")} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {tab !== "status" && (
        <button type="button" className="ck-mini" onClick={() => setTab("status")}>
          <span>MT5: {word}</span>
          <span>Closes in {closeIn}</span>
        </button>
      )}
      <div className="grid">
        {tab === "status" && (
          <>
            {link}
            <Numbers feed={feed} closeIn={closeIn} />
            <Area title="Today's loss limit">
              <LossRuler g={g} />
            </Area>
          </>
        )}
        {tab === "pairs" && (
          <Area title={`${sel}, day by day`} aside={`${at + 1} of ${deck.length}`} flush>
            <div className="ck-step">
              <button type="button" className="btn" onClick={() => step(-1)} aria-label="Previous pair">←</button>
              <select className="inp" value={sel} aria-label="Pair" onChange={(e) => onSel(e.target.value)}>
                {deck.map((p) => (
                  <option key={p.s.sym} value={p.s.sym}>{p.s.sym}, {STAGE_WORD[p.stage].toLowerCase()}</option>
                ))}
              </select>
              <button type="button" className="btn" onClick={() => step(1)} aria-label="Next pair">→</button>
            </div>
            <PairLine pair={pair} zIn={feed.zIn} />
            <p className="note ck-key">{pair.why}</p>
            <StructureChart p={pair} regimeThr={feed.regimeThr} bars={48} />
            <p className="note ck-key">{KEY}</p>
          </Area>
        )}
        {tab === "corr" && (
          <>
            <Area title="Open risk per currency">
              <Exposure positions={feed.view.positions} />
            </Area>
            <Area title="Today's loss limit">
              <LossRuler g={g} />
            </Area>
            <Area title={`Moves with ${sel}`} aside="correlation" flush>
              <Corr feed={feed} sel={sel} onSel={onSel} />
            </Area>
          </>
        )}
        {tab === "bus" && (
          <Area title="Each pair's way to an order" flush>
            <Bus
              compact
              pairs={feed.view.pairs}
              sel={sel}
              onSel={(s) => {
                onSel(s);
                setTab("pairs");
              }}
            />
          </Area>
        )}
      </div>
    </>
  );
}

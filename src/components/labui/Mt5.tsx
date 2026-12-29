"use client";

// MT5: linjen i tegningshovedet på alle blade og kæden i cockpittet. Kun visning; vælgeren skifter
// udelukkende den SIMULEREDE forbindelse og sender intet til MT5.

import Link from "next/link";
import { cls } from "@/lib/format";
import { DEMO_MODES, mt5Status, type DemoMode, type Heartbeat, type Mt5Status } from "@/lib/labui/mt5";
import { mt5Problem, WATCH_FRESH_MS, watchStatus, type Mt5Watch } from "@/lib/mt5watch";
import { Area, Pick } from "../timeluck/bits";
import { Cell } from "./bits";

export interface Mt5Props {
  hb: Heartbeat | null;
  st: Mt5Status;
  mode: DemoMode;
  onMode: (m: DemoMode) => void;
}

const age = (ms: number | null) => {
  if (ms === null) return "–";
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
};
const onOff = (v: boolean | undefined) => (v === undefined ? "–" : v ? "On" : "Off");

function word(st: Mt5Status) {
  return st.halted && st.state === "live" ? "Halted" : st.label;
}
const stateClass = (st: Mt5Status) => `st-${st.halted && st.state === "live" ? "halted" : st.state}`;

function Cells({ hb, st }: { hb: Heartbeat | null; st: Mt5Status }) {
  const guard = !hb || hb.guard === null ? "–" : hb.guard === "ok" ? "Ok" : hb.guard === "warn" ? "Warning" : "Stopped";
  // Uden frisk heartbeat er TIL/FRA kun det, EA'en sidst meldte
  const old = hb && (st.state === "stale" || st.state === "offline") ? "last known" : undefined;
  return (
    <>
      <Cell k="Heartbeat" className="hb">
        {age(st.ageMs)}
      </Cell>
      <Cell k="Latency">{hb && st.state !== "offline" ? `${hb.latencyMs} ms` : "–"}</Cell>
      <Cell k="AutoTrading" sub={old}>
        {onOff(hb?.autoTrading)}
      </Cell>
      <Cell k="AllowLive" sub={old}>
        {onOff(hb?.allowLive)}
      </Cell>
      <Cell k="Pairs">{hb?.pairs ?? "–"}</Cell>
      <Cell k="Magic">{hb?.magic ?? "–"}</Cell>
      <Cell k="FTMO guard" className={hb?.guard === "halted" ? "bad" : hb?.guard === "warn" ? "warn" : undefined}>
        {guard}
      </Cell>
    </>
  );
}

/** Led i kæden: ok = virker, off = brudt, old = kun det sidst kendte, unknown = kan ikke aflæses */
export interface ChainLink {
  name: string;
  state: "ok" | "off" | "old" | "unknown";
  value: string;
  note?: string;
}
const SHAPE: Record<ChainLink["state"], string> = { ok: "works", off: "broken", old: "last known", unknown: "unknown" };
const tri = (v: boolean | null, old: boolean, yes: string, no: string): Pick<ChainLink, "state" | "value"> => (v === null ? { state: "unknown", value: "Cannot be read" } : { state: old ? "old" : v ? "ok" : "off", value: v ? yes : no });

/** Kæden, som MT5-vagten på Mac'en melder den */
export function watchChain(w: Mt5Watch | null, now: number): ChainLink[] {
  if (!w)
    return [
      { name: "The Mac checks in", state: "off", value: "No report" },
      ...["MT5 is open", "FTMO-QS on a chart", "Algo Trading"].map((name): ChainLink => ({ name, state: "unknown", value: "Unknown" })),
      { name: "MT5 trades automatically", state: "unknown", value: "Unknown", note: "Check in MT5" },
    ];
  const st = watchStatus(w, now);
  const old = now - w.at > WATCH_FRESH_MS;
  return [
    { name: "The Mac checks in", state: old ? "off" : "ok", value: `${age(st.ageMs)} ago`, note: `valid for ${WATCH_FRESH_MS / 60000} minutes` },
    { name: "MT5 is open", ...tri(w.running, old, "Running", "Closed"), note: old ? "last known" : undefined },
    { name: "FTMO-QS on a chart", ...tri(w.ea, old, "On", "Off"), note: old ? "last known" : undefined },
    { name: "Algo Trading", ...tri(w.algo, old, "On", "Off"), note: old ? "last known" : undefined },
    { name: "MT5 trades automatically", state: st.state === "live" ? "ok" : st.state === "stale" ? "unknown" : "off", value: PLAIN[st.label] },
  ];
}

/** Kæden for den simulerede forbindelse */
export function demoChain(hb: Heartbeat, st: Mt5Status): ChainLink[] {
  const old = st.state === "stale" || st.state === "offline";
  const note = old ? "last known" : undefined;
  return [
    { name: "The EA checks in", state: st.state === "offline" ? "off" : old ? "old" : "ok", value: `${age(st.ageMs)} ago`, note: st.state === "offline" ? "not connected" : `latency ${hb.latencyMs} ms` },
    { name: "AutoTrading", ...tri(hb.autoTrading, old, "On", "Off"), note },
    { name: "AllowLive", ...tri(hb.allowLive, old, "On", "Off"), note },
    { name: "FTMO guard", state: hb.guard === null ? "unknown" : hb.guard === "halted" ? "off" : old ? "old" : "ok", value: hb.guard === null ? "Unknown" : hb.guard === "ok" ? "Ok" : hb.guard === "warn" ? "Warning" : "Stopped", note: hb.guard === null ? undefined : note },
    { name: "The EA trades automatically", state: st.state === "live" ? (st.halted ? "off" : "ok") : st.state === "stale" ? "unknown" : "off", value: statusWord(st) },
  ];
}

/** Forbindelsen som en kæde: en hel streg virker, et brud er tegnet som et brud, og det ukendte er stiplet */
export function Chain({ links, label }: { links: ChainLink[]; label: string }) {
  return (
    <ol className="ck-chain" aria-label={label}>
      {links.map((l) => (
        <li key={l.name} className={`is-${l.state}`}>
          <i aria-hidden>{l.state === "off" ? "×" : l.state === "ok" ? "" : "?"}</i>
          <span className="k">{l.name}</span>
          <b>{l.value}</b>
          <span className="sr"> ({SHAPE[l.state]})</span>
          {l.note && <span className="s">{l.note}</span>}
        </li>
      ))}
    </ol>
  );
}

const MODE_WORD: Record<DemoMode, string> = { feed: "Actual", live: "Trading", signal: "Signals only", stale: "Delayed", offline: "Not connected", halted: "Stopped by the guard" };

/** Hele forbindelsen: dom, kæde og vælgeren til den simulerede. Kun visning, intet sendes til MT5. */
export function Mt5Chain({ hb, st, mode, onMode, watch, now, loading }: Mt5Props & { watch: Mt5Watch | null; now: number; loading: boolean }) {
  const sim = mode !== "feed" && hb !== null;
  const real = watch ? watchStatus(watch, now) : null;
  const s = sim ? st : (real ?? st);
  const fix = sim || loading ? null : mt5Problem(watch, now);
  return (
    <Area
      title="The connection to MT5"
      aside={sim ? <span className="tag">Simulated, not your MT5</span> : "Reported by the watcher on your Mac"}
      className="col-12 ck-link"
      label="MT5 Auto Trading"
    >
      <div className="ck-verdict" role="status">
        <b>{loading ? "Loading status" : statusWord(s)}</b>
        <span>{!loading && s.detail.replace(/ · /g, ", ")}</span>
        {fix && <span className="ck-fix">{fix.short}. {fix.fix}</span>}
      </div>
      {!loading && <Chain links={sim ? demoChain(hb, st) : watchChain(watch, now)} label="The chain from your Mac to an order" />}
      <div className="ck-sim">
        <Pick<DemoMode> label="Show" value={mode} options={DEMO_MODES.map((m) => [m.id, MODE_WORD[m.id]])} onChange={onMode} />
        <span className="note">{sim ? `Invented report: ${hb.pairs} pairs, magic ${hb.magic}.` : "The other choices are simulated and send nothing to MT5."}</span>
      </div>
    </Area>
  );
}

/** Tilstanden i almindelige ord. Det tekniske ord står til skærmlæseren og i cockpittet. */
const PLAIN: Record<Mt5Status["label"], string> = { LIVE: "Trading automatically", "SIGNAL-ONLY": "Signals only", STALE: "Status uncertain", OFFLINE: "Not connected" };

/** Tilstanden i ét ord. En vagt, der har stoppet nye ordrer, går forud. */
export const statusWord = (st: Mt5Status) => (st.halted && st.state === "live" ? "Stopped by the guard" : PLAIN[st.label]);

/**
 * MT5 i tegningshovedet på alle blade. Samme statuslogik som cockpittet, men uden demo-vælger:
 * her vises aldrig simulerede tal. `watch` er meldingen fra MT5-vagten (se Mt5Live); uden kilde er status SIGNAL-ONLY.
 */
export function Mt5Bar({ hb = null, now = null, watch = null }: { hb?: Heartbeat | null; now?: number | null; watch?: Mt5Watch | null }) {
  // Uden et ur kan alderen ikke vurderes, og så må et heartbeat ikke vises som friskt
  const beat = now === null ? null : hb;
  const seen = now === null ? null : watch;
  const st = seen ? watchStatus(seen, now ?? 0) : mt5Status(beat, now ?? 0);
  return (
    <section className={cls("ob-mt5 slim", stateClass(st))} aria-label="MT5 Auto Trading" title={st.detail}>
      <div className="state" role="status">
        <span className="cap">MT5</span>
        <b className="ob-word" role="img" aria-label={word(st)}>
          {statusWord(st)}
        </b>
        <span className="detail">{st.detail}</span>
      </div>
      {seen ? (
        <>
          <Cell k="Checked in" className="hb">
            {age(st.ageMs)}
          </Cell>
          <Cell k="MT5">{seen.running ? "Running" : "Closed"}</Cell>
          <Cell k="EA">{onOff(seen.ea ?? undefined)}</Cell>
          <Cell k="AutoTrading">{onOff(seen.algo ?? undefined)}</Cell>
        </>
      ) : (
        <Cells hb={beat} st={st} />
      )}
      <Link className="go" href="/lab-ui">
        MT5 Cockpit
      </Link>
    </section>
  );
}

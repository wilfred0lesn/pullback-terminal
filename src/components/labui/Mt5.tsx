"use client";

// MT5 Auto Trading: strimmel (desktop) og kort (mobil) over samme status. Kun visning; knapperne skifter
// udelukkende den SIMULEREDE telemetri og sender intet til MT5.

import Link from "next/link";
import { cls } from "@/lib/format";
import { DEMO_MODES, mt5Status, STALE_MS, type DemoMode, type Heartbeat, type Mt5Status } from "@/lib/labui/mt5";
import { watchStatus, type Mt5Watch } from "@/lib/mt5watch";
import { Cell, DotWord, Segs } from "./bits";

export interface Mt5Props {
  hb: Heartbeat | null;
  st: Mt5Status;
  mode: DemoMode;
  onMode: (m: DemoMode) => void;
}

const age = (ms: number | null) => {
  if (ms === null) return "–";
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};
const onOff = (v: boolean | undefined) => (v === undefined ? "–" : v ? "TIL" : "FRA");

function word(st: Mt5Status) {
  return st.halted && st.state === "live" ? "HALTED" : st.label;
}
const stateClass = (st: Mt5Status) => `st-${st.halted && st.state === "live" ? "halted" : st.state}`;

function Cells({ hb, st }: Pick<Mt5Props, "hb" | "st">) {
  const guard = !hb || hb.guard === null ? "–" : hb.guard === "ok" ? "■ OK" : hb.guard === "warn" ? "▲ ADVARSEL" : "✕ STOPPET";
  // Uden frisk heartbeat er TIL/FRA kun det, EA'en sidst meldte
  const old = hb && (st.state === "stale" || st.state === "offline") ? "sidst kendt" : undefined;
  return (
    <>
      <Cell k="Heartbeat" className="hb" sub={<Segs v={st.ageMs === null ? null : st.ageMs / STALE_MS} n={18} tone={st.state === "stale" ? "warn" : st.state === "offline" ? "bad" : undefined} />}>
        {age(st.ageMs)}
      </Cell>
      <Cell k="Latency">{hb && st.state !== "offline" ? `${hb.latencyMs} ms` : "–"}</Cell>
      <Cell k="AutoTrading" sub={old}>
        {onOff(hb?.autoTrading)}
      </Cell>
      <Cell k="AllowLive" sub={old}>
        {onOff(hb?.allowLive)}
      </Cell>
      <Cell k="Par">{hb?.pairs ?? "–"}</Cell>
      <Cell k="Magic">{hb?.magic ?? "–"}</Cell>
      <Cell k="FTMO-vagt" className={hb?.guard === "halted" ? "bad" : hb?.guard === "warn" ? "warn" : undefined}>
        {guard}
      </Cell>
    </>
  );
}

export function DemoSwitch({ mode, onMode }: Pick<Mt5Props, "mode" | "onMode">) {
  return (
    <div className="ob-switch" role="group" aria-label="Simuleret MT5-telemetri">
      <span className="lbl">SIMULATED / DEMO TELEMETRY</span>
      {DEMO_MODES.map((m) => (
        <button key={m.id} aria-pressed={mode === m.id} onClick={() => onMode(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

const Origin = ({ mode }: { mode: DemoMode }) => (
  <span className={cls("ob-origin", mode !== "feed" && "sim")}>{mode === "feed" ? "FAKTISK: INGEN EA-KILDE I REPO" : "SIMULERET"}</span>
);

export function Mt5Strip(p: Mt5Props) {
  return (
    <section className={cls("ob-mt5", stateClass(p.st))} aria-label="MT5 Auto Trading">
      <div className="state" role="status">
        <span className="cap">
          MT5 AUTO TRADING <Origin mode={p.mode} />
        </span>
        <DotWord word={word(p.st)} cells={11} />
        <span className="detail">{p.st.detail}</span>
      </div>
      <Cells hb={p.hb} st={p.st} />
    </section>
  );
}

export function Mt5Card(p: Mt5Props) {
  return (
    <section className={cls("ob-mt5 card", stateClass(p.st))} aria-label="MT5 Auto Trading">
      <div className="state" role="status">
        <span className="cap">
          MT5 AUTO TRADING <Origin mode={p.mode} />
        </span>
        <DotWord word={word(p.st)} cells={11} />
        <span className="detail">{p.st.detail}</span>
      </div>
      <div className="cells">
        <Cells hb={p.hb} st={p.st} />
      </div>
    </section>
  );
}

/**
 * Smal statuslinje under topbjælken på appens øvrige skærme. Samme statuslogik som cockpittet, men uden demo-vælger:
 * her vises aldrig simulerede tal. `watch` er meldingen fra MT5-vagten (se Mt5Live); uden kilde er status SIGNAL-ONLY.
 */
export function Mt5Bar({ hb = null, now = null, watch = null }: { hb?: Heartbeat | null; now?: number | null; watch?: Mt5Watch | null }) {
  // Uden et ur kan alderen ikke vurderes, og så må et heartbeat ikke vises som friskt
  const beat = now === null ? null : hb;
  const seen = now === null ? null : watch;
  const st = seen ? watchStatus(seen, now ?? 0) : mt5Status(beat, now ?? 0);
  return (
    <section className={cls("ob-mt5 slim", stateClass(st))} aria-label="MT5 Auto Trading">
      <div className="state" role="status">
        <span className="cap">MT5 AUTO TRADING</span>
        <DotWord word={word(st)} />
        <span className="detail">{st.detail}</span>
      </div>
      {seen ? (
        <>
          <Cell k="Meldt ind" className="hb">
            {age(st.ageMs)}
          </Cell>
          <Cell k="MT5">{seen.running ? "KØRER" : "LUKKET"}</Cell>
          <Cell k="EA">{onOff(seen.ea ?? undefined)}</Cell>
          <Cell k="AutoTrading">{onOff(seen.algo ?? undefined)}</Cell>
        </>
      ) : (
        <Cells hb={beat} st={st} />
      )}
      <Link className="go" href="/lab-ui">
        COCKPIT →
      </Link>
    </section>
  );
}

"use client";

// MT5 Auto Trading: strimmel (desktop) og kort (mobil) over samme status. Kun visning; knapperne skifter
// udelukkende den SIMULEREDE telemetri og sender intet til MT5.

import { cls } from "@/lib/format";
import { DEMO_MODES, STALE_MS, type DemoMode, type Heartbeat, type Mt5Status } from "@/lib/labui/mt5";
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

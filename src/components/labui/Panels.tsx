"use client";

// Signalbus og tabslineal. Vagtværdier læses fra kontoen og vises uændret.

import { cls, pct, usd } from "@/lib/format";
import { REF_DAY_LOSS_PCT, byDepth, lossLadder, stageCounts } from "@/lib/labui/feed";
import type { GuardView, PairView, Stage } from "@/lib/labui/model";
import { STAGE_WORD, Segs, Side } from "./bits";

/** Hvor på bussen (0–1) hvert trin stopper */
const REACH: Record<Stage, number> = { scan: 0, filter: 1 / 3, blocked: 2 / 3, ready: 1, active: 1 };
const MARK: Record<Stage, string> = { scan: "·", filter: "○", blocked: "✕", ready: "□", active: "◆" };

export function Guards({ g }: { g: GuardView }) {
  const unknown = "ukendt";
  return (
    <dl className="ob-guards">
      <div>
        <dt>kCush</dt>
        <dd>{g.kCush === null ? unknown : g.kCush.toFixed(2)}</dd>
      </div>
      <div>
        <dt>cap / handel</dt>
        <dd>{g.capPct === null ? unknown : pct(g.capPct * 100, 1)}</dd>
      </div>
      <div>
        <dt>max open</dt>
        <dd>
          {g.slotsUsed}/{g.maxOpen} <Segs v={g.slotsUsed / Math.max(1, g.maxOpen)} n={Math.max(1, g.maxOpen)} />
        </dd>
      </div>
      <div>
        <dt>gap-stress cap</dt>
        <dd>{g.stressCapUsd === null ? (g.stressOn ? unknown : "fra") : `${usd(g.openRiskUsd, 0)}/${usd(g.stressCapUsd, 0)}`}</dd>
      </div>
    </dl>
  );
}

export function Bus({ pairs, guard, sel, onSel, compact }: { pairs: PairView[]; guard: GuardView; sel: string; onSel: (s: string) => void; compact?: boolean }) {
  const n = stageCounts(pairs);
  const pastFilter = n.ready + n.blocked + n.active;
  const station = (x: number, t: string, v: number, sub: string) => (
    <div className="station" style={{ left: `${x * 100}%` }}>
      <b>{v}</b>
      <span>{t}</span>
      {!compact && <em>{sub}</em>}
    </div>
  );
  return (
    <div className={cls("ob-bus", compact && "compact")}>
      <Guards g={guard} />
      <div className="row head">
        <span />
        <div className="track">
          {station(0, "SCAN", pairs.length, "alle par")}
          {station(1 / 3, "FILTER", pairs.length - n.scan, "har trend")}
          {station(2 / 3, "FTMO-VAGT", pastFilter, `${n.blocked} stoppet her`)}
          {station(1, "UD", n.ready + n.active, `${n.ready} klar · ${n.active} aktiv`)}
        </div>
        {!compact && <span />}
      </div>
      <ul>
        {byDepth(pairs).map((p) => (
          <li key={p.s.sym}>
            <button className={cls("row", `is-${p.stage}`, sel === p.s.sym && "sel")} aria-pressed={sel === p.s.sym} onClick={() => onSel(p.s.sym)} title={p.why}>
              <span className="sym">{p.s.sym}</span>
              <span className="track" aria-hidden>
                <i className="rails" />
                <i className="run" style={{ width: `${REACH[p.stage] * 100}%` }} />
                <i className="node" style={{ left: `${REACH[p.stage] * 100}%` }}>
                  {MARK[p.stage]}
                </i>
              </span>
              <span className="st">{STAGE_WORD[p.stage]}</span>
              {!compact && (
                <>
                  <Side side={p.side} />
                  <span className="why">{p.why}</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Dagens tab på én skala fra 0 til dagsgrænsen. */
export function LossRuler({ g }: { g: GuardView }) {
  const l = lossLadder(g);
  if (!l) return <p className="ob-key">Dagens tabsgrænse er ikke beregnet af kilden, så skalaen vises ikke.</p>;
  const w = (v: number) => `${Math.min(100, (v / l.limitUsd) * 100)}%`;
  const ref = REF_DAY_LOSS_PCT / l.limitPct;
  return (
    <div className="ob-ruler">
      <div className="bar" role="img" aria-label={`Værste tilfælde i dag ${usd(l.totalUsd, 0)} af ${usd(l.limitUsd, 0)}`}>
        <i className="used" style={{ width: w(l.usedUsd) }} />
        <i className="stop" style={{ width: w(l.stopUsd) }} />
        <i className="gap" style={{ width: w(l.gapUsd) }} />
        {ref < 1 && <b className="ref" style={{ left: `${ref * 100}%` }} />}
      </div>
      <div className="scale" aria-hidden>
        <span>0%</span>
        {ref < 1 && <span style={{ left: `${ref * 100}%` }}>{REF_DAY_LOSS_PCT}% ref</span>}
        <span>{Number(l.limitPct.toFixed(2))}% grænse</span>
      </div>
      <ul className="legend">
        <li>
          <i className="used" /> tabt i dag <b>{usd(l.usedUsd, 0)}</b>
        </li>
        <li>
          <i className="stop" /> åbent stop <b>{usd(l.stopUsd, 0)}</b>
        </li>
        <li>
          <i className="gap" /> gap oveni <b>{usd(l.gapUsd, 0)}</b>
        </li>
        <li className={l.share > 1 ? "bad" : undefined}>
          værste tilfælde <b>{pct(l.totalPct, 1)}</b>
        </li>
      </ul>
    </div>
  );
}

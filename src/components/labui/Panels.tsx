"use client";

// Eksponering, korrelation, tabsgrænse og parrenes vej gennem reglerne. Vagtværdier læses fra kontoen og vises uændret.

import { useMemo, useState } from "react";
import { clamp, scale } from "@/lib/drawing";
import { cls, pct, px, short, signedUsd, usd } from "@/lib/format";
import { REF_DAY_LOSS_PCT, byDepth, lossLadder, stageCounts, type LabFeed } from "@/lib/labui/feed";
import { corrLinks, currencyExposure, type GuardView, type PairView, type PositionView, type Stage } from "@/lib/labui/model";
import { Drawing, Hatch, Line, Text } from "../drawing";
import { Pick, Tal } from "../timeluck/bits";
import { STAGE_WORD, SideWord } from "./bits";

/** Hvor på vejen (0–1) hvert trin stopper */
const REACH: Record<Stage, number> = { scan: 0, filter: 1 / 3, blocked: 2 / 3, ready: 1, active: 1 };

export function Guards({ g }: { g: GuardView }) {
  return (
    <>
      <Tal k="Buffer factor (kCush)" v={px(g.kCush, 2)} dim={g.kCush === null} s={g.kCush === null ? "unknown" : undefined} />
      <Tal k="Cap per trade" v={g.capPct === null ? "–" : pct(g.capPct * 100, 1)} dim={g.capPct === null} s={g.capPct === null ? "unknown" : undefined} />
      <Tal k="Open slots used" v={`${g.slotsUsed} of ${g.maxOpen}`} />
      <Tal k="Cap on gap loss" v={g.stressCapUsd === null ? (g.stressOn ? "–" : "Off") : usd(g.stressCapUsd, 0)} dim={g.stressCapUsd === null} s={g.stressCapUsd === null ? (g.stressOn ? "unknown" : undefined) : `${usd(g.openRiskUsd, 0)} open risk`} />
    </>
  );
}

/** Netto åben risiko pr. valuta fra en nullinje: fyldt er købt, hul er solgt */
export function Exposure({ positions }: { positions: PositionView[] }) {
  const rows = useMemo(() => currencyExposure(positions), [positions]);
  const max = Math.max(1, ...rows.map((e) => Math.abs(e.netUsd)));
  const ROW = 25;
  return (
    <>
      <Drawing height={rows.length * ROW + 4} label={`Net open risk per currency: ${rows.map((e) => `${e.ccy} ${signedUsd(e.netUsd, 0)}`).join(", ")}`}>
        {({ w }) => {
          const X = scale(-max, max, 48, w - 74);
          return (
            <>
              <Line x1={X(0)} x2={X(0)} y1={0} y2={rows.length * ROW} kind="centre" />
              {rows.map((e, i) => {
                const y = i * ROW + ROW / 2;
                const [a, b] = [X(Math.min(0, e.netUsd)), X(Math.max(0, e.netUsd))];
                return (
                  <g key={e.ccy}>
                    <Text x={0} y={y} size={13} tone={e.legs ? "ink" : "dim"}>{e.ccy}</Text>
                    {e.netUsd > 0 && <rect className="dw-gain" x={a} y={y - 6} width={b - a} height={12} />}
                    {e.netUsd < 0 && <rect className="dw-l dw-edge-2" x={a + 0.5} y={y - 5.5} width={Math.max(1, b - a - 1)} height={11} />}
                    <Text x={w} y={y} size={13} anchor="end" tone={e.legs ? "ink" : "dim"}>{e.legs ? signedUsd(e.netUsd, 0) : "0"}</Text>
                  </g>
                );
              })}
            </>
          );
        }}
      </Drawing>
      <p className="note">Open risk in dollars. Filled is currencies you have bought on balance. Hollow is those you have sold.</p>
    </>
  );
}

const MINS = [0.5, 0.65, 0.8];

/** Hvor meget de andre par følger det valgte. Et klik skifter par. */
export function Corr({ feed, sel, onSel }: { feed: LabFeed; sel: string; onSel: (s: string) => void }) {
  const [min, setMin] = useState(0.65);
  const { corr, view } = feed;
  const total = useMemo(() => corrLinks(corr, min).length, [corr, min]);
  const open = new Set(view.positions.map((p) => p.sym));
  const i = corr.syms.indexOf(sel);
  const rows = corr.syms
    .map((s, j) => ({ s, rho: i < 0 ? undefined : corr.m[i]?.[j] }))
    .filter((r): r is { s: string; rho: number } => r.s !== sel && typeof r.rho === "number")
    .sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
  return (
    <div className="ck-corr">
      <div className="ck-corr-h">
        <Pick label="Threshold" value={min} options={MINS.map((m) => [m, px(m, 2)])} onChange={setMin} />
        <span className="note">{total} links in total above the threshold</span>
      </div>
      {rows.length ? (
        <ul>
          {rows.map((r) => {
            const strong = Math.abs(r.rho) >= min;
            const x = 50 + 50 * clamp(r.rho, -1, 1);
            return (
              <li key={r.s}>
                <button type="button" className={cls(!strong && "is-weak")} onClick={() => onSel(r.s)} title={`Select ${r.s}`}>
                  <span>{r.s}{open.has(r.s) && <em className="chip">open</em>}</span>
                  <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden>
                    <path className="dw-l dw-hair" d="M50,0V16" />
                    <path className="dw-l dw-dash" d={`M${50 + 50 * min},0V16M${50 - 50 * min},0V16`} />
                    <path className={cls("dw-l", strong ? "dw-trade" : "dw-edge-2")} d={`M50,8H${x}`} />
                  </svg>
                  <b>{r.rho < 0 ? "−" : "+"}{px(Math.abs(r.rho), 2)}</b>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">No correlation calculated for {sel}.</p>
      )}
    </div>
  );
}

export function Bus({ pairs, sel, onSel, compact }: { pairs: PairView[]; sel: string; onSel: (s: string) => void; compact?: boolean }) {
  const n = stageCounts(pairs);
  const stops: { x: number; t: string; v: number; sub?: string }[] = [
    { x: 0, t: "All pairs", v: pairs.length },
    { x: 1 / 3, t: "Has a trend", v: pairs.length - n.scan },
    { x: 2 / 3, t: "Signal", v: n.ready + n.blocked + n.active, sub: `${n.blocked} blocked` },
    { x: 1, t: "Past the guard", v: n.ready + n.active, sub: `${n.ready} ready, ${n.active} open` },
  ];
  return (
    <div className={cls("ck-bus", compact && "is-compact")}>
      <div className="ck-row is-head">
        <span>Pair</span>
        <span className="ck-track">
          {stops.map((s) => (
            <span key={s.t} style={{ left: `${s.x * 100}%` }}>
              <b>{s.v}</b> <small>{s.t}</small>
              {s.sub && <small className="sub">{s.sub}</small>}
            </span>
          ))}
        </span>
        <span>{compact ? "" : "Status"}</span>
        {!compact && <span>Direction</span>}
        {!compact && <span>Why</span>}
      </div>
      <ul>
        {byDepth(pairs).map((p) => {
          const at = REACH[p.stage] * 100;
          return (
            <li key={p.s.sym}>
              <button type="button" className={cls("ck-row", `is-${p.stage}`, sel === p.s.sym && "on")} aria-pressed={sel === p.s.sym} onClick={() => onSel(p.s.sym)} title={p.why}>
                <b>{p.s.sym}</b>
                <span className="ck-track" aria-hidden>
                  <i className="rest" />
                  <i className="run" style={{ width: `${at}%` }} />
                  {stops.map((s) => <i key={s.t} className="stop" style={{ left: `${s.x * 100}%` }} />)}
                  <i className="node" style={{ left: `${at}%` }}>{p.stage === "blocked" ? "×" : ""}</i>
                </span>
                <span className="st">{STAGE_WORD[p.stage]}</span>
                {!compact && <SideWord side={p.side} />}
                {!compact && <span className="why">{p.why}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Dagens værste tilfælde på én skala med dagsgrænsen */
export function LossRuler({ g }: { g: GuardView }) {
  const l = lossLadder(g);
  if (!l) return <p className="note">The source has not calculated today&apos;s loss limit, so the scale is not shown.</p>;
  const over = l.share > 1;
  // Rødt er kun til en grænse, der ER nået. Et værst tænkeligt tab over grænsen siges i ord.
  const room = l.limitUsd - l.usedUsd;
  const hit = room <= 0;
  const said = hit ? `Today's loss limit is ${(g.dayLossRoomUsd ?? 0) < 0 ? "broken" : "reached"}.` : over ? "The worst case is above the daily limit." : null;
  return (
    <div className="ck-loss">
      <Drawing height={74} label={`Worst case today ${usd(l.totalUsd, 0)} of ${usd(l.limitUsd, 0)}.${said ? ` ${said}` : ""}`}>
        {({ w }) => {
          const X = scale(0, Math.max(l.limitUsd, l.totalUsd) * 1.04, 0, w);
          const a = X(l.usedUsd);
          const b = X(l.usedUsd + l.stopUsd);
          const c = X(l.totalUsd);
          const lim = X(l.limitUsd);
          const ref = l.limitPct > REF_DAY_LOSS_PCT ? X((l.limitUsd * REF_DAY_LOSS_PCT) / l.limitPct) : null;
          return (
            <>
              <Line x1={0} x2={w} y1={42} y2={42} />
              {l.usedUsd > 0 && <Hatch x={0} y={20} w={a} h={22} gap={3} strong outline />}
              {l.stopUsd > 0 && <Hatch x={a} y={20} w={b - a} h={22} outline />}
              {l.gapUsd > 0 && (
                <>
                  <Hatch x={b} y={20} w={c - b} h={22} soft />
                  <path className="dw-l dw-dash" d={`M${b},20H${c}V42`} />
                </>
              )}
              {ref !== null && <Line x1={ref} x2={ref} y1={14} y2={46} kind="dash" />}
              <Line x1={lim} x2={lim} y1={8} y2={50} kind={hit ? "alarm" : "trade"} />
              <Text x={0} y={60} tone="dim">0%</Text>
              {ref !== null && lim - ref > 150 && <Text x={ref} y={60} anchor="middle" tone="dim">{`${REF_DAY_LOSS_PCT}% for comparison`}</Text>}
              <Text x={lim} y={60} anchor="end" tone={hit ? "alarm" : undefined}>{`Limit ${short(l.limitPct)}%`}</Text>
              <Text x={0} y={9}>{`Worst case ${usd(l.totalUsd, 0)}`}</Text>
            </>
          );
        }}
      </Drawing>
      <ul className="ck-marks">
        <li><i className="used" />lost today <b>{usd(l.usedUsd, 0)}</b></li>
        <li><i className="stop" />open stops <b>{usd(l.stopUsd, 0)}</b></li>
        <li><i className="gap" />gap on top <b>{usd(l.gapUsd, 0)}</b></li>
        <li>of the account <b>{pct(l.totalPct, 1)}</b></li>
      </ul>
      {said && <p className="ck-over">{said}</p>}
    </div>
  );
}

"use client";

import dynamic from "next/dynamic";
import { useMemo, type ReactNode } from "react";
import { PHASES, STRESS_STOP_R, TV_REFERENCE, type AccountSettings } from "@/lib/config";
import { textWidth } from "@/lib/drawing";
import { eventsFor } from "@/lib/data/calendar";
import { livePx, type Derived, type OpenPosition, type Ticket, type WatchItem } from "@/lib/derive";
import { cls, day, dayYear, isNum, lots, num, pct, px, rMult, short, signed, signedUsd, stamp, move, tone, usd } from "@/lib/format";
import type { McResult } from "@/lib/quant/montecarlo";
import { sizeLots } from "@/lib/quant/sizing";
import { dkDay, dkTime } from "@/lib/screens";
import { execAdvice, execWindow, type ExecWindow } from "@/lib/time";
import type { PerfStats } from "@/lib/quant/stats";
import type { Snapshot, SymSnap } from "@/lib/snapshot";
import type { Account, BalancePoint, TradeRow } from "@/lib/store";
import { trendOf } from "@/lib/tradeCase";
import { Drawing, LimitsBar, Line, Path, Side, SideMark, Text } from "./drawing";
import { exitReason } from "./storedText";
import { bare, waitsFor, whyOf, type LimitSource } from "./terminal/model";
import { Position, Vectors } from "./marked/Relations";
import { EquityChart, FanChart, HoldBars, RHist, Spark, YearBars } from "./charts";

const PriceChart = dynamic(() => import("./PriceChart"), { ssr: false });

// ── Fælles ────────────────────────────────────────────────────────────────
export function Panel(props: {
  id?: string;
  title: string;
  meta?: ReactNode;
  right?: ReactNode;
 
  className?: string;
  bodyClass?: string;
  children: ReactNode;
}) {
  return (
    <section id={props.id} className={cls("panel", props.className)}>
      <header className="panel-h">
        <span className="t">{props.title}</span>
        {props.meta && <span className="m">{props.meta}</span>}
        <span className="sp" />
        {props.right}
      </header>
      <div className={cls("panel-b", props.bodyClass)}>{props.children}</div>
    </section>
  );
}

/** Lille vektor fra en midterlinje: fyldt til højre er plus, hul til venstre er minus. `thr` er grænsen for en trend. */
function Mini({ v, range, thr, w = 66 }: { v: number | null; range: number; thr?: number; w?: number }) {
  const X = (x: number) => Math.round(w / 2 + (Math.max(-1, Math.min(1, x / range)) * (w - 4)) / 2);
  const a = isNum(v) ? X(v) : X(0);
  const over = isNum(v) && thr !== undefined && Math.abs(v) > thr;
  return (
    <svg className="pa-mini" width={w} height={14} viewBox={`0 0 ${w} 14`} aria-hidden>
      {thr !== undefined && [-thr, thr].map((t) => <Line key={t} x1={X(t)} x2={X(t)} y1={3} y2={11} />)}
      {isNum(v) && a !== X(0) && <rect className={cls("ch-bar", v < 0 && "is-hollow", over && "is-ink")} x={Math.min(a, X(0)) + (v < 0 ? 0.5 : 0)} y={v < 0 ? 5.5 : 5} width={Math.max(1, Math.abs(a - X(0)) - (v < 0 ? 1 : 0))} height={v < 0 ? 4 : 5} />}
      <Line x1={X(0)} x2={X(0)} y1={1} y2={13} kind="centre" />
    </svg>
  );
}

const pipsOf = (dist: number, s: SymSnap) => dist / s.pip;

// ── 1 · Handlinger: nye ordrer, exits og overvågning ───────────────────────
export interface TicketRow {
  a: Account;
  t: Ticket;
  /** Kontoen har allerede maks antal åbne handler */
  full: boolean;
}

export interface TicketGroup {
  sym: string;
  /** Ticket for den aktive konto (bestemmer visningen) */
  t: Ticket;
  rows: TicketRow[];
}

export interface ExitItem {
  a: Account;
  p: OpenPosition;
}

export function ActionsPanel(props: {
  snap: Snapshot;
  account: AccountSettings;
  activeId: string;
  multi: boolean;
  d: Derived;
  /** Tabsgrænserne: en konto med en brudt grænse må ikke stå som klar */
  limits: LimitSource;
  groups: TicketGroup[];
  exits: ExitItem[];
  /** Positioner hvor modellen går ud ved dagens close, hvis kursen holder */
  soonExits: ExitItem[];
  medBars: number;
  /** Klokken nu (ms) — til nøgletal på ordresedlerne */
  now: number;
  /** Rollover-vindue fra serverens session (dashboard-kontrakten); uden den bruges execWindow(now) */
  win?: ExecWindow;
  onTake: (t: Ticket, accountId: string) => void;
  onClose: (p: OpenPosition, accountId: string) => void;
  onCopy: (t: Ticket) => void;
  onSelect: (sym: string) => void;
}) {
  const { snap, d } = props;
  const fresh = props.groups.filter((g) => g.rows.some((r) => !r.t.taken));
  const done = props.groups.filter((g) => g.rows.length > 0 && g.rows.every((r) => r.t.taken));
  const win = props.win ?? execWindow(props.now);
  const advice = execAdvice(props.now);
  // Kun i sidste time før close: ellers skifter live-signalet for meget til at være et råd
  const soon = win.preClose ? props.soonExits : [];
  const nothing = fresh.length === 0 && props.exits.length === 0 && soon.length === 0;

  return (
    <Panel
      id="sec-orders"
      title="Actions"
      meta={`signals from the close ${day(snap.lastClosed)}`}
     
      className="fill"
      bodyClass="scroll"
    >
      {props.exits.map(({ a, p }) => (
        <div key={p.t.id} className="pa-tk is-act">
          <div className="pa-tk-h">
            <span className="chip solid-amber">{p.status !== "stop" ? "Close" : bare(p) ? "No stop" : "Stop?"}</span>
            <span className="sym">{p.t.symbol}</span>
            <span className="dim">
              {p.t.side > 0 ? "Buy" : "Sell"} {lots(p.t.lots)} lots
            </span>
            <span style={{ flex: 1 }} />
            <span className={tone(p.pnlUsd)}>{signedUsd(p.pnlUsd)}</span>
          </div>
          <div className="pa-tk-b">
            {props.multi && (
              <div className="dim">
                Account <span className="white">{a.name}</span>
              </div>
            )}
            <div className={bare(p) ? "pa-alarm" : "white"}>{whyOf(p)}</div>
            <div className="note">
              {p.status === "stop" && bare(p)
                ? "If the trade is already closed in MT5, register the result here."
                : p.status === "stop"
                ? "The price has been at your stop. Confirm in MT5 and register the result."
                : `Close the position in MT5 at the market price, but not in the rollover hour ${win.closeDk} to ${win.reopenDk} Copenhagen time, when the spread is wide. Then register the result here.`}
            </div>
            {advice && p.status !== "stop" && <div className="note warn">{advice}</div>}
            <div className="pa-tk-f">
              <button className="btn pri" onClick={() => props.onClose(p, a.id)}>
                Register the close
              </button>
            </div>
          </div>
        </div>
      ))}

      {soon.map(({ a, p }) => (
        <div key={`soon-${p.t.id}`} className="pa-tk is-act">
          <div className="pa-tk-h">
            <span className="chip solid-amber">Close before the daily close?</span>
            <span className="sym">{p.t.symbol}</span>
            <span className="dim">
              {p.t.side > 0 ? "Buy" : "Sell"} {lots(p.t.lots)} lots
            </span>
            <span style={{ flex: 1 }} />
            <span className={tone(p.pnlUsd)}>{signedUsd(p.pnlUsd)}</span>
          </div>
          <div className="pa-tk-b">
            {props.multi && (
              <div className="dim">
                Account <span className="white">{a.name}</span>
              </div>
            )}
            <div className={bare(p) ? "pa-alarm" : "white"}>{whyOf(p)}</div>
            <div className="note">
              If you close now, before {win.closeDk} Copenhagen time, you avoid the rollover spread and one night of swap. The model itself closes at the next open, so the price is almost the same. But the signal is only final at the daily close.
            </div>
            <div className="pa-tk-f">
              <button className="btn pri" onClick={() => props.onClose(p, a.id)}>
                Register the close
              </button>
            </div>
          </div>
        </div>
      ))}

      {fresh.map((g) => (
        <TicketCard
          key={g.sym}
          g={g}
          snap={snap}
          account={props.account}
          d={d}
          limits={props.limits}
          activeId={props.activeId}
          multi={props.multi}
          medBars={props.medBars}
          now={props.now}
          onTake={props.onTake}
          onCopy={props.onCopy}
        />
      ))}

      {nothing && (
        <div className="empty">
          <div className="big-idle">Wait</div>
          <div>
            No new orders from the close {day(snap.lastClosed)}.
            <br />
            Nothing to do today.
          </div>
        </div>
      )}

      {done.length > 0 && (
        <div className="note">
          Registered{props.multi ? " on all accounts" : ""}: {done.map((g) => `${g.t.side > 0 ? "buy" : "sell"} ${g.sym}`).join(" · ")}
        </div>
      )}

      <div className="sub-h">Closest to a signal at the next close</div>
      {d.watch.length === 0 ? (
        <div className="dim">No pair has a trend above the threshold right now.</div>
      ) : (
        <div className="pa-watch">
          {d.watch.slice(0, 6).map((w) => (
            <WatchRow key={w.s.sym} w={w} onSelect={props.onSelect} />
          ))}
        </div>
      )}
      <div className="note">
        Signals only appear at the daily close (17:00 New York). The bar is the distance from the price to the limit
        {snap.forming ? " right now" : " at the latest close"}.
      </div>
    </Panel>
  );
}

/** Afstanden fra kursen til grænsen, højst 2 ATR. Jo kortere streg, jo nærmere et signal. */
function WatchRow({ w, onSelect }: { w: WatchItem; onSelect: (s: string) => void }) {
  const f = Math.max(0, Math.min(1, w.distAtr / 2));
  return (
    <>
      <button type="button" onClick={() => onSelect(w.s.sym)}>
        <Side side={w.side} /> {w.s.sym}
      </button>
      <span className="pa-near" title={`${w.side > 0 ? "Buy if the day closes below" : "Sell if the day closes above"} ${px(w.trigger, w.s.digits)}`}>
        <i style={{ width: `${f * 100}%` }} />
      </span>
      <span className={cls("r", w.hot && "white b")}>{w.hot ? "Triggered now" : `${num(Math.max(0, w.distPips), 0)} pips`}</span>
    </>
  );
}

function TicketCard(props: {
  g: TicketGroup;
  snap: Snapshot;
  account: AccountSettings;
  d: Derived;
  limits: LimitSource;
  activeId: string;
  multi: boolean;
  medBars: number;
  now: number;
  onTake: (t: Ticket, accountId: string) => void;
  onCopy: (t: Ticket) => void;
}) {
  const { g, snap, d } = props;
  const t = g.t;
  const s = t.s;
  const long = t.side > 0;
  const own = g.rows.find((r) => r.a.id === props.activeId);
  const full = own?.full ?? false;
  const shut = !!own && waitsFor(own, props.limits) === "limit broken";
  const moved = Math.abs(t.driftR) >= 0.25;
  // Flere signaler end ledige pladser: billigst i R først
  const freeSlots = Math.max(0, props.account.maxOpen - d.slotsUsed);
  const ranked = d.tickets.filter((x) => x.rank > 0);
  const crowded = ranked.length > freeSlots && freeSlots > 0;
  const first = !shut && crowded && t.rank > 0 && t.rank <= freeSlots;
  const later = crowded && t.rank > freeSlots;
  const passReach = isNum(t.passR) && t.passR <= 4;
  // Store nøgletal i parrets to valutaer inden for en typisk handels levetid (5 døgn)
  const news = eventsFor(snap.eco, [s.base, s.quote], props.now, 120).slice(0, 3);
  const newsSoon = news.length > 0 && news[0].t - props.now < 24 * 3600000;
  const hasTarget = props.account.targetPct > 0;
  return (
    <div className="pa-tk">
      <div className="pa-tk-h">
        <span className="sym">
          <Side side={t.side} size={11} label={false} /> {long ? "Buy" : "Sell"}
        </span>
        <span className="sym">{s.sym}</span>
        {first && <span className="chip solid-up">Take this one first</span>}
        <span style={{ flex: 1 }} />
        <span className="dim">signal {day(s.day)}</span>
      </div>
      <div className="pa-tk-b">
        {/* De fem ting, der skal tastes i MT5 — læsbart på 3 sekunder */}
        <div className="pa-cap">Model signal (C1): the edge is small and not proven</div>
        <div className="pa-q" aria-label="Order in MT5">
          <div className="pa-q-c">
            <span className="pa-q-l">Entry</span>
            <span className="pa-q-v">Market</span>
            <span className="pa-q-s">ref {px(t.entryRef, s.digits)}</span>
          </div>
          <div className="pa-q-c">
            <span className="pa-q-l">Stop loss</span>
            <span className="pa-q-v">{px(t.stop, s.digits)}</span>
            <span className="pa-q-s">
              {num(pipsOf(t.gapAdjusted ? t.effDist : t.dist, s), 0)} pips{t.gapAdjusted ? " from the price now" : " · −1 R"}
            </span>
          </div>
          <div className="pa-q-c">
            <span className="pa-q-l">Lots{props.multi ? " · this account" : ""}</span>
            <span className={"pa-q-v"}>{t.sizing.ok ? lots(t.sizing.lots) : "0"}</span>
          </div>
          <div className="pa-q-c">
            <span className="pa-q-l">Risk</span>
            <span className="pa-q-v">{usd(t.sizing.riskUsd)}</span>
            <span className="pa-q-s">budget {usd(d.budget.riskUsd)}</span>
          </div>
        </div>
        <dl className="kv">
          <dt>Take profit</dt>
          <dd>
            close {long ? ">" : "<"} SMA{snap.params.exitLen}{" "}
            <small>
              zone ≈ {px(t.tpZone, s.digits)} ({rMult(t.tpZoneR, 1)})
            </small>
          </dd>
          {hasTarget && (
            <>
              <dt>Pass level</dt>
              <dd className={passReach ? "up" : "dim"}>
                {isNum(t.passPx) ? px(t.passPx, s.digits) : "–"} <small>{isNum(t.passR) ? `${num(t.passR, 1)} R away` : ""}</small>
              </dd>
            </>
          )}
          <dt>Time horizon</dt>
          <dd>
            typically {props.medBars} days <small>· time stop {day(t.timeStopDay)}</small>
          </dd>
          {news.length > 0 && (
            <>
              <dt>Key figures</dt>
              <dd className={newsSoon ? "amber" : undefined} title="Key figures with high impact in the pair's currencies over the next 5 days (Copenhagen time). Type ECO for the whole calendar.">
                {news.map((e) => (
                  <span key={`${e.t}-${e.ccy}-${e.title}`} style={{ display: "block" }}>
                    <span className="b">{e.ccy}</span> {e.title} <small>{day(dkDay(e.t)).slice(0, 3)} {dkTime(e.t)}</small>
                  </span>
                ))}
              </dd>
            </>
          )}
          <dt>Price now</dt>
          <dd className={moved ? "amber" : undefined}>
            {px(t.nowPx, s.digits)} <small>{rMult(t.driftR)} since the signal</small>
          </dd>
          <dt>Edge ({s.sym})</dt>
          <dd>
            <span className={tone(s.bt.expR)}>{rMult(s.bt.expR, 3)}</span>{" "}
            <small>
              · {pct(s.bt.winPct)} won · n={s.bt.n}
            </small>
          </dd>
        </dl>
        {shut && <div className="note pa-alarm">The loss limit is broken on this account. Do not open new trades.</div>}
        {!t.sizing.ok && (
          <div className="note warn">The buffer is too small for the smallest lot ({lots(props.account.lotStep)}). Skip the signal.</div>
        )}
        {t.clash && (
          <div className="note warn">
            Currency rule: you already have an open trade in the same direction in {t.clash}. Two such trades are really one bet with double the risk. Skip it on this account.
          </div>
        )}
        {full && !t.taken && (
          <div className="note warn">
            You already have {d.slotsUsed} open trades (max {props.account.maxOpen}). Skip it on this account.
          </div>
        )}
        {moved && t.driftR < 0 && (
          <div className="note warn">The price has moved against the signal. Your real risk to the stop is now smaller than shown.</div>
        )}
        {t.gapAdjusted && (
          <div className="note warn">
            The price is {rMult(t.driftR, 1)} further from the stop than at the signal (e.g. a weekend gap). The lots are reduced, so the loss at the stop is still {usd(t.sizing.riskUsd, 0)}.
          </div>
        )}
        {later && !t.taken && (
          <div className="note warn">
            There is only room for {freeSlots} trade{freeSlots === 1 ? "" : "s"} on the account, and {ranked[0].s.sym} is the cheapest (lowest cost relative to the stop). Take that one first, and skip this one.
          </div>
        )}
        <div className="pa-tk-f">
          {t.taken ? (
            <span className="white">Taken{props.multi ? " on this account" : ""}</span>
          ) : (
            <button className="btn pri" disabled={shut || !t.sizing.ok} onClick={() => props.onTake(t, props.activeId)}>
              Take the trade
            </button>
          )}
          <button className="btn" onClick={() => props.onCopy(t)}>
            Copy order
          </button>
        </div>
        {props.multi && (
          <div className="pa-lots" aria-label="Lots per account">
            <div className="sub-h">
              Lots per account
            </div>
            {g.rows.map((r) => {
              const w = waitsFor(r, props.limits);
              return (
              <span key={r.a.id} style={{ display: "contents" }}>
                <span className={r.a.id === props.activeId ? "white b" : undefined}>{r.a.name}</span>
                <span className="r b">{r.t.sizing.ok ? lots(r.t.sizing.lots) : "–"}</span>
                <span className="r dim">{r.t.sizing.ok ? usd(r.t.sizing.riskUsd, 0) : "–"}</span>
                {r.t.taken ? (
                  <span className="r">Taken</span>
                ) : w ? (
                  <span className={cls("r", w === "limit broken" ? "pa-alarm" : "white")} title={w.startsWith("wait") ? `Currency rule: same direction in ${r.t.clash} as an open trade` : undefined}>
                    {w}
                  </span>
                ) : (
                  <button className="btn sm" onClick={() => props.onTake(r.t, r.a.id)}>
                    Register
                  </button>
                )}
              </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Åbne positioner ───────────────────────────────────────────────────────
export function PositionsPanel(props: {
  /** Anker til "næste handling"-overblikket (kun i standardvisningen, så id'et ikke dubleres i Launchpad) */
  id?: string;
  d: Derived;
  account: AccountSettings;
  onClose: (p: OpenPosition) => void;
  onManual: () => void;
  onSelect: (sym: string) => void;
}) {
  const { d, account } = props;
  return (
    <Panel
      id={props.id}
      title="Open trades"
      meta={`${d.slotsUsed}/${account.maxOpen} · risk ${usd(d.openRisk)}`}
      right={
        <button className="btn sm" onClick={props.onManual}>
          + Manual
        </button>
      }
      bodyClass="flush scroll"
    >
      {d.open.length === 0 ? (
        <div className="empty">No open trades registered.</div>
      ) : (
        <ul className="pa-pos">
          {d.open.map((p) => {
            const digits = p.s?.digits ?? 5;
            return (
              <li key={p.t.id} title={whyOf(p)}>
                <button type="button" className="pa-pos-p" onClick={() => props.onSelect(p.t.symbol)}>
                  <Side side={p.t.side} /> <b>{p.t.symbol}</b> {lots(p.t.lots)} lots
                </button>
                <span className="r white">{signedUsd(p.pnlUsd)}</span>
                <span className="r">{rMult(p.r, 1)}</span>
                <span className="dim">
                  entry {px(p.t.entry_px, digits)}, {bare(p) ? <b className="pa-alarm">no stop</b> : `stop ${px(p.t.stop_px, digits)}`}
                </span>
                <button type="button" className={cls("btn sm", p.status !== "hold" && "pri")} onClick={() => props.onClose(p)}>
                  {p.status === "hold" ? "Hold · close" : p.status !== "stop" ? "Close now" : bare(p) ? "Close" : "Stop?"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// ── 3 · FTMO-risiko ───────────────────────────────────────────────────────
export function RiskPanel(props: {
  name: string;
  account: AccountSettings;
  d: Derived;
  mc: McResult;
  /** Simuleringens egen horisont i handler og den kant, den regner med (vælges i Monte Carlo) */
  simTrades: number;
  simEdge: "own" | "tv";
  onSettings: () => void;
  onBalance: () => void;
  onPhase: () => void;
}) {
  const { account: a, d, mc } = props;
  const b = d.budget;
  const funded = !(a.targetPct > 0);
  const lo = b.hardFloor;
  const hi = funded ? a.acctSize * 1.1 : b.passLevel;
  const needR = !funded && b.riskUsd > 0 ? b.need / b.riskUsd : NaN;
  const dayLimit = (a.acctSize * a.dayLossPct) / 100;
  // Værste dag i stresstesten: alle åbne + resterende pladser stopper samme dag med 1R ekstra gap
  const freeSlots = Math.max(0, a.maxOpen - d.slotsUsed);
  const worstDay = (d.openRisk + Math.min(freeSlots * b.riskUsd, Math.max(0, b.stressRoom))) * STRESS_STOP_R;
  const pBox = funded ? mc.pDead : mc.pPass;
  const profit = a.balance - a.acctSize;
  return (
    <Panel
      id="sec-risk"
      title="FTMO risk"
      meta={`${props.name} · ${a.phase}${a.accType ? ` · ${a.accType}` : ""}`}
     
      right={
        <button className="btn sm" onClick={props.onSettings}>
          Settings
        </button>
      }
    >
      <button type="button" className="pa-ph" onClick={props.onPhase} title="Change phase (PHASE)" aria-label={`Phase: ${a.phase}. Click to change`}>
        {PHASES.map((p, i) => (
          <span key={p.id} className={cls(p.id === a.phase && "on", PHASES.findIndex((x) => x.id === a.phase) > i && "done")}>
            <b>{i + 1}</b> {p.id}
          </span>
        ))}
      </button>
      {!funded && b.need <= 0 && (
        <div className="note warn">
          The target is reached. Close open trades in MT5, and change to the next phase when FTMO has confirmed.{" "}
          <button className="btn sm" onClick={props.onPhase}>
            Next phase
          </button>
        </div>
      )}
      <Drawing height={78} label={`Balance ${usd(a.balance)}. Floor ${usd(lo, 0)}. ${funded ? `10 percent above the start is ${usd(hi, 0)}` : `Target ${usd(hi, 0)}`}.`}>
        {({ w }) => {
          const x0 = 3;
          const x1 = w - 3;
          const X = (v: number) => x0 + Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * (x1 - x0);
          const half = textWidth(usd(a.balance), 13) / 2;
          return (
            <>
              <Line x1={x0} x2={x1} y1={36} y2={36} kind="hair" />
              <LimitsBar x0={x0} x1={x1} y={36} min={lo} max={hi} floor={lo} dayFloor={null} value={a.balance} atRisk={d.openRisk} target={hi} broken={a.balance <= lo} />
              <Text x={Math.max(half, Math.min(w - half, X(a.balance)))} y={12} size={13} anchor="middle" tone="ink">
                {usd(a.balance)}
              </Text>
              <Line x1={X(a.acctSize)} x2={X(a.acctSize)} y1={48} y2={55} />
              <Text x={0} y={66}>
                {`floor ${usd(lo, 0)}`}
              </Text>
              <Text x={X(a.acctSize)} y={66} anchor="middle" tone="dim">
                start
              </Text>
              <Text x={w} y={66} anchor="end">
                {`${funded ? "+10%" : "target"} ${usd(hi, 0)}`}
              </Text>
            </>
          );
        }}
      </Drawing>
      <div className="rows">
        <span className="k">Balance</span>
        <span className="v">
          <button className="btn sm" onClick={props.onBalance} title="Update after every closed trade">
            <span className="white b">{usd(a.balance)}</span> edit
          </button>
        </span>
        <span className="k">Unrealised (open)</span>
        <span className={cls("v", tone(d.floating))}>{signedUsd(d.floating)}</span>
        <hr />
        <span className="k">Buffer above floor + margin</span>
        <span className={cls("v b", b.cushion > 0 ? "white" : "dn")}>{usd(b.cushion)}</span>
        <span className="k">Risk in open trades</span>
        <span className="v">{usd(d.openRisk)}</span>
        <span className="k">
          Risk per trade{" "}
          <span className="faint">
            ({b.stressCapped ? "stress cap" : b.capped ? `cap ${short(a.capPct * 100)}%` : `${pct(a.kCush * 100)} of the buffer`})
          </span>
        </span>
        <span className="v white b">{usd(b.riskUsd)}</span>
        <hr />
        {funded ? (
          <>
            <span className="k">Profit since the start</span>
            <span className={cls("v", tone(profit))}>{signedUsd(profit)}</span>
          </>
        ) : (
          <>
            <span className="k">To target</span>
            <span className="v">
              {b.need > 0 ? usd(b.need) : "reached"} <span className="dim">{b.need > 0 && isNum(needR) ? `≈ ${num(needR, 1)} R` : ""}</span>
            </span>
          </>
        )}
        <span className="k">Daily loss limit</span>
        <span className="v">
          {usd(dayLimit, 0)}{" "}
          <span className={cls(worstDay >= dayLimit ? "dn" : "dim")} title="If all open trades and free slots are stopped on the same day with a gap of 1 R past the stop">
            stress {usd(worstDay, 0)}/day
          </span>
        </span>
        <span className="k">Open trades</span>
        <span className={cls("v", d.slotsUsed >= a.maxOpen && "white b")}>
          {d.slotsUsed} / {a.maxOpen}
        </span>
      </div>

      <div className="pa-p">
        <div>
          <div>
            {funded ? "Simulated: lose the account" : "Simulated: pass"} · {props.simTrades} trades
          </div>
          <div className="dim">
            {props.simEdge === "tv" ? "With TradingView's edge" : "From the backtest"}, not the server&apos;s number at the top
          </div>
        </div>
        <div className="big">{isNum(pBox) ? pct(pBox * 100, 1) : "–"}</div>
      </div>
      <div className="note">
        In theory the floor cannot be reached, because each trade only risks a share of the buffer. Only gaps and slippage can break it. That is the reason for the safety margin of {usd(a.safetyUsd, 0)}.
      </div>
    </Panel>
  );
}

// ── 4 · Scanner ───────────────────────────────────────────────────────────
function signalCell(s: SymSnap) {
  if (s.sig === 1 || s.sig === -1)
    return (
      <span className="chip solid-up">
        <Side side={s.sig} label={false} /> {s.sig > 0 ? "Buy" : "Sell"}
      </span>
    );
  if (s.sig === 2 || s.sig === -2) return <span className="chip solid-amber">Close {s.sig > 0 ? "buy" : "sell"}</span>;
  if (s.stoppedOut) return <span className="chip">Stopped</span>;
  if (s.pos)
    return (
      <span>
        model <Side side={s.pos} /> day {Math.max(1, s.barsIn)}
      </span>
    );
  return <span className="faint">wait</span>;
}

export function ScannerPanel(props: {
  snap: Snapshot;
  account: AccountSettings;
  d: Derived;
  sel: string;
  onSelect: (sym: string) => void;
}) {
  const { snap, d } = props;
  const thr = snap.params.regimeThr;
  const all = snap.portfolio.all;
  return (
    <Panel
      id="sec-scan"
      title="All numbers"
      meta={`${snap.syms.length} pairs · closed ${day(snap.lastClosed)} · backtest ${dayYear(snap.portfolio.from)} to ${dayYear(snap.portfolio.to)}`}
      className="col-12"
      bodyClass="flush scroll"
    >
      <table className="tbl pa-scan">
        <thead>
          <tr>
            <th>Pair</th>
            <th>Price</th>
            <th>Day</th>
            <th className="l">Trend</th>
            <th className="l" title="Distance to the average in ATR. The shaded field is where a signal can come.">From the average</th>
            <th className="l">Signal</th>
            <th>Limit at the next close</th>
            <th>Distance</th>
            <th>Stop</th>
            <th>Lots · risk</th>
            <th className="l">90 days</th>
            <th>Trades</th>
            <th>Won</th>
            <th>Average R</th>
            <th>Profit factor</th>
          </tr>
        </thead>
        <tbody>
          {snap.syms.map((s) => {
            const reg = s.regime;
            const way = trendOf(reg, thr);
            const next = s.score;
            const armed = s.pos === 0 && isNum(next) ? (next > thr ? 1 : next < -thr ? -1 : 0) : 0;
            const trig = s.pos !== 0 ? s.exitTrig : armed > 0 ? s.longTrig : armed < 0 ? s.shortTrig : null;
            const ref = livePx(s);
            const gapPips = isNum(trig) ? ((s.pos > 0 || armed < 0 ? trig - ref : ref - trig) / s.pip) : null;
            const fresh = s.sig === 1 || s.sig === -1;
            const dist = fresh && s.dist ? s.dist : s.stopDistNext;
            const sz = sizeLots(d.budget.riskUsd, dist, s.usdPerUnit, props.account);
            return (
              <tr key={s.sym} className={s.sym === props.sel ? "sel" : undefined} onClick={() => props.onSelect(s.sym)}>
                <td>
                  <button type="button" className="pa-sym">
                    {s.sym}
                  </button>
                </td>
                <td>
                  {px(ref, s.digits)}
                  {s.live && <span title="The price right now"> •</span>}
                </td>
                <td className={move(s.chgPct)}>{signed(s.chgPct, 2)}%</td>
                <td className="l">
                  <Mini v={reg} range={1} thr={thr} /> <span className={cls("pa-w4", way ? "white" : "dim")}>{way > 0 ? "up" : way < 0 ? "down" : "none"}</span> {signed(reg, 2)}
                </td>
                <td className="l">
                  <Position z={s.z} zIn={snap.params.zIn} field={armed} /> <span className={isNum(s.z) && Math.abs(s.z) >= snap.params.zIn ? "white" : undefined}>{signed(s.z, 2)}</span>
                </td>
                <td className="l">
                  {signalCell(s)}
                  {s.live && s.live.wouldSig !== 0 && s.live.wouldSig !== s.sig && (
                    <span className="white" title="Signal if the day closed at the price now">
                      {" "}
                      now {Math.abs(s.live.wouldSig) === 1 ? <Side side={s.live.wouldSig} /> : "close"}
                    </span>
                  )}
                </td>
                <td>
                  {isNum(trig) ? (
                    <>
                      <span className="dim">{s.pos > 0 ? "close above" : s.pos < 0 ? "close below" : armed > 0 ? "buy below" : "sell above"}</span> {px(trig, s.digits)}
                    </>
                  ) : (
                    <span className="faint">no trend</span>
                  )}
                </td>
                <td className={isNum(gapPips) && gapPips <= 0 ? "white b" : undefined}>
                  {isNum(gapPips) ? (gapPips <= 0 ? "triggered" : `${num(gapPips, 0)} pips`) : "–"}
                </td>
                <td className={s.stop ? undefined : "faint"}>{s.stop ? px(s.stop, s.digits) : "–"}</td>
                <td className={fresh ? "white b" : "dim"}>{sz.ok ? `${fresh ? "" : "≈ "}${lots(sz.lots)} · ${usd(sz.riskUsd, 0)}` : "too small"}</td>
                <td className="l">
                  <Spark data={s.spark} />
                </td>
                <td>{s.bt.n}</td>
                <td>{pct(s.bt.winPct)}</td>
                <td className={tone(s.bt.expR)}>{rMult(s.bt.expR, 3)}</td>
                <td className={isNum(s.bt.pf) && s.bt.pf > 1 ? "white" : "dim"}>{num(s.bt.pf)}</td>
              </tr>
            );
          })}
          <tr className="tot">
            <td>All pairs</td>
            <td colSpan={10} className="l dim">
              {num(all.tradesPerYear, 0)} trades/year · median {all.medBars} days in the trade · largest fall {num(all.maxDdR, 1)} R · t value {num(all.tStat)}
            </td>
            <td>{all.n}</td>
            <td>{pct(all.winPct)}</td>
            <td className={tone(all.expR)}>{rMult(all.expR, 3)}</td>
            <td className={all.pf > 1 ? "white" : undefined}>{num(all.pf)}</td>
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}

/** Stregerne i kursbilledet, tegnet med de samme streger som i billedet selv */
function ChartKey({ mean, exit, z, own }: { mean: number; exit: number; z: number; own: string | null }) {
  const row = (name: string, draw: ReactNode) => (
    <span key={name}>
      <svg width={26} height={12} viewBox="0 0 26 12" aria-hidden>
        {draw}
      </svg>
      {name}
    </span>
  );
  const bar = (c: string) => <rect className={c} x={9.5} y={1.5} width={7} height={9} />;
  return (
    <div className="pa-key" role="note" aria-label="Key to the chart">
      {row(`${mean}-day average`, <Line x1={0} x2={26} y1={6} y2={6} kind="centre" />)}
      {row(`${exit}-day average, where the model exits`, <Path d="M0,6.5H26" className="tg-exit" />)}
      {own && row(own, <Line x1={0} x2={26} y1={6} y2={6} kind="trade" />)}
      {row("limit at the next close", <Line x1={0} x2={26} y1={6} y2={6} kind="dash" />)}
      {row("the model buys or sells", <><SideMark x={7} y={6} side={1} /><SideMark x={19} y={6} side={-1} /></>)}
      {row("the model exits", <circle className="dw-l dw-thin" fill="none" cx={13} cy={6} r={3} />)}
      <span>Bars below: distance to the average, limit {num(z, 1)} ATR</span>
      {row("in an uptrend", bar("tg-z-up"))}
      {row("in a downtrend", bar("tg-z-dn"))}
      {row("no trend", bar("tg-z-no"))}
    </div>
  );
}

// ── 2 · Chart ─────────────────────────────────────────────────────────────
export function ChartPanel(props: { snap: Snapshot; sel: string; onSelect: (sym: string) => void; d: Derived; id?: string | null }) {
  const { snap } = props;
  const s = snap.syms.find((x) => x.sym === props.sel) ?? snap.syms[0];
  if (!s) return <Panel title="Prices">No data.</Panel>;
  const thr = snap.params.regimeThr;
  const mine = props.d.open.find((p) => p.t.symbol === s.sym);
  const own = mine ? { entry: mine.t.entry_px, stop: mine.t.stop_px, side: mine.t.side } : null;
  const reg = s.regime;
  return (
    <Panel id={props.id === null ? undefined : (props.id ?? "sec-chart")} title="Prices" meta={`${s.sym} · days, closed at 17:00 New York`} className="fill" bodyClass="flush">
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div className="pa-tabs" role="tablist">
          {snap.syms.map((x) => (
            <button key={x.sym} role="tab" aria-selected={x.sym === s.sym} className={cls("tab", x.sym === s.sym && "on")} onClick={() => props.onSelect(x.sym)}>
              {x.sym}
              {(Math.abs(x.sig) === 1 || x.pos !== 0) && <Side side={Math.abs(x.sig) === 1 ? x.sig : x.pos} size={7} />}
            </button>
          ))}
        </div>
        <div className="pa-info">
          <span>
            <b>{px(livePx(s), s.digits)}</b> <span className={move(s.chgPct)}>{signed(s.chgPct, 2)}%</span>
          </span>
          <span className="dim">
            ATR{snap.params.atrLen} <b>{num(pipsOf(s.atr, s), 0)} pips</b>
          </span>
          <span className="dim">
            Trend <b className={isNum(reg) && reg > thr ? "mv-up" : isNum(reg) && reg < -thr ? "mv-dn" : undefined}>{signed(reg, 2)}</b>
          </span>
          <span className="dim">
            From the average <b>{signed(s.z, 2)}</b>
          </span>
          <span className="dim">
            Stop at a signal <b>{num(pipsOf(s.stopDistNext, s), 0)} pips</b>
          </span>
          <span className="dim">
            Model <b>{s.pos > 0 ? "buy" : s.pos < 0 ? "sell" : "out"}</b>
          </span>
        </div>
        <div className="pa-chart">
          <PriceChart key={`${s.sym}-${snap.asof}`} s={s} params={snap.params} own={own} />
        </div>
        <ChartKey mean={snap.params.meanLen} exit={snap.params.exitLen} z={snap.params.zIn} own={mine ? (bare(mine) ? "your entry" : "your entry and stop") : null} />
      </div>
    </Panel>
  );
}

// ── 5 · Monte Carlo ───────────────────────────────────────────────────────
export function MonteCarloPanel(props: {
  mc: McResult;
  account: AccountSettings;
  funded: boolean;
  tradesPerYear: number;
  years: number;
  setYears: (y: number) => void;
  edge: "own" | "tv";
  setEdge: (e: "own" | "tv") => void;
  ownExpR: number;
  /** Åbner PASS-skærmen (pass-chance mod usikkerheden i edge + Kelly) */
  onSens?: () => void;
}) {
  const { mc } = props;
  const sorted = useMemo(() => [...mc.finals].sort((x, y) => x - y), [mc]);
  const medFinal = sorted.length ? sorted[Math.floor(sorted.length / 2)] : NaN;
  const above = sorted.length ? sorted.filter((f) => f >= props.account.acctSize).length / sorted.length : NaN;
  const stat = (l: string, v: string) => (
    <div className="stat">
      <div className="l">{l}</div>
      <div className="v">{v}</div>
    </div>
  );
  return (
    <Panel
      id="sec-mc"
      title={props.funded ? "Simulated: can the account survive?" : "Simulated: pass or lose"}
      meta="Monte Carlo, block bootstrap, CPPI"
      className="col-5"
      bodyClass="flush"
      right={
        <>
          <span className="seg" role="group" aria-label="Edge assumption" title="The expected R per trade the simulation is based on">
            <button className={props.edge === "own" ? "on" : undefined} onClick={() => props.setEdge("own")}>
              Own data {signed(props.ownExpR, 3)} R
            </button>
            <button className={props.edge === "tv" ? "on" : undefined} onClick={() => props.setEdge("tv")}>
              TV {signed(TV_REFERENCE.expR, 3)} R
            </button>
          </span>
          <span className="seg" role="group" aria-label="Horizon">
            {[1, 2, 5].map((y) => (
              <button key={y} className={props.years === y ? "on" : undefined} onClick={() => props.setYears(y)}>
                {y} {y === 1 ? "year" : "years"}
              </button>
            ))}
          </span>
          {props.onSens && (
            <button className="btn sm" onClick={props.onSens} title="PASS: how much does the chance to pass depend on the uncertainty in the edge? (+ Kelly reference)">
              Sensitivity
            </button>
          )}
        </>
      }
    >
      <div className="pa-mc">
        <FanChart mc={mc} balance={props.account.balance} tradesPerYear={props.tradesPerYear} />
        <div className="stat-row">
          {props.funded ? (
            <>
              {stat("Account lost", isNum(mc.pDead) ? pct(mc.pDead * 100, 1) : "–")}
              {stat("In profit at the end", isNum(above) ? pct(above * 100, 1) : "–")}
              {stat("Still active", isNum(mc.pOpen) ? pct(mc.pOpen * 100, 1) : "–")}
              {stat("Median final balance", usd(medFinal, 0))}
              {stat("Average final balance", usd(mc.meanFinal, 0))}
            </>
          ) : (
            <>
              {stat("Passed", isNum(mc.pPass) ? pct(mc.pPass * 100, 1) : "–")}
              {stat("Buffer lost", isNum(mc.pDead) ? pct(mc.pDead * 100, 1) : "–")}
              {stat("Still running", isNum(mc.pOpen) ? pct(mc.pOpen * 100, 1) : "–")}
              {stat("Median time to pass", isNum(mc.medYearsToPass) ? `${num(mc.medYearsToPass, 1)} years` : "–")}
              {stat("Average final balance", usd(mc.meanFinal, 0))}
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

// ── 6 · Backtest ──────────────────────────────────────────────────────────
function PerfRow({ name, s }: { name: string; s: PerfStats }) {
  return (
    <tr>
      <td>{name}</td>
      <td>{s.n}</td>
      <td>{pct(s.winPct)}</td>
      <td className={tone(s.expR)}>{rMult(s.expR, 3)}</td>
      <td className={isNum(s.pf) && s.pf > 1 ? "white" : "dim"}>{num(s.pf)}</td>
      <td className={tone(s.sumR)}>{rMult(s.sumR, 1)}</td>
      <td>{num(s.tStat)}</td>
    </tr>
  );
}

export function EquityPanel({ snap }: { snap: Snapshot }) {
  const p = snap.portfolio;
  const sig = Math.abs(p.all.tStat) >= 2;
  return (
    <Panel id="sec-bt" title="Backtest in R" meta={`${p.all.n} trades · cost per pair + swap 0.5 pip/night + stop slippage`} className="col-4" bodyClass="flush">
      <div className="pa-draw">
        <EquityChart eq={p.eq} />
        <YearBars rows={p.yearly} />
      </div>
      <table className="tbl static">
        <thead>
          <tr>
            <th>Period</th>
            <th>Trades</th>
            <th>Won</th>
            <th>Average R</th>
            <th title="Profit factor">PF</th>
            <th>Total R</th>
            <th title="t value. Above 2 is reliably different from zero">t</th>
          </tr>
        </thead>
        <tbody>
          <PerfRow name="The whole period" s={p.all} />
          <PerfRow name="Before 2020" s={p.pre2020} />
          <PerfRow name="From 2020" s={p.post2020} />
          <PerfRow name="Last 12 months" s={p.last12m} />
          <PerfRow name="Buy" s={p.long} />
          <PerfRow name="Sell" s={p.short} />
          <tr className="tot">
            <td title={`Your TradingView scanner (OANDA), read ${dayYear(TV_REFERENCE.asOf)}`}>TradingView from {TV_REFERENCE.from}</td>
            <td>{TV_REFERENCE.n}</td>
            <td>{pct(TV_REFERENCE.winPct)}</td>
            <td className="up">{rMult(TV_REFERENCE.expR, 3)}</td>
            <td className="up">{num(TV_REFERENCE.pf)}</td>
            <td className="up">{rMult(TV_REFERENCE.n * TV_REFERENCE.expR, 1)}</td>
            <td className="dim">–</td>
          </tr>
        </tbody>
      </table>
      <div className="note">
        <span className="white">
          {sig
            ? "The edge is statistically significant on the terminal's own data (|t| ≥ 2)."
            : `On the terminal's own data the edge cannot be told apart from zero (t = ${num(p.all.tStat)}; needs |t| ≥ 2).`}
        </span>{" "}
        TradingView&apos;s longer history shows {rMult(TV_REFERENCE.expR, 3)}. The difference is within the statistical uncertainty (about ±0.02 R per trade). The true edge is probably small and positive.
      </div>
    </Panel>
  );
}

export function DistPanel({ snap }: { snap: Snapshot }) {
  const p = snap.portfolio;
  const label: Record<string, string> = { mean: `Back at the ${snap.params.exitLen}-day average`, time: "Time stop", stop: "Stop" };
  return (
    <Panel title="Result per trade" meta="filled is plus, hollow is minus" className="col-3">
      <RHist bins={p.hist} mean={p.all.expR} />
      <div className="rows">
        <span className="k">Average winner / loser</span>
        <span className="v">
          <span className="up">{rMult(p.all.avgWinR)}</span> / <span className="dn">{rMult(p.all.avgLossR)}</span>
        </span>
        <span className="k">Longest losing streak</span>
        <span className="v">{p.all.longestLosing} trades</span>
        <span className="k">Largest fall</span>
        <span className="v">{num(p.all.maxDdR, 1)} R</span>
      </div>
      <div className="sub-h">Why the trade ended</div>
      <div className="rows">
        {p.reasons.map((r) => (
          <span key={r.reason} style={{ display: "contents" }}>
            <span className="k">
              {label[r.reason]} <span className="faint">({pct(p.all.n ? (100 * r.n) / p.all.n : NaN)})</span>
            </span>
            <span className={cls("v", tone(r.expR))}>{rMult(r.expR)}</span>
          </span>
        ))}
      </div>
      <div className="sub-h">Days in the trade</div>
      <HoldBars hold={p.hold} />
    </Panel>
  );
}

/** Årsager, som modellen selv har skrevet dem */
const EXIT: Record<string, string> = { mean: "at the average", time: "time stop", stop: "stop" };

// ── 7 · Journal ───────────────────────────────────────────────────────────
export function JournalPanel(props: { d: Derived; balances: BalancePoint[]; digitsOf: (sym: string) => number; onDelete: (t: TradeRow) => void }) {
  const closed = props.d.closed;
  const total = closed.reduce((s, t) => s + (t.pnl_usd ?? 0), 0);
  const wins = closed.filter((t) => (t.pnl_usd ?? 0) > 0).length;
  const rs = closed.map((t) => t.r_mult).filter(isNum);
  const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : NaN;
  const bal = props.balances.map((b) => b.balance);
  return (
    <Panel
      id="sec-jrnl"
      title="Journal"
      meta={closed.length ? `${closed.length} closed · ${signedUsd(total)} · ${pct((100 * wins) / closed.length)} won · average ${rMult(avgR)}` : "your real trades"}
     
      className="col-4"
      bodyClass="flush scroll"
      right={bal.length > 1 ? <Spark data={bal} w={70} h={14} color="var(--white)" /> : undefined}
    >
      {closed.length === 0 ? (
        <div className="empty">
          No closed trades yet.
          <div className="note">When you register a close, the balance, and so the lots on the next signal, is updated automatically.</div>
        </div>
      ) : (
        <table className="tbl static">
          <thead>
            <tr>
              <th>Closed</th>
              <th className="l">Pair</th>
              <th>Lots</th>
              <th>Entry</th>
              <th>Exit</th>
              <th>Result</th>
              <th className="l pa-r">R</th>
              <th className="l">Reason</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {closed.map((t) => (
              <tr key={t.id}>
                <td>{t.closed_at ? stamp(Date.parse(t.closed_at)) : "–"}</td>
                <td className="l">
                  <Side side={t.side} /> <span className="white">{t.symbol}</span>
                </td>
                <td>{lots(t.lots)}</td>
                <td>{px(t.entry_px, props.digitsOf(t.symbol))}</td>
                <td>{px(t.exit_px, props.digitsOf(t.symbol))}</td>
                <td className={tone(t.pnl_usd)}>{signedUsd(t.pnl_usd)}</td>
                <td className="l pa-r">
                  <Mini v={t.r_mult} range={3} w={96} /> <span className={tone(t.r_mult)}>{rMult(t.r_mult)}</span>
                </td>
                <td className="l dim">{EXIT[t.exit_reason ?? ""] ?? exitReason(t.exit_reason)}</td>
                <td>
                  <button type="button" className="pa-del" title="Delete the row (does not change the balance)" onClick={() => props.onDelete(t)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

// ── Log, korrelation, valutastyrke ────────────────────────────────────────
export function LogPanel({ snap }: { snap: Snapshot }) {
  return (
    <Panel title="The model's latest trades" className="col-3" bodyClass="scroll">
      <div className="pa-log">
        {snap.events.map((e, i) => {
          const d = snap.syms.find((s) => s.sym === e.sym)?.digits ?? 5;
          const side = e.type === "BUY" ? 1 : e.type === "SELL" ? -1 : 0;
          return (
            <div key={i}>
              <span className="dim">{day(e.d, false)}</span>
              <span className="white">{e.sym}</span>
              <span>
                {side !== 0 && <Side side={side} size={8} label={false} />} {side > 0 ? "Buy" : side < 0 ? "Sell" : e.type === "STOP" ? "Stop" : "Close"}
              </span>
              <span className="r">{px(e.px, d)}</span>
              <span className={cls("r", isNum(e.r) && tone(e.r))}>{isNum(e.r) ? rMult(e.r) : ""}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** Alle par mod alle. Fyldt felt følges ad, hult felt går modsat, og siden er styrken. Tallene står i CORR. */
export function CorrPanel({ snap, onSelect, onOpen, id }: { snap: Snapshot; onSelect: (s: string) => void; onOpen?: () => void; id?: string }) {
  const { syms, m } = snap.corr;
  const top = useMemo(() => {
    const list: { a: string; b: string; v: number }[] = [];
    for (let i = 0; i < syms.length; i++) for (let j = i + 1; j < syms.length; j++) if (isNum(m[i]?.[j])) list.push({ a: syms[i], b: syms[j], v: m[i][j] });
    return list.sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 10);
  }, [syms, m]);
  return (
    <Panel
      id={id}
      title="Correlation"
      meta="60 days"
      className="col-3"
      right={
        onOpen && (
          <button type="button" className="btn sm" onClick={onOpen}>
            CORR
          </button>
        )
      }
    >
      {m.length === 0 ? (
        <div className="dim">No data.</div>
      ) : (
        <>
          <CorrTriangle syms={syms} m={m} />
          <h4 className="sub-h">Strongest links</h4>
          <div className="cp-top" role="list">
            {top.map((x) => (
              <div key={`${x.a}-${x.b}`} role="listitem">
                <button type="button" onClick={() => onSelect(x.a)} title={`Choose ${x.a}`}>
                  {x.a} · {x.b}
                </button>
                <i className={cls(x.v < 0 && "is-hollow")} style={{ width: `${Math.abs(x.v) * 100}%` }} />
                <b>{signed(x.v, 2)}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="note">
        High correlation = the same bet. The currency rule stops two trades in the same direction in the same currency. Also check the list before you take two trades in pairs that move closely together.
      </div>
    </Panel>
  );
}

/** Nederste halvdel af tabellen: to par mødes kun ét sted */
function CorrTriangle({ syms, m }: { syms: string[]; m: number[][] }) {
  const n = syms.length;
  return (
    <Drawing label={`Correlation between ${n} pairs. A filled square moves together, a hollow one moves opposite.`} className="cp-tri">
      {({ w }) => {
        const c = Math.min(26, (w - 48) / Math.max(1, n - 1));
        return (
          <>
            {syms.map((a, i) => (
              <g key={a}>
                {i > 0 && (
                  <>
                    <Text x={0} y={(i - 0.5) * c}>
                      {a}
                    </Text>
                    <Line x1={48} x2={48 + i * c} y1={i * c} y2={i * c} kind="hair" />
                  </>
                )}
                {i < n - 1 && (
                  <text className="dw-t is-dim" transform={`translate(${48 + (i + 0.5) * c},${(n - 1) * c + 6}) rotate(90)`} fontSize={12} dominantBaseline="central">
                    {a}
                  </text>
                )}
                {syms.slice(0, i).map((b, j) => {
                  const v = m[i]?.[j];
                  if (!isNum(v)) return null;
                  const q = Math.sqrt(Math.min(1, Math.abs(v))) * (c - 4);
                  return (
                    <rect key={b} className={cls("cp-sq", v < 0 && "is-hollow")} x={48 + (j + 0.5) * c - q / 2} y={(i - 0.5) * c - q / 2} width={q} height={q}>
                      <title>{`${a} and ${b}: ${signed(v, 2)}`}</title>
                    </rect>
                  );
                })}
              </g>
            ))}
          </>
        );
      }}
    </Drawing>
  );
}

export function StrengthPanel({ snap }: { snap: Snapshot }) {
  return (
    <Panel title="Currency strength" className="col-3">
      <div className="pa-vec">
        <Vectors rows={snap.strength} format={(v) => signed(v, 2)} label="Currency strength" />
      </div>
      <div className="note">Average trend score for each currency across the pairs it is part of.</div>
    </Panel>
  );
}

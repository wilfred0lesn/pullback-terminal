"use client";

import dynamic from "next/dynamic";
import { useMemo, type ReactNode } from "react";
import { PHASES, STRESS_STOP_R, TV_REFERENCE, type AccountSettings } from "@/lib/config";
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
import { EquityChart, FanChart, HoldBars, RHist, Spark, YearBars } from "./charts";

const PriceChart = dynamic(() => import("./PriceChart"), { ssr: false });

// ── Fælles ────────────────────────────────────────────────────────────────
export function Panel(props: {
  id?: string;
  title: string;
  meta?: ReactNode;
  right?: ReactNode;
  fk?: string;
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
        {props.fk && <span className="k">{props.fk}</span>}
      </header>
      <div className={cls("panel-b", props.bodyClass)}>{props.children}</div>
    </section>
  );
}

/** Måler centreret om nul. `range` er udslaget til hver side, `thr` tegner tærskler. */
function Meter({ v, range, thr, color }: { v: number | null; range: number; thr?: number; color: string }) {
  if (!isNum(v)) return <span className="meter" />;
  const f = Math.max(-1, Math.min(1, v / range));
  const left = f >= 0 ? 50 : 50 + f * 50;
  return (
    <span className="meter" aria-hidden>
      {thr !== undefined && (
        <>
          <i className="thr" style={{ left: `${50 + (thr / range) * 50}%` }} />
          <i className="thr" style={{ left: `${50 - (thr / range) * 50}%` }} />
        </>
      )}
      <i style={{ left: `${left}%`, width: `${Math.abs(f) * 50}%`, background: color }} />
      <i className="mid" />
    </span>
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
      title="HANDLINGER"
      meta={`signaler fra close ${day(snap.lastClosed)}`}
      fk="1"
      className="fill"
      bodyClass="scroll"
    >
      {props.exits.map(({ a, p }) => (
        <div key={p.t.id} className="ticket exit">
          <div className="ticket-h">
            <span className="chip solid-amber">{p.status === "stop" ? "STOP?" : "✕ LUK"}</span>
            <span className="sym">{p.t.symbol}</span>
            <span className="dim">
              {p.t.side > 0 ? "LONG" : "SHORT"} {lots(p.t.lots)}
            </span>
            <span style={{ flex: 1 }} />
            <span className={tone(p.pnlUsd)}>{signedUsd(p.pnlUsd)}</span>
          </div>
          <div className="ticket-b">
            {props.multi && (
              <div className="dim" style={{ marginBottom: 3 }}>
                KONTO <span className="white">{a.name}</span>
              </div>
            )}
            <div className="amber">{p.why}</div>
            <div className="note">
              {p.status === "stop"
                ? "Kursen har været ved dit stop. Bekræft i MT5 og registrér resultatet."
                : `Luk positionen i MT5 ved markedspris — ikke i rollover-timen kl. ${win.closeDk}–${win.reopenDk} dansk tid, hvor spreadet er bredt. Registrér derefter resultatet her.`}
            </div>
            {advice && p.status !== "stop" && <div className="note warn">{advice}</div>}
            <div className="ticket-f">
              <button className="btn pri" onClick={() => props.onClose(p, a.id)}>
                REGISTRÉR LUKNING
              </button>
            </div>
          </div>
        </div>
      ))}

      {soon.map(({ a, p }) => (
        <div key={`soon-${p.t.id}`} className="ticket exit">
          <div className="ticket-h">
            <span className="chip solid-amber">LUK FØR CLOSE?</span>
            <span className="sym">{p.t.symbol}</span>
            <span className="dim">
              {p.t.side > 0 ? "LONG" : "SHORT"} {lots(p.t.lots)}
            </span>
            <span style={{ flex: 1 }} />
            <span className={tone(p.pnlUsd)}>{signedUsd(p.pnlUsd)}</span>
          </div>
          <div className="ticket-b">
            {props.multi && (
              <div className="dim" style={{ marginBottom: 3 }}>
                KONTO <span className="white">{a.name}</span>
              </div>
            )}
            <div className="amber">{p.why}</div>
            <div className="note">
              Lukker du nu, før kl. {win.closeDk} dansk tid, undgår du rollover-spreadet og en nats swap. Modellen lukker selv ved næste
              åbning, så kursen er næsten den samme — men signalet er først endeligt ved close.
            </div>
            <div className="ticket-f">
              <button className="btn pri" onClick={() => props.onClose(p, a.id)}>
                REGISTRÉR LUKNING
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
          <div className="big-idle">AFVENT</div>
          <div style={{ marginTop: 6 }}>
            Ingen nye ordrer fra close {day(snap.lastClosed)}.
            <br />
            Der skal ikke gøres noget i dag.
          </div>
        </div>
      )}

      {done.length > 0 && (
        <div className="note">
          Registreret{props.multi ? " på alle konti" : ""}: {done.map((g) => `${g.t.side > 0 ? "▲" : "▼"} ${g.sym}`).join(" · ")}
        </div>
      )}

      <div className="sub-h">TÆTTEST PÅ SIGNAL VED NÆSTE CLOSE</div>
      {d.watch.length === 0 ? (
        <div className="dim">Ingen par har trend over tærsklen lige nu.</div>
      ) : (
        <div className="watch">
          {d.watch.slice(0, 6).map((w) => (
            <WatchRow key={w.s.sym} w={w} onSelect={props.onSelect} />
          ))}
        </div>
      )}
      <div className="note">
        Signaler opstår kun ved daglig close (17:00 New York). Bjælken viser, hvor tæt kursen er på trigger-niveauet
        {snap.forming ? " lige nu" : " ved seneste close"}.
      </div>
    </Panel>
  );
}

function WatchRow({ w, onSelect }: { w: WatchItem; onSelect: (s: string) => void }) {
  // 0 ATR væk = fuld bjælke, ≥ 2 ATR væk = tom
  const fillPct = Math.max(0, Math.min(100, (1 - w.distAtr / 2) * 100));
  const col = w.side > 0 ? "var(--long)" : "var(--short)";
  return (
    <>
      <button className="btn sm" style={{ borderColor: "transparent", padding: 0, textAlign: "left" }} onClick={() => onSelect(w.s.sym)}>
        <span className={w.side > 0 ? "mv-up" : "mv-dn"}>{w.side > 0 ? "▲" : "▼"}</span> <span className="white">{w.s.sym}</span>
      </button>
      <div className="prox" title={`${w.side > 0 ? "køb hvis close <" : "sælg hvis close >"} ${px(w.trigger, w.s.digits)}`}>
        <i style={{ width: `${fillPct}%`, background: col, opacity: w.hot ? 1 : 0.6 }} />
      </div>
      <span className={cls("r", w.hot ? "amber b" : "dim")}>{w.hot ? "UDLØST NU" : `${num(Math.max(0, w.distPips), 0)} pips`}</span>
    </>
  );
}

function TicketCard(props: {
  g: TicketGroup;
  snap: Snapshot;
  account: AccountSettings;
  d: Derived;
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
  const moved = Math.abs(t.driftR) >= 0.25;
  // Flere signaler end ledige pladser: billigst i R først
  const freeSlots = Math.max(0, props.account.maxOpen - d.slotsUsed);
  const ranked = d.tickets.filter((x) => x.rank > 0);
  const crowded = ranked.length > freeSlots && freeSlots > 0;
  const first = crowded && t.rank > 0 && t.rank <= freeSlots;
  const later = crowded && t.rank > freeSlots;
  const passReach = isNum(t.passR) && t.passR <= 4;
  // Store nøgletal i parrets to valutaer inden for en typisk handels levetid (5 døgn)
  const news = eventsFor(snap.eco, [s.base, s.quote], props.now, 120).slice(0, 3);
  const newsSoon = news.length > 0 && news[0].t - props.now < 24 * 3600000;
  const hasTarget = props.account.targetPct > 0;
  return (
    <div className={cls("ticket", long ? "long" : "short")}>
      <div className="ticket-h">
        <span className={cls("tq-dir", long ? "mv-up" : "mv-dn")}>{long ? "▲ KØB" : "▼ SÆLG"}</span>
        <span className="sym">{s.sym}</span>
        {first && <span className="chip up">TAG DENNE FØRST</span>}
        <span style={{ flex: 1 }} />
        <span className="dim">signal {day(s.day)}</span>
      </div>
      <div className="ticket-b">
        {/* De fem ting, der skal tastes i MT5 — læsbart på 3 sekunder */}
        <div className="tq-cap">Modelsignal (C1) – edge lille og ikke bevist</div>
        <div className="tq" aria-label="Ordre i MT5">
          <div className="tq-c">
            <span className="tq-l">ENTRY</span>
            <span className="tq-v">MARKED</span>
            <span className="tq-s">ref {px(t.entryRef, s.digits)}</span>
          </div>
          <div className="tq-c">
            <span className="tq-l">STOP LOSS</span>
            <span className="tq-v dn">{px(t.stop, s.digits)}</span>
            <span className="tq-s">
              {num(pipsOf(t.gapAdjusted ? t.effDist : t.dist, s), 0)} pips{t.gapAdjusted ? " fra kursen nu" : " · −1R"}
            </span>
          </div>
          <div className="tq-c tq-hi">
            <span className="tq-l">LOTS{props.multi ? " · DENNE KONTO" : ""}</span>
            <span className={cls("tq-v big", !t.sizing.ok && "dn")}>{t.sizing.ok ? lots(t.sizing.lots) : "0.00"}</span>
          </div>
          <div className="tq-c tq-hi">
            <span className="tq-l">RISIKO</span>
            <span className="tq-v big amber">{usd(t.sizing.riskUsd)}</span>
            <span className="tq-s">budget {usd(d.budget.riskUsd)}</span>
          </div>
        </div>
        <dl className="kv">
          <dt>TAKE PROFIT</dt>
          <dd>
            close {long ? ">" : "<"} SMA{snap.params.exitLen}{" "}
            <small>
              zone ≈ {px(t.tpZone, s.digits)} ({rMult(t.tpZoneR, 1)})
            </small>
          </dd>
          {hasTarget && (
            <>
              <dt>PASS-NIVEAU</dt>
              <dd className={passReach ? "up" : "dim"}>
                {isNum(t.passPx) ? px(t.passPx, s.digits) : "–"} <small>{isNum(t.passR) ? `${num(t.passR, 1)}R væk` : ""}</small>
              </dd>
            </>
          )}
          <dt>TIDSHORISONT</dt>
          <dd>
            typisk {props.medBars} dage <small>· tidsstop {day(t.timeStopDay)}</small>
          </dd>
          {news.length > 0 && (
            <>
              <dt>NØGLETAL</dt>
              <dd className={newsSoon ? "amber" : undefined} title="Nøgletal med høj betydning i parrets valutaer de næste 5 døgn (dansk tid). Skriv ECO for hele kalenderen.">
                {news.map((e) => (
                  <span key={`${e.t}-${e.ccy}-${e.title}`} style={{ display: "block" }}>
                    <span className="b">{e.ccy}</span> {e.title} <small>{day(dkDay(e.t)).slice(0, 3)} {dkTime(e.t)}</small>
                  </span>
                ))}
              </dd>
            </>
          )}
          <dt>KURS NU</dt>
          <dd className={moved ? "amber" : undefined}>
            {px(t.nowPx, s.digits)} <small>{rMult(t.driftR)} siden signal</small>
          </dd>
          <dt>EDGE ({s.sym})</dt>
          <dd>
            <span className={tone(s.bt.expR)}>{rMult(s.bt.expR, 3)}</span>{" "}
            <small>
              · {pct(s.bt.winPct)} win · n={s.bt.n}
            </small>
          </dd>
        </dl>
        {!t.sizing.ok && (
          <div className="note warn">Bufferen er for lille til mindste lot ({lots(props.account.lotStep)}). Spring signalet over.</div>
        )}
        {t.clash && (
          <div className="note warn">
            Valutaregel: du har allerede en åben handel med samme retning i {t.clash}. To sådanne handler er reelt ét væddemål med dobbelt
            risiko — spring over på denne konto.
          </div>
        )}
        {full && !t.taken && (
          <div className="note warn">
            Du har allerede {d.slotsUsed} åbne handler (maks {props.account.maxOpen}). Spring over på denne konto.
          </div>
        )}
        {moved && t.driftR < 0 && (
          <div className="note warn">Kursen er gået imod signalet. Din reelle risiko til stop er nu mindre end vist.</div>
        )}
        {t.gapAdjusted && (
          <div className="note warn">
            Kursen ligger {rMult(t.driftR, 1)} længere fra stoppet end ved signalet (fx weekend-gap). Lots er sat ned, så tabet ved stop
            stadig er {usd(t.sizing.riskUsd, 0)}.
          </div>
        )}
        {later && !t.taken && (
          <div className="note warn">
            Der er kun plads til {freeSlots} handel{freeSlots === 1 ? "" : "er"} på kontoen, og {ranked[0].s.sym} er billigst (lavest
            omkostning i forhold til stoppet). Tag den først, og spring denne over.
          </div>
        )}
        <div className="ticket-f">
          {t.taken ? (
            <span className="chip up">✓ TAGET{props.multi ? " PÅ DENNE KONTO" : ""}</span>
          ) : (
            <button className="btn pri" disabled={!t.sizing.ok} onClick={() => props.onTake(t, props.activeId)}>
              REGISTRÉR SOM TAGET
            </button>
          )}
          <button className="btn" onClick={() => props.onCopy(t)}>
            KOPIÉR ORDRE
          </button>
        </div>
        {props.multi && (
          <div className="acct-lots" aria-label="Lots pr. konto">
            <div className="sub-h" style={{ gridColumn: "1 / -1", margin: "8px 0 2px" }}>
              LOTS PR. KONTO
            </div>
            {g.rows.map((r) => (
              <span key={r.a.id} style={{ display: "contents" }}>
                <span className={r.a.id === props.activeId ? "amber" : "white"}>{r.a.name}</span>
                <span className="r b">{r.t.sizing.ok ? lots(r.t.sizing.lots) : "–"}</span>
                <span className="r dim">{r.t.sizing.ok ? usd(r.t.sizing.riskUsd, 0) : "for lille"}</span>
                {r.t.taken ? (
                  <span className="r up">✓ TAGET</span>
                ) : r.full ? (
                  <span className="r amber">FULD</span>
                ) : r.t.clash ? (
                  <span className="r amber" title={`Valutaregel: samme retning i ${r.t.clash} som en åben handel`}>
                    {r.t.clash}-KONFLIKT
                  </span>
                ) : (
                  <button className="btn sm" disabled={!r.t.sizing.ok} onClick={() => props.onTake(r.t, r.a.id)}>
                    REGISTRÉR
                  </button>
                )}
              </span>
            ))}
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
      title="ÅBNE POSITIONER"
      meta={`${d.slotsUsed}/${account.maxOpen} · risiko ${usd(d.openRisk)}`}
      right={
        <button className="btn sm" onClick={props.onManual}>
          + MANUEL
        </button>
      }
      bodyClass="flush scroll"
    >
      {d.open.length === 0 ? (
        <div className="empty" style={{ padding: 12 }}>
          Ingen åbne positioner registreret.
        </div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>PAR</th>
              <th>LOTS</th>
              <th>ENTRY</th>
              <th>STOP</th>
              <th>P/L</th>
              <th>MODEL</th>
            </tr>
          </thead>
          <tbody>
            {d.open.map((p) => (
              <tr key={p.t.id} onClick={() => props.onSelect(p.t.symbol)} title={p.why}>
                <td>
                  <span className={p.t.side > 0 ? "mv-up" : "mv-dn"}>{p.t.side > 0 ? "▲" : "▼"}</span> <span className="white">{p.t.symbol}</span>
                </td>
                <td>{lots(p.t.lots)}</td>
                <td>{px(p.t.entry_px, p.s?.digits ?? 5)}</td>
                <td className="dn">{px(p.t.stop_px, p.s?.digits ?? 5)}</td>
                <td className={tone(p.pnlUsd)}>
                  {signedUsd(p.pnlUsd)} <span className="dim">{rMult(p.r, 1)}</span>
                </td>
                <td>
                  <button
                    className={cls("btn sm", p.status !== "hold" && "pri")}
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onClose(p);
                    }}
                  >
                    {p.status === "hold" ? "HOLD · LUK" : p.status === "stop" ? "STOP?" : "LUK NU"}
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
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  const needR = !funded && b.riskUsd > 0 ? b.need / b.riskUsd : NaN;
  const dayLimit = (a.acctSize * a.dayLossPct) / 100;
  // Værste dag i stresstesten: alle åbne + resterende pladser stopper samme dag med 1R ekstra gap
  const freeSlots = Math.max(0, a.maxOpen - d.slotsUsed);
  const worstDay = (d.openRisk + Math.min(freeSlots * b.riskUsd, Math.max(0, b.stressRoom))) * STRESS_STOP_R;
  const pBox = funded ? mc.pDead : mc.pPass;
  // Sandsynligheder vises altid neutralt (cyan) — aldrig grøn/rød, uanset værdien
  const profit = a.balance - a.acctSize;
  return (
    <Panel
      id="sec-risk"
      title="FTMO RISIKO"
      meta={`${props.name} · ${a.phase}${a.accType ? ` · ${a.accType}` : ""}`}
      fk="3"
      right={
        <button className="btn sm" onClick={props.onSettings}>
          INDSTIL
        </button>
      }
    >
      <button type="button" className="phase-steps" onClick={props.onPhase} title="Skift fase (FASE)" aria-label={`Fase: ${a.phase}. Klik for at skifte`}>
        {PHASES.map((p, i) => (
          <span key={p.id} className={cls(p.id === a.phase && "on", PHASES.findIndex((x) => x.id === a.phase) > i && "done")}>
            <b>{PHASES.findIndex((x) => x.id === a.phase) > i ? "✓" : i + 1}</b>
            {p.id.toUpperCase()}
          </span>
        ))}
      </button>
      {!funded && b.need <= 0 && (
        <div className="note warn" style={{ marginTop: 0 }}>
          Target er nået. Luk åbne handler i MT5, og skift til næste fase, når FTMO har bekræftet.{" "}
          <button className="btn sm" onClick={props.onPhase}>
            NÆSTE FASE
          </button>
        </div>
      )}
      <div className="ladder" aria-hidden>
        <div className="ladder-track" />
        <div className="ladder-fill" style={{ left: 0, width: pos(a.balance) }} />
        <div className="ladder-mark" style={{ left: pos(b.softFloor) }} />
        <div className="ladder-mark" style={{ left: pos(a.acctSize) }} />
        <span className="ladder-lbl top" style={{ left: `clamp(34px, ${pos(a.balance)}, calc(100% - 34px))` }}>
          {usd(a.balance)}
        </span>
        <span className="ladder-lbl" style={{ left: 0, transform: "none" }}>
          GULV {usd(lo, 0)}
        </span>
        <span className="ladder-lbl" style={{ left: pos(a.acctSize) }}>
          START
        </span>
        <span className="ladder-lbl" style={{ left: "auto", right: 0, transform: "none" }}>
          {funded ? `+10 % ${usd(hi, 0)}` : `TARGET ${usd(hi, 0)}`}
        </span>
      </div>

      <div className="rows">
        <span className="k">Balance</span>
        <span className="v">
          <button className="btn sm" onClick={props.onBalance} title="Opdatér efter hver lukket handel">
            <span className="white b">{usd(a.balance)}</span> ✎
          </button>
        </span>
        <span className="k">Urealiseret (åbne)</span>
        <span className={cls("v", tone(d.floating))}>{signedUsd(d.floating)}</span>
        <hr />
        <span className="k">Buffer over gulv + margin</span>
        <span className={cls("v b", b.cushion > 0 ? "white" : "dn")}>{usd(b.cushion)}</span>
        <span className="k">Risiko i åbne handler</span>
        <span className="v">{usd(d.openRisk)}</span>
        <span className="k">
          Risiko pr. handel{" "}
          <span className="faint">
            ({b.stressCapped ? "stress-loft" : b.capped ? `loft ${short(a.capPct * 100)}%` : `${pct(a.kCush * 100)} af buffer`})
          </span>
        </span>
        <span className="v amber b glow-amber">{usd(b.riskUsd)}</span>
        <hr />
        {funded ? (
          <>
            <span className="k">Profit siden start</span>
            <span className={cls("v", tone(profit))}>{signedUsd(profit)}</span>
          </>
        ) : (
          <>
            <span className="k">Mangler til target</span>
            <span className="v">
              {b.need > 0 ? usd(b.need) : "nået"} <span className="dim">{b.need > 0 && isNum(needR) ? `≈ ${num(needR, 1)}R` : ""}</span>
            </span>
          </>
        )}
        <span className="k">Dagligt tabsloft</span>
        <span className="v">
          {usd(dayLimit, 0)}{" "}
          <span className={cls(worstDay >= dayLimit ? "dn" : "dim")} title="Hvis alle åbne handler og ledige pladser stopper samme dag med et gap på 1R ud over stoppet">
            stress {usd(worstDay, 0)}/dag
          </span>
        </span>
        <span className="k">Åbne handler</span>
        <span className={cls("v", d.slotsUsed >= a.maxOpen && "amber")}>
          {d.slotsUsed} / {a.maxOpen}
        </span>
      </div>

      <div className="pp">
        <div>
          <div className="kpi-l">
            {funded ? "SIMULERET: MISTE KONTOEN" : "SIMULERET: BESTÅ"} · {props.simTrades} HANDLER
          </div>
          <div className="dim" style={{ fontSize: 10 }}>
            {props.simEdge === "tv" ? "Med TradingViews kant" : "Ud fra backtesten"}, ikke serverens tal øverst
          </div>
        </div>
        <div className="big cyan">{isNum(pBox) ? pct(pBox * 100, 1) : "–"}</div>
      </div>
      <div className="note">
        Gulvet kan asymptotisk ikke rammes, fordi hver handel kun risikerer en andel af bufferen. Kun gaps og slippage kan bryde det —
        derfor sikkerhedsmarginen på {usd(a.safetyUsd, 0)}.
      </div>
    </Panel>
  );
}

// ── 4 · Scanner ───────────────────────────────────────────────────────────
function signalCell(s: SymSnap) {
  if (s.sig === 1) return <span className="chip solid-up">▲ KØB</span>;
  if (s.sig === -1) return <span className="chip solid-dn">▼ SÆLG</span>;
  if (s.sig === 2) return <span className="chip solid-amber">✕ LUK LONG</span>;
  if (s.sig === -2) return <span className="chip solid-amber">✕ LUK SHORT</span>;
  if (s.stoppedOut) return <span className="chip dn">STOPPET</span>;
  if (s.pos > 0) return <span className="cyan">I LONG · dag {Math.max(1, s.barsIn)}</span>;
  if (s.pos < 0) return <span className="cyan">I SHORT · dag {Math.max(1, s.barsIn)}</span>;
  return <span className="faint">afvent</span>;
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
      title="SCANNER"
      meta={`${snap.syms.length} par · daglig · close ${day(snap.lastClosed)} · backtest ${dayYear(snap.portfolio.from)} → ${dayYear(snap.portfolio.to)}`}
      fk="4"
      className="col-12"
      bodyClass="flush scroll"
    >
      <table className="tbl">
        <thead>
          <tr>
            <th>PAR</th>
            <th>KURS</th>
            <th>Δ DAG</th>
            <th className="l">TREND</th>
            <th className="l">PULLBACK Z</th>
            <th className="l">SIGNAL</th>
            <th>TRIGGER NÆSTE CLOSE</th>
            <th>AFSTAND</th>
            <th>STOP</th>
            <th>LOTS · RISIKO</th>
            <th className="l">90 D</th>
            <th>HANDLER</th>
            <th>WIN</th>
            <th>E[R]</th>
            <th>PF</th>
          </tr>
        </thead>
        <tbody>
          {snap.syms.map((s) => {
            const reg = s.regime;
            const up = isNum(reg) && reg > thr;
            const dn = isNum(reg) && reg < -thr;
            const next = s.score;
            const armed = s.pos === 0 && isNum(next) ? (next > thr ? 1 : next < -thr ? -1 : 0) : 0;
            const trig = s.pos !== 0 ? s.exitTrig : armed > 0 ? s.longTrig : armed < 0 ? s.shortTrig : null;
            const ref = livePx(s);
            const gapPips = isNum(trig) ? ((s.pos > 0 || armed < 0 ? trig - ref : ref - trig) / s.pip) : null;
            const fresh = s.sig === 1 || s.sig === -1;
            const dist = fresh && s.dist ? s.dist : s.stopDistNext;
            const sz = sizeLots(d.budget.riskUsd, dist, s.usdPerUnit, props.account);
            const zCol = isNum(s.z) && Math.abs(s.z) >= snap.params.zIn ? "var(--amber)" : "var(--faint)";
            return (
              <tr key={s.sym} className={s.sym === props.sel ? "sel" : undefined} onClick={() => props.onSelect(s.sym)}>
                <td className="white b">{s.sym}</td>
                <td>
                  {px(ref, s.digits)}
                  {s.live && <span className="cyan"> •</span>}
                </td>
                <td className={move(s.chgPct)}>{signed(s.chgPct, 2)}%</td>
                <td className="l">
                  <Meter v={reg} range={1} thr={thr} color={up ? "var(--long)" : dn ? "var(--short)" : "var(--faint)"} />{" "}
                  <span className={up ? "mv-up b" : dn ? "mv-dn b" : "dim"}>{up ? "OP" : dn ? "NED" : "neutral"}</span>{" "}
                  <span className="faint">{signed(reg, 2)}</span>
                </td>
                <td className="l">
                  <Meter v={s.z} range={3} thr={snap.params.zIn} color={zCol} /> <span className={isNum(s.z) && Math.abs(s.z) >= snap.params.zIn ? "amber" : undefined}>{signed(s.z, 2)}</span>
                </td>
                <td className="l">
                  {signalCell(s)}
                  {s.live && s.live.wouldSig !== 0 && s.live.wouldSig !== s.sig && (
                    <span className="amber" title="Signal hvis dagen lukkede på nuværende kurs">
                      {" "}
                      → {s.live.wouldSig === 1 ? "▲" : s.live.wouldSig === -1 ? "▼" : "✕"}
                    </span>
                  )}
                </td>
                <td>
                  {isNum(trig) ? (
                    <>
                      <span className="dim">{s.pos > 0 ? "exit >" : s.pos < 0 ? "exit <" : armed > 0 ? "køb <" : "sælg >"}</span> {px(trig, s.digits)}
                    </>
                  ) : (
                    <span className="faint">ingen trend</span>
                  )}
                </td>
                <td className={isNum(gapPips) && gapPips <= 0 ? "amber b" : "dim"}>
                  {isNum(gapPips) ? (gapPips <= 0 ? "udløst" : `${num(gapPips, 0)} pips`) : "–"}
                </td>
                <td className={s.stop ? "dn" : "faint"}>{s.stop ? px(s.stop, s.digits) : "–"}</td>
                <td className={fresh ? "white b" : "dim"}>{sz.ok ? `${fresh ? "" : "≈ "}${lots(sz.lots)} · ${usd(sz.riskUsd, 0)}` : "for lille"}</td>
                <td className="l">
                  <Spark data={s.spark} />
                </td>
                <td>{s.bt.n}</td>
                <td>{pct(s.bt.winPct)}</td>
                <td className={tone(s.bt.expR)}>{rMult(s.bt.expR, 3)}</td>
                <td className={isNum(s.bt.pf) ? (s.bt.pf > 1 ? "up" : "dn") : "dim"}>{num(s.bt.pf)}</td>
              </tr>
            );
          })}
          <tr className="tot">
            <td className="amber">PORTEFØLJE</td>
            <td colSpan={10} className="l dim">
              {num(all.tradesPerYear, 0)} handler/år · median {all.medBars} dage i handlen · max drawdown {num(all.maxDdR, 1)}R · t-værdi {num(all.tStat)}
            </td>
            <td>{all.n}</td>
            <td>{pct(all.winPct)}</td>
            <td className={tone(all.expR)}>{rMult(all.expR, 3)}</td>
            <td className={all.pf > 1 ? "up" : "dn"}>{num(all.pf)}</td>
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}

// ── 2 · Chart ─────────────────────────────────────────────────────────────
export function ChartPanel(props: { snap: Snapshot; sel: string; onSelect: (sym: string) => void; d: Derived; id?: string | null }) {
  const { snap } = props;
  const s = snap.syms.find((x) => x.sym === props.sel) ?? snap.syms[0];
  if (!s) return <Panel title="CHART">Ingen data.</Panel>;
  const thr = snap.params.regimeThr;
  const mine = props.d.open.find((p) => p.t.symbol === s.sym);
  const own = mine ? { entry: mine.t.entry_px, stop: mine.t.stop_px, side: mine.t.side } : null;
  const reg = s.regime;
  return (
    <Panel id={props.id === null ? undefined : (props.id ?? "sec-chart")} title="CHART" meta={`${s.sym} · D · close 17:00 New York`} fk={props.id === null ? undefined : "2"} className="fill" bodyClass="flush">
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div className="chart-tabs" role="tablist">
          {snap.syms.map((x) => (
            <button key={x.sym} role="tab" aria-selected={x.sym === s.sym} className={cls("tab", x.sym === s.sym && "on")} onClick={() => props.onSelect(x.sym)}>
              {x.sym}
              {(x.sig === 1 || x.pos > 0) && <i className={x.sym === s.sym ? undefined : "mv-up"}>▲</i>}
              {(x.sig === -1 || x.pos < 0) && <i className={x.sym === s.sym ? undefined : "mv-dn"}>▼</i>}
            </button>
          ))}
        </div>
        <div className="chart-info">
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
            z <b>{signed(s.z, 2)}</b>
          </span>
          <span className="dim">
            Stop ved signal <b>{num(pipsOf(s.stopDistNext, s), 0)} pips</b>
          </span>
          <span className="dim">
            Model <b>{s.pos > 0 ? "LONG" : s.pos < 0 ? "SHORT" : "flad"}</b>
          </span>
        </div>
        <div className="chart-wrap">
          <PriceChart key={`${s.sym}-${snap.asof}`} s={s} params={snap.params} own={own} />
        </div>
        <div className="legend">
          <span>
            <i style={{ background: "var(--faint)" }} />
            SMA{snap.params.meanLen} (middel)
          </span>
          <span>
            <i style={{ background: "var(--dim)" }} />
            SMA{snap.params.exitLen} (exit)
          </span>
          <span>
            <i style={{ background: "var(--long)" }} />
            z i optrend
          </span>
          <span>
            <i style={{ background: "var(--short)" }} />
            z i nedtrend
          </span>
          <span>Stiplede linjer: trigger / exit ved næste close</span>
        </div>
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
  const stat = (l: string, v: string, color?: string) => (
    <div className="stat">
      <div className="l">{l}</div>
      <div className="v" style={color ? { color } : undefined}>
        {v}
      </div>
    </div>
  );
  return (
    <Panel
      id="sec-mc"
      title={props.funded ? "MONTE CARLO · FUNDED" : "MONTE CARLO · FTMO-PASS"}
      meta="blok-bootstrap · CPPI"
      fk="5"
      className="col-5"
      bodyClass="flush"
      right={
        <>
          <span className="seg" role="group" aria-label="Edge-antagelse" title="Hvilken forventet R pr. handel simuleringen bygger på">
            <button className={props.edge === "own" ? "on" : undefined} onClick={() => props.setEdge("own")}>
              EGNE DATA {signed(props.ownExpR, 3)}R
            </button>
            <button className={props.edge === "tv" ? "on" : undefined} onClick={() => props.setEdge("tv")}>
              TV {signed(TV_REFERENCE.expR, 3)}R
            </button>
          </span>
          <span className="seg" role="group" aria-label="Horisont">
            {[1, 2, 5].map((y) => (
              <button key={y} className={props.years === y ? "on" : undefined} onClick={() => props.setYears(y)}>
                {y} ÅR
              </button>
            ))}
          </span>
          {props.onSens && (
            <button className="btn sm" onClick={props.onSens} title="PASS: hvor meget afhænger pass-chancen af usikkerheden i edge? (+ Kelly-reference)">
              FØLSOMHED ›
            </button>
          )}
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div style={{ flex: 1, minHeight: 250, padding: "4px 4px 0" }}>
          <FanChart mc={mc} balance={props.account.balance} tradesPerYear={props.tradesPerYear} />
        </div>
        <div className="stat-row">
          {props.funded ? (
            <>
              {stat("TABT KONTO", isNum(mc.pDead) ? pct(mc.pDead * 100, 1) : "–", "var(--cyan)")}
              {stat("I PLUS VED SLUT", isNum(above) ? pct(above * 100, 1) : "–", "var(--cyan)")}
              {stat("STADIG AKTIV", isNum(mc.pOpen) ? pct(mc.pOpen * 100, 1) : "–", "var(--violet)")}
              {stat("MEDIAN SLUTBALANCE", usd(medFinal, 0))}
              {stat("FORV. SLUTBALANCE", usd(mc.meanFinal, 0))}
            </>
          ) : (
            <>
              {stat("PASS", isNum(mc.pPass) ? pct(mc.pPass * 100, 1) : "–", "var(--cyan)")}
              {stat("DØD BUFFER", isNum(mc.pDead) ? pct(mc.pDead * 100, 1) : "–", "var(--cyan)")}
              {stat("STADIG I GANG", isNum(mc.pOpen) ? pct(mc.pOpen * 100, 1) : "–", "var(--violet)")}
              {stat("MEDIAN TIL PASS", isNum(mc.medYearsToPass) ? `${num(mc.medYearsToPass, 1)} år` : "–")}
              {stat("FORV. SLUTBALANCE", usd(mc.meanFinal, 0))}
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
      <td className={isNum(s.pf) ? (s.pf > 1 ? "up" : "dn") : "dim"}>{num(s.pf)}</td>
      <td className={tone(s.sumR)}>{rMult(s.sumR, 1)}</td>
      <td>{num(s.tStat)}</td>
    </tr>
  );
}

export function EquityPanel({ snap }: { snap: Snapshot }) {
  const p = snap.portfolio;
  const sig = Math.abs(p.all.tStat) >= 2;
  return (
    <Panel id="sec-bt" title="BACKTEST · KUMULATIV R" meta={`${p.all.n} handler · omkostning pr. par + swap 0,5 pip/nat + stop-slippage`} fk="6" className="col-4" bodyClass="flush">
      <div style={{ padding: "6px 6px 0" }}>
        <EquityChart eq={p.eq} />
        <YearBars rows={p.yearly} />
      </div>
      <table className="tbl static">
        <thead>
          <tr>
            <th>PERIODE</th>
            <th>N</th>
            <th>WIN</th>
            <th>E[R]</th>
            <th>PF</th>
            <th>ΣR</th>
            <th>T</th>
          </tr>
        </thead>
        <tbody>
          <PerfRow name="Hele perioden" s={p.all} />
          <PerfRow name="Før 2020" s={p.pre2020} />
          <PerfRow name="2020 →" s={p.post2020} />
          <PerfRow name="Seneste 12 mdr." s={p.last12m} />
          <PerfRow name="Long" s={p.long} />
          <PerfRow name="Short" s={p.short} />
          <tr className="tot">
            <td title={`Din TradingView-scanner (OANDA), aflæst ${dayYear(TV_REFERENCE.asOf)}`}>TradingView {TV_REFERENCE.from} →</td>
            <td>{TV_REFERENCE.n}</td>
            <td>{pct(TV_REFERENCE.winPct)}</td>
            <td className="up">{rMult(TV_REFERENCE.expR, 3)}</td>
            <td className="up">{num(TV_REFERENCE.pf)}</td>
            <td className="up">{rMult(TV_REFERENCE.n * TV_REFERENCE.expR, 1)}</td>
            <td className="dim">–</td>
          </tr>
        </tbody>
      </table>
      <div className="note" style={{ padding: "0 8px 8px" }}>
        <span className={sig ? "up" : "amber"}>
          {sig
            ? "Edgen er statistisk signifikant på terminalens egne data (|t| ≥ 2)."
            : `På terminalens egne data kan edgen ikke skelnes fra nul (t = ${num(p.all.tStat)}; kræver |t| ≥ 2).`}
        </span>{" "}
        TradingViews længere historik viser {rMult(TV_REFERENCE.expR, 3)}. Forskellen ligger inden for den statistiske usikkerhed
        (ca. ±0,02R pr. handel) — den sande edge er sandsynligvis lille og positiv.
      </div>
    </Panel>
  );
}

export function DistPanel({ snap }: { snap: Snapshot }) {
  const p = snap.portfolio;
  const label: Record<string, string> = { mean: `Close × SMA${snap.params.exitLen}`, time: "Tidsstop", stop: "Stop-loss" };
  return (
    <Panel title="R-FORDELING" meta="pr. handel" className="col-3">
      <RHist bins={p.hist} mean={p.all.expR} />
      <div className="rows" style={{ marginTop: 6 }}>
        <span className="k">Gns. vinder / taber</span>
        <span className="v">
          <span className="up">{rMult(p.all.avgWinR)}</span> / <span className="dn">{rMult(p.all.avgLossR)}</span>
        </span>
        <span className="k">Længste tabsstime</span>
        <span className="v">{p.all.longestLosing} handler</span>
        <span className="k">Max drawdown</span>
        <span className="v dn">{num(p.all.maxDdR, 1)}R</span>
      </div>
      <div className="sub-h">EXIT-ÅRSAG</div>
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
      <div className="sub-h">DAGE I HANDLEN</div>
      <HoldBars hold={p.hold} />
    </Panel>
  );
}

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
      title="JOURNAL"
      meta={closed.length ? `${closed.length} lukkede · ${signedUsd(total)} · ${pct((100 * wins) / closed.length)} win · gns. ${rMult(avgR)}` : "dine rigtige handler"}
      fk="7"
      className="col-4"
      bodyClass="flush scroll"
      right={bal.length > 1 ? <Spark data={bal} w={70} h={14} color="var(--amber)" /> : undefined}
    >
      {closed.length === 0 ? (
        <div className="empty">
          Ingen lukkede handler endnu.
          <div className="note">Når du registrerer en lukning, opdateres balancen og dermed lots på næste signal automatisk.</div>
        </div>
      ) : (
        <table className="tbl static" style={{ maxHeight: 260 }}>
          <thead>
            <tr>
              <th>LUKKET</th>
              <th className="l">PAR</th>
              <th>LOTS</th>
              <th>ENTRY</th>
              <th>EXIT</th>
              <th>P/L</th>
              <th>R</th>
              <th className="l">ÅRSAG</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {closed.map((t) => (
              <tr key={t.id}>
                <td>{t.closed_at ? stamp(Date.parse(t.closed_at)) : "–"}</td>
                <td className="l">
                  <span className={t.side > 0 ? "mv-up" : "mv-dn"}>{t.side > 0 ? "▲" : "▼"}</span> {t.symbol}
                </td>
                <td>{lots(t.lots)}</td>
                <td>{px(t.entry_px, props.digitsOf(t.symbol))}</td>
                <td>{px(t.exit_px, props.digitsOf(t.symbol))}</td>
                <td className={tone(t.pnl_usd)}>{signedUsd(t.pnl_usd)}</td>
                <td className={tone(t.r_mult)}>{rMult(t.r_mult)}</td>
                <td className="l dim">{t.exit_reason ?? "–"}</td>
                <td>
                  <button className="btn sm danger" title="Slet rækken (ændrer ikke balancen)" onClick={() => props.onDelete(t)}>
                    ×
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
    <Panel title="SIGNAL-LOG" meta="modellens seneste hændelser" className="col-3" bodyClass="scroll">
      <div className="log" style={{ maxHeight: 250 }}>
        {snap.events.map((e, i) => {
          const d = snap.syms.find((s) => s.sym === e.sym)?.digits ?? 5;
          return (
            <div key={i}>
              <span className="ts">{e.d.slice(2)}</span>
              {e.type === "BUY" && <span className="mv-up">▲ KØB&nbsp;</span>}
              {e.type === "SELL" && <span className="mv-dn">▼ SÆLG</span>}
              {e.type === "EXIT" && <span className="amber">✕ EXIT</span>}
              {e.type === "STOP" && <span className="dn">■ STOP</span>}
              <span className="white">{e.sym}</span>
              <span className="dim">@ {px(e.px, d)}</span>
              {isNum(e.r) && <span className={tone(e.r)}>{rMult(e.r)}</span>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function corrColor(v: number): string {
  if (!isNum(v)) return "transparent";
  const a = Math.min(1, Math.abs(v));
  return v >= 0 ? `rgba(217,148,74,${0.06 + a * 0.5})` : `rgba(99,179,209,${0.06 + a * 0.5})`;
}

export function CorrPanel({ snap, onSelect }: { snap: Snapshot; onSelect: (s: string) => void }) {
  const { syms, m } = snap.corr;
  const abbr = (s: string) => (s.slice(0, 3) === "USD" ? s.slice(3, 6) : s.slice(0, 3) + (s.slice(3) === "USD" ? "" : s.slice(3, 4)));
  // Med mange par kan et gitter ikke læses i panelet → vis de stærkeste sammenhænge som liste
  const compact = syms.length > 12;
  const top = useMemo(() => {
    if (!compact) return [];
    const list: { a: string; b: string; v: number }[] = [];
    for (let i = 0; i < syms.length; i++) for (let j = i + 1; j < syms.length; j++) if (isNum(m[i]?.[j])) list.push({ a: syms[i], b: syms[j], v: m[i][j] });
    return list.sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 10);
  }, [compact, syms, m]);
  return (
    <Panel title="KORRELATION" meta={`60 dage · ${compact ? "stærkeste sammenhænge" : "daglige afkast"}`} className="col-3">
      {m.length === 0 ? (
        <div className="dim">Ingen data.</div>
      ) : compact ? (
        <div className="bars-h" style={{ gridTemplateColumns: "118px 1fr 40px" }} role="list" aria-label="Stærkeste korrelationer">
          {top.map((x) => (
            <span key={`${x.a}-${x.b}`} style={{ display: "contents" }} role="listitem">
              <button className="btn sm" style={{ borderColor: "transparent", padding: 0, textAlign: "left" }} onClick={() => onSelect(x.a)} title={`${x.a} / ${x.b}`}>
                <span className="white">{x.a}</span> <span className="dim">·</span> <span className="white">{x.b}</span>
              </button>
              <div className="bar-h">
                <i style={{ left: 0, width: `${Math.abs(x.v) * 100}%`, background: x.v >= 0 ? "var(--long)" : "var(--short)" }} />
              </div>
              <span className={cls("r", x.v >= 0 ? "mv-up" : "mv-dn")}>{signed(x.v, 2)}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="heat" style={{ gridTemplateColumns: `34px repeat(${syms.length}, minmax(0, 1fr))` }} role="table" aria-label="Korrelationsmatrix">
          <div />
          {syms.map((s) => (
            <div key={s} className="hl" title={s}>
              {abbr(s)}
            </div>
          ))}
          {syms.map((a, i) => (
            <span key={a} style={{ display: "contents" }}>
              <div className="hl" style={{ justifyContent: "start", cursor: "pointer" }} title={a} onClick={() => onSelect(a)}>
                {abbr(a)}
              </div>
              {syms.map((b, j) => (
                <div key={b} style={{ background: corrColor(m[i][j]), color: Math.abs(m[i][j]) > 0.55 ? "#fff" : "var(--dim)" }} title={`${a} / ${b}: ${num(m[i][j])}`}>
                  {i === j ? "" : Math.round(m[i][j] * 100)}
                </div>
              ))}
            </span>
          ))}
        </div>
      )}
      <div className="note">
        Høj korrelation = samme væddemål. Valutareglen stopper to handler i samme retning i samme valuta; tjek også listen, før du tager to
        handler i par, der følges tæt.
      </div>
    </Panel>
  );
}

export function StrengthPanel({ snap }: { snap: Snapshot }) {
  return (
    <Panel title="VALUTASTYRKE" meta="TSMOM" className="col-2">
      <div className="bars-h">
        {snap.strength.map((x) => {
          const f = Math.max(-1, Math.min(1, x.v));
          return (
            <span key={x.ccy} style={{ display: "contents" }}>
              <span className="white b">{x.ccy}</span>
              <div className="bar-h">
                <i style={{ left: "50%", width: 1, background: "var(--faint)" }} />
                <i
                  style={{
                    left: f >= 0 ? "50%" : `${50 + f * 50}%`,
                    width: `${Math.abs(f) * 50}%`,
                    background: f >= 0 ? "var(--long)" : "var(--short)",
                  }}
                />
              </div>
              <span className={cls("r", move(x.v))}>{signed(x.v, 2)}</span>
            </span>
          );
        })}
      </div>
      <div className="note">Gennemsnitlig trendscore for hver valuta på tværs af de par, den indgår i.</div>
    </Panel>
  );
}

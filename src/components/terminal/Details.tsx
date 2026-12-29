"use client";

// Alle tal bag det valgte trin, og alle tal bag en kontos tabsgrænser. Et klik væk fra tegningen.
import { useState } from "react";
import { eventsFor } from "@/lib/data/calendar";
import { chance, cls, day, dk, lots, num, pct, px, rMult, signedUsd, usd } from "@/lib/format";
import { dkDay, dkTime } from "@/lib/screens";
import { Modal } from "../modals";
import type { Term } from "../views/ctx";
import { useDesk } from "./desk";
import { bare, brokenOn, limitsOf, takeFirst, waitsFor, whyOf, type Notice } from "./model";

const WD = 5 * 24;

export function PairDetails({ t, onClose }: { t: Term; onClose: () => void }) {
  const s = t.snap.syms.find((x) => x.sym === t.sel);
  if (!s) return null;
  const f = (v: number | null | undefined) => px(v, s.digits);
  const g = t.groups.find((x) => x.sym === s.sym);
  const open = t.views.flatMap(({ a, d }) => d.open.filter((p) => p.t.symbol === s.sym).map((p) => ({ a, p })));
  const news = eventsFor(t.snap.eco, [s.base, s.quote], t.now, WD);
  const { params } = t.snap;
  const o = g?.t;
  // Samme mål som i tegningen: fra signalets kurs til den lukkekurs, der udløser udgangen
  const oneR = s.stop == null ? 0 : Math.abs(s.close - s.stop);
  const exitR = o && s.exitTrig != null && oneR ? ((s.exitTrig - s.close) * o.side) / oneR : null;
  /** Handlingen åbner sin egen dialog, så denne lukkes først */
  const go = (run: () => void) => () => {
    onClose();
    run();
  };
  return (
    <Modal title={`${s.sym}, all numbers`} wide onClose={onClose}>
      {open.length > 0 && (
        <>
          <h3 className="sub-h">Open trades</h3>
          <div className="scr-x">
            <table className="tbl static tg-ord">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Lots</th>
                  <th scope="col">Entry</th>
                  <th scope="col">Stop</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Result</th>
                  <th scope="col">Model</th>
                </tr>
              </thead>
              <tbody>
                {open.map(({ a, p }) => (
                  <tr key={p.t.id}>
                    <td>{a.name}</td>
                    <td data-k="Lots">
                      {p.t.side > 0 ? "buy" : "sell"} {lots(p.t.lots)}
                    </td>
                    <td data-k="Entry">{f(p.t.entry_px)}</td>
                    <td data-k="Stop" className={bare(p) ? "is-alarm" : undefined}>
                      {bare(p) ? "none" : f(p.t.stop_px)}
                    </td>
                    <td data-k="Risk">{bare(p) ? "not known" : usd(p.t.risk_usd)}</td>
                    <td data-k="Result">
                      {signedUsd(p.pnlUsd)} {!bare(p) && rMult(p.r, 1)}
                    </td>
                    <td>
                      <button type="button" className={cls("btn sm", p.status !== "hold" && "pri")} onClick={go(() => t.closeTrade(p, a.id))}>
                        {p.status === "hold" ? "Hold, or close" : p.status === "stop" ? (bare(p) ? "No stop" : "Stop?") : "Close now"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {open.map(({ a, p }) => (
            <p key={p.t.id} className="note">
              {t.multi && `${a.name}: `}
              {whyOf(p)}
            </p>
          ))}
        </>
      )}
      {g && o && (
        <>
          <h3 className="sub-h">
            {o.side > 0 ? "Buy" : "Sell"} {s.sym} after the signal {day(s.day)}
          </h3>
          <dl className="kv tg-kv">
            <dt>Entry</dt>
            <dd>market, the signal was at {f(o.entryRef)}</dd>
            <dt>Stop</dt>
            <dd>
              {f(o.stop)}, {num((o.gapAdjusted ? o.effDist : o.dist) / s.pip, 0)} pips{o.gapAdjusted ? " from the price now" : " is 1 R"}
            </dd>
            <dt>Exit</dt>
            <dd>
              when the day closes {o.side > 0 ? "above" : "below"} the {params.exitLen}-day average.{" "}
              {s.exitTrig == null ? `The average now is ${f(o.tpZone)} (${rMult(o.tpZoneR, 1)})` : `At the next close that is ${f(s.exitTrig)}${exitR == null ? "" : ` (${rMult(exitR, 2)})`}. The average now is ${f(o.tpZone)}`}
            </dd>
            <dt>Length</dt>
            <dd>
              typically {t.snap.portfolio.all.medBars} days, time stop {day(o.timeStopDay)}
            </dd>
            <dt>Price now</dt>
            <dd>
              {f(o.nowPx)}, {rMult(o.driftR)} since the signal
            </dd>
            {t.account.targetPct > 0 && (
              <>
                <dt>To target</dt>
                <dd>{t.d.budget.need <= 0 ? "reached" : o.passPx == null ? "–" : `${f(o.passPx)}, ${num(o.passR, 1)} R away (${t.active.name})`}</dd>
              </>
            )}
            <dt>Cost</dt>
            <dd>{rMult(-o.costR, 2)} round trip</dd>
          </dl>
          <div className="scr-x">
            <table className="tbl static tg-ord">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Lots</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Budget</th>
                  <th scope="col" className="l">Note</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => {
                  const v = t.views.find((x) => x.a.id === r.a.id);
                  const first = takeFirst(r, v);
                  const w = waitsFor(r, t);
                  const why = r.t.taken
                    ? "registered"
                    : brokenOn(t, r.a.id)
                      ? "the loss limit is broken, do not open new trades"
                      : !r.t.sizing.ok
                      ? `too small for the smallest lot (${lots(r.a.settings.lotStep)}), skip`
                      : r.full
                        ? `${v?.d.slotsUsed} of ${r.a.settings.maxOpen} places are used, skip`
                        : r.t.clash
                          ? `same direction in ${r.t.clash} as an open trade. That is one bet with double risk, skip`
                          : first
                            ? `room for ${first.free}, take ${first.sym} first`
                            : "ready";
                  return (
                    <tr key={r.a.id}>
                      <td>{r.a.name}</td>
                      <td data-k="Lots">{r.t.sizing.ok ? lots(r.t.sizing.lots) : "–"}</td>
                      <td data-k="Risk">{r.t.sizing.ok ? usd(r.t.sizing.riskUsd) : "–"}</td>
                      <td data-k="Budget">{usd(v?.d.budget.riskUsd)}</td>
                      <td className="l tg-wrap">{why}</td>
                      <td>
                        {!r.t.taken && r.t.sizing.ok && (
                          <button type="button" className={cls("btn sm", !w && "pri")} onClick={go(() => t.takeTrade(r.t, r.a.id))}>
                            Register{t.multi && ` ${r.a.name}`}
                          </button>
                        )}
                        <button type="button" className="btn sm" onClick={() => t.copyTicket(r.t)}>
                          Copy order
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {o.driftR <= -0.25 && <p className="note warn">The price has moved against the signal. Your real risk to the stop is now smaller than shown.</p>}
          {o.gapAdjusted && <p className="note warn">The price is {rMult(o.driftR, 1)} further from the stop than at the signal. Lots are reduced, so the loss at the stop is still {usd(o.sizing.riskUsd, 0)}.</p>}
          <p className="note">Model signal (C1). The edge is small and not proven.</p>
        </>
      )}
      <h3 className="sub-h">The pair</h3>
      <dl className="kv tg-kv">
        <dt>The model in this pair</dt>
        <dd>
          {rMult(s.bt.expR, 3)} on average, {pct(s.bt.winPct)} won, {s.bt.n} trades
        </dd>
        <dt>The model now</dt>
        <dd>{s.pos ? `in a ${s.pos > 0 ? "buy" : "sell"} on day ${s.barsIn}` : "out"}</dd>
        <dt>Buy limit</dt>
        <dd>{f(s.longTrig)}</dd>
        <dt>Sell limit</dt>
        <dd>{f(s.shortTrig)}</dd>
        <dt>Stop at a signal</dt>
        <dd>{num(s.stopDistNext / s.pip, 0)} pips</dd>
        <dt>ATR{params.atrLen}</dt>
        <dd>{num(s.atr / s.pip, 0)} pips</dd>
      </dl>
      <h3 className="sub-h">News in the next five days</h3>
      {news.length ? (
        <ul className="tg-newsl">
          {news.map((e) => (
            <li key={`${e.t}${e.ccy}${e.title}`}>
              <span>
                {day(dkDay(e.t))} {dkTime(e.t)}
              </span>
              <b>{e.ccy}</b> {e.title}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">No major news for {s.base} or {s.quote}. The full calendar is on the Market sheet.</p>
      )}
    </Modal>
  );
}

/** Serveren kan selv sende det samme forbehold. Så står det kun én gang. */
const isCaveat = (c: string) => /FTMO/.test(c) && /equity/i.test(c);
const CAVEAT = "Calculated on closed balance, without floating P/L. FTMO measures equity, so check equity in MT5 before you trade.";

export function AccountDetails({ t, onClose }: { t: Term; onClose: () => void }) {
  const sec = t.dash?.accounts.state === "ok" ? t.dash.accounts.data.find((x) => x.id === t.active.id) : null;
  const lim = limitsOf(t.dash, t.active.id);
  const pass = sec?.pass.state === "ok" ? sec.pass.data : null;
  const why = !t.dash ? "The server's numbers are not loaded yet." : t.dash.accounts.state !== "ok" ? t.dash.accounts.message : sec && sec.limits.state !== "ok" ? sec.limits.message : null;
  const whyPass = sec && sec.pass.state !== "ok" ? sec.pass.message : null;
  const sess = t.dash && t.dash.session.state !== "ok" ? t.dash.session.message : null;
  return (
    <Modal title={`${t.active.name}, room and risk`} wide onClose={onClose}>
      <div className="tg-acct">
        <section>
          <h3 className="sub-h">Loss limits from the server</h3>
          {lim ? (
            <table className="tbl static">
              <thead>
                <tr>
                  <th scope="col">Limit</th>
                  <th scope="col">Left now</th>
                  <th scope="col">If every stop is hit</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Today, limit {usd(lim.dailyLossLimitUsd, 0)}</td>
                  <td>{usd(lim.dailyLossRoomUsd)}</td>
                  <td>{usd(lim.dailyLossRoomAtStopsUsd)}</td>
                </tr>
                <tr>
                  <td>In total, floor {usd(lim.maxLossFloorUsd, 0)}</td>
                  <td>{usd(lim.maxLossRoomUsd)}</td>
                  <td>{usd(lim.maxLossRoomAtStopsUsd)}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="note warn">{why ?? "No numbers for this account."}</p>
          )}
          {lim && (
            <>
              <p className="note">
                The day starts at {lim.dayStartDk} Copenhagen time (midnight server time). Open risk to the stop is {usd(lim.openRiskUsd)}
                {lim.includesOpenRisk ? " and is already deducted" : ""}.
              </p>
              {!lim.includesFloating && !lim.captions.some(isCaveat) && <p className="note warn">{CAVEAT}</p>}
              {lim.captions.map((c) => (
                <p key={c} className={cls("note", isCaveat(c) && "warn")}>
                  {c}
                </p>
              ))}
            </>
          )}
          <h3 className="sub-h">Chance from the server</h3>
          {pass ? (
            <>
              <dl className="kv">
                <dt>To {pass.metric === "survive" ? "survive" : "pass"}</dt>
                <dd>
                  {chance(pass.p)}, range {chance(pass.lo)} to {chance(pass.hi)}
                </dd>
                <dt>Edge per trade</dt>
                <dd>
                  {rMult(pass.edgeR.mean)}, range {rMult(pass.edgeR.lo)} to {rMult(pass.edgeR.hi)}, {pass.edgeR.n} trades
                </dd>
                {pass.mcHalfWidth != null && (
                  <>
                    <dt>Noise in the simulation</dt>
                    <dd>± {dk(pass.mcHalfWidth * 100, 1)} percentage points</dd>
                  </>
                )}
              </dl>
              {pass.captions.map((c) => (
                <p key={c} className="note">
                  {c}
                </p>
              ))}
            </>
          ) : (
            <p className="note warn">{whyPass ?? why ?? "No numbers for this account."}</p>
          )}
          {sess && <p className="note warn">Trading time: {sess}</p>}
        </section>
        {/* Knapperne i panelet åbner deres egne dialoger, så denne lukkes */}
        <div
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("button")) onClose();
          }}
        >
          {t.box.risk()}
        </div>
      </div>
    </Modal>
  );
}

export function NoticeList({ t, notes, onClose }: { t: Term; notes: Notice[]; onClose: () => void }) {
  const desk = useDesk();
  const [asked, setAsked] = useState(false);
  return (
    <Modal title="Before you trade" onClose={onClose}>
      <ul className="tg-notes">
        {notes.map((n) => (
          <li key={n.key} className={n.alarm ? "is-alarm" : undefined}>
            <b>{n.title}</b>
            <p>{n.text}</p>
            {n.p && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  desk.pick(n.p!);
                  onClose();
                }}
              >
                Show the trade
              </button>
            )}
            {(n.key === "data" || n.key === "err") && (
              <button
                type="button"
                className="btn sm"
                disabled={t.refreshing || asked}
                onClick={() => {
                  setAsked(true);
                  t.run("OPDATER");
                }}
              >
                {t.refreshing || asked ? "Loading…" : "Load prices"}
              </button>
            )}
            {n.key.startsWith("goal-") && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  t.switchAccount(n.key.slice(5));
                  onClose();
                  desk.openPhase();
                }}
              >
                Change phase
              </button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

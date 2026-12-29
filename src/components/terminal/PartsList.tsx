"use client";

// Højre spalte: de tyve par med faste numre, og under dem åbne handler og ordrer fra dagens signaler på alle konti.
import { cls, day, lots, px, rMult, signed, signedUsd, usd } from "@/lib/format";
import { pairNo } from "@/lib/sheets";
import type { SymSnap } from "@/lib/snapshot";
import { trendOf } from "@/lib/tradeCase";
import { Side } from "../drawing";
import type { Term } from "../views/ctx";
import { useDesk } from "./desk";
import { bare, markOf, shortNames, waitsFor, whyOf } from "./model";

const G = 76;
/** Hvor kursen står mellem købs- og salgsgrænsen, målt i ATR fra snittet. Den fyldte ende er siden, trenden peger på. */
function Gauge({ s, thr, zIn }: { s: SymSnap; thr: number; zIn: number }) {
  const X = (z: number) => G / 2 + (Math.max(-3, Math.min(3, z)) * (G / 2 - 3)) / 3;
  const t = trendOf(s.score, thr);
  return (
    <svg className="tg-g" width={G} height={12} viewBox={`0 0 ${G} 12`} aria-hidden>
      <path className="dw-l" d={`M3,6.5H${G - 3}M${X(-zIn)},3v7M${X(zIn)},3v7`} />
      {t !== 0 && <rect className="tg-g-z" x={t > 0 ? 3 : X(zIn)} y={4} width={X(-zIn) - 3} height={5} />}
      {s.z != null && <circle className="dw-dot" cx={X(s.z)} cy={6.5} r={2.6} />}
    </svg>
  );
}

export function PartsList({ t }: { t: Term }) {
  const desk = useDesk();
  const { snap } = t;
  const thr = snap.params.regimeThr;
  const open = t.views.flatMap(({ a, d }) => d.open.map((p) => ({ a, p }))).sort((x, y) => Number(y.p.status !== "hold") - Number(x.p.status !== "hold"));
  const orders = t.groups.flatMap((g) => g.rows.map((r) => ({ g, r })));
  const short = shortNames(t.views.map((v) => v.a.name));
  const shown = t.tradeCase?.position?.t.id;
  return (
    <div className="tg-r" id="sec-pos">
      <div className="tg-list" role="group" aria-label="The twenty pairs">
        <div className="tg-lh" aria-hidden>
          <span>No.</span>
          <span>Pair</span>
          <span>Close</span>
          <span>Day %</span>
          <span title="Trend today. The status is for the next close">Trend</span>
          <span>Buy – sell</span>
          <span>Status</span>
        </div>
        <ol>
          {snap.syms.map((s) => {
            const has = open.filter((x) => x.p.t.symbol === s.sym);
            const g = t.groups.find((x) => x.sym === s.sym);
            const m = markOf(s, thr, {
              close: has.some((x) => x.p.status === "exit" || x.p.status === "flat"),
              stop: has.some((x) => x.p.status === "stop"),
              naked: has.some((x) => bare(x.p)),
              open: has.length > 0,
              taken: !!g && g.rows.every((r) => r.t.taken),
            });
            const on = s.sym === t.sel;
            return (
              <li key={s.sym}>
                <button type="button" className={cls(on && "on")} aria-pressed={on} aria-label={`${pairNo(s.sym)} ${s.sym}, latest close ${px(s.close, s.digits)}, ${signed(s.chgPct, 2)} percent, trend today ${signed(s.regime, 2)}, ${m.text}`} onClick={() => t.select(s.sym)}>
                  <span>{pairNo(s.sym)}</span>
                  <span>{s.sym}</span>
                  <span>{px(s.close, s.digits)}</span>
                  <span className={s.chgPct < 0 ? "is-dn" : undefined}>{signed(s.chgPct, 2)}</span>
                  <span className={trendOf(s.regime, thr) ? "is-ink" : "is-dn"}>{signed(s.regime, 2)}</span>
                  <Gauge s={s} thr={thr} zIn={snap.params.zIn} />
                  <span>{m.act ? <b className="act">{m.text}</b> : m.side ? <>{m.text} <Side side={m.side} label={false} size={8} /></> : m.text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="tg-tables">
        <table>
          <thead>
            <tr>
              <th scope="col">
                Open trades
                <button type="button" onClick={() => t.takeTrade(null, t.active.id)} aria-label="Register a trade that did not come from a signal">
                  + new
                </button>
              </th>
              <th scope="col">Account</th>
              <th scope="col">Lots</th>
              <th scope="col">Stop</th>
              <th scope="col">Risk</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {open.map(({ a, p }) => {
              const none = bare(p);
              return (
                <tr key={p.t.id} className={cls(p.t.id === shown && "on")} onClick={() => desk.pick(p)} title={`${whyOf(p).replace(/\.?$/, ".")}${bare(p) ? "" : ` ${rMult(p.r, 1)}`}`}>
                  <td>
                    <button type="button">
                      <Side side={p.t.side} /> {p.t.symbol}
                    </button>
                  </td>
                  <td>{short(a.name)}</td>
                  <td>{lots(p.t.lots)}</td>
                  <td className={none ? "is-alarm" : undefined}>{none ? "none" : px(p.t.stop_px, p.s?.digits ?? 5)}</td>
                  <td>{none ? "–" : usd(p.t.risk_usd, 0)}</td>
                  <td>{signedUsd(p.pnlUsd)}</td>
                </tr>
              );
            })}
            {!open.length && (
              <tr className="is-off">
                <td colSpan={6}>No open trades</td>
              </tr>
            )}
          </tbody>
          <thead>
            <tr>
              <th scope="col">Signal orders</th>
              <th scope="col">Account</th>
              <th scope="col">Lots</th>
              <th scope="col">Stop</th>
              <th scope="col">Risk</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(({ g, r }) => {
              const w = waitsFor(r, t);
              return (
                <tr key={`${g.sym}${r.a.id}`} className={cls(g.sym === t.sel && !shown && "on", (w || r.t.taken) && "is-off")} onClick={() => t.select(g.sym)}>
                  <td>
                    <button type="button">
                      <Side side={r.t.side} /> {g.sym}
                    </button>
                  </td>
                  <td>{short(r.a.name)}</td>
                  <td>{r.t.sizing.ok ? lots(r.t.sizing.lots) : "–"}</td>
                  <td>{px(r.t.stop, r.t.s.digits)}</td>
                  <td>{r.t.sizing.ok ? usd(r.t.sizing.riskUsd, 0) : "–"}</td>
                  <td>{r.t.taken ? "taken" : (w ?? "ready")}</td>
                </tr>
              );
            })}
            {!orders.length && (
              <tr className="is-off">
                <td colSpan={6}>No signals from {day(snap.lastClosed)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

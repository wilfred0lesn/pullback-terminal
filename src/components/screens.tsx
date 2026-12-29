"use client";

// Funktionsskærme i Bloomberg-stil: FXC/WCRS, CORR, HP, BTST, PORT og ECO.
// Alt regnes i src/lib/screens.ts ud fra det snapshot og den journal, terminalen allerede har.

import { useMemo, useState, type ReactNode } from "react";
import { SYMBOL_MAP } from "@/lib/config";
import type { EcoEvent, Impact } from "@/lib/data/calendar";
import { cls, countdown, day, dayYear, dk, isNum, lots, num, pct, px, rMult, signed, signedUsd, stamp, move, tone } from "@/lib/format";
import { FUNCTIONS, type FnId } from "@/lib/functions";
import {
  barsOf,
  crossMatrix,
  dkDay,
  dkTime,
  groupByDay,
  hpRows,
  modelRows,
  PERIODS,
  portReport,
  rankedReturns,
  rateText,
  rStats,
  toCsv,
  type CsvCell,
  type Period,
} from "@/lib/screens";
import { rStatsCI, type RStatsCI } from "@/lib/quant/riskref";
import type { Snapshot } from "@/lib/snapshot";
import type { TradeRow } from "@/lib/store";
import { EquityChart } from "./charts";
import { Drawing, Line, Side, Span } from "./drawing";
import { Profile } from "./drawing/Profile";
import { Vectors } from "./marked/Relations";
import { Modal } from "./modals";
import { Panel } from "./panels";
import { codeText, exitReason } from "./storedText";

// ── Fælles ────────────────────────────────────────────────────────────────
/** 95 %-interval eller standardfejl under et tal (F5: usikkerheden står ved tallet). Under 10 handler: intet interval. */
function Unc({ ci, se, d = 3, hint }: { ci?: [number, number] | null; se?: number; d?: number; hint?: string }) {
  if (!ci && !isNum(se)) return null;
  return (
    <div className="unc" title={hint}>
      {ci ? `${num(ci[0], d)} to ${num(ci[1], d)}` : ""}
      {ci && isNum(se) && <br />}
      {isNum(se) ? `standard error ${num(se, d)}` : ""}
    </div>
  );
}
const pctCi = (c: RStatsCI | null) => (c ? ([c.winCI[0] * 100, c.winCI[1] * 100] as [number, number]) : null);

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Seg<T extends string>(props: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="seg" role="group" aria-label={props.label}>
      {props.options.map(([v, text]) => (
        <button key={v} type="button" className={cls(props.value === v && "on")} aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

function Bar(props: { children: ReactNode }) {
  return <div className="scr-bar">{props.children}</div>;
}

const PERIOD_NAME: Record<Period, string> = { "1D": "1D", "1U": "1W", "1M": "1M", "3M": "3M", "1Å": "1Y" };
const PERIOD_OPTS = PERIODS.map((p) => [p.id, PERIOD_NAME[p.id]] as const);
const pctText = (x: number, d = 2) => (isNum(x) ? `${signed(x * 100, d)}%` : "–");
const REASON_TEXT: Record<string, string> = { mean: "Average", time: "Time", stop: "Stop" };
const KURV = "KURV";

/** Et snit i R med sit 95 %-spænd. Midterlinjen er nul: dækker spændet den, kan resultatet være held. */
function SpanFact({ value, ci }: { value: number; ci: readonly [number, number] | null | undefined }) {
  if (!ci || !isNum(value)) return null;
  const far = Math.max(Math.abs(ci[0]), Math.abs(ci[1]), Math.abs(value)) * 1.1 || 1;
  return (
    <Drawing className="scr-span" height={30} label={`Average ${rMult(value, 3)}, 95 percent range ${num(ci[0], 3)} to ${num(ci[1], 3)}`}>
      {({ w }) => (
        <>
          <Line x1={0} x2={w} y1={15} y2={15} kind="hair" />
          <Line x1={w / 2} x2={w / 2} y1={1} y2={29} kind="centre" />
          <Span x0={0} x1={w} y={15} h={8} min={-far} max={far} lo={ci[0]} hi={ci[1]} marks={[{ v: value, kind: "value" }]} />
        </>
      )}
    </Drawing>
  );
}

// ── FXC / WCRS ────────────────────────────────────────────────────────────
type Fx = ReturnType<typeof crossMatrix>;

/** Ændringen som en streg fra midten: fyldt til højre er op, hul til venstre er ned */
const Shift = ({ v }: { v: number }) => (
  <i className="fx-v">
    <i className={cls(v < 0 && "is-hollow")} style={v < 0 ? { right: "50%", width: `${-v * 50}%` } : { left: "50%", width: `${v * 50}%` }} />
  </i>
);

function FxMatrix(props: { fx: Fx; maxAbs: number; onSelect: (sym: string) => void }) {
  const { fx, maxAbs } = props;
  return (
    <div className="scr-x">
      <table className="fx" aria-label="Cross rate matrix">
        <thead>
          <tr>
            <th className="corner">
              Row against column
            </th>
            {fx.ccys.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fx.ccys.map((b, i) => (
            <tr key={b}>
              <th scope="row">{b}</th>
              {fx.cells[i].map((c, j) =>
                c === null ? (
                  <td key={j} className="diag" />
                ) : (
                  <td key={j}>
                    <button
                      type="button"
                      disabled={!c.sym}
                      title={c.sym ? `${c.sym}${c.inverted ? " (quoted the other way round)" : ""} · show on Terminal` : `${b}/${fx.ccys[j]} is not traded in the terminal`}
                      onClick={() => c.sym && props.onSelect(c.sym)}
                    >
                      <span className={cls("rate", c.sym && !c.inverted && "own")}>{rateText(c.rate)}</span>
                      <span className={move(c.chg)}>{pctText(c.chg)}</span>
                      <Shift v={isNum(c.chg) ? c.chg / maxAbs : 0} />
                    </button>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Krydskurserne som boks i gitteret (Launchpad). */
export function FxcPanel(props: { snap: Snapshot; onSelect: (sym: string) => void; onOpen: () => void; className?: string }) {
  const [period, setPeriod] = useState<Period>("1D");
  const fx = useMemo(() => crossMatrix(props.snap, barsOf(period)), [props.snap, period]);
  const maxAbs = useMemo(() => Math.max(1e-9, ...fx.cells.flat().map((c) => (c && isNum(c.chg) ? Math.abs(c.chg) : 0))), [fx]);
  return (
    <Panel
      title="Cross rates"
      meta="row against column"
      className={props.className ?? "col-7"}
      bodyClass="flush"
      right={
        <>
          <Seg label="Period" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
          <button className="btn sm" onClick={props.onOpen}>
            FXC
          </button>
        </>
      }
    >
      <FxMatrix fx={fx} maxAbs={maxAbs} onSelect={props.onSelect} />
    </Panel>
  );
}

export function FxcScreen(props: { snap: Snapshot; initialTab: "matrix" | "rank"; onSelect: (sym: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState(props.initialTab);
  const [period, setPeriod] = useState<Period>("1D");
  const [base, setBase] = useState(KURV);
  const bars = barsOf(period);
  const fx = useMemo(() => crossMatrix(props.snap, bars), [props.snap, bars]);
  const ranks = useMemo(() => rankedReturns(props.snap, base, bars), [props.snap, base, bars]);
  const maxAbs = useMemo(() => Math.max(1e-9, ...fx.cells.flat().map((c) => (c && isNum(c.chg) ? Math.abs(c.chg) : 0))), [fx]);
  const label = PERIODS.find((p) => p.id === period)?.label ?? "";
  return (
    <Modal title={tab === "matrix" ? "FXC · cross rates" : "WCRS · ranked returns"} size="xl" onClose={props.onClose}>
      <Bar>
        <Seg
          label="View"
          value={tab}
          options={[
            ["matrix", "All crosses"],
            ["rank", "Ranked"],
          ]}
          onChange={setTab}
        />
        <span className="scr-l">Period</span>
        <Seg label="Period" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
        {tab === "rank" && (
          <>
            <span className="scr-l">Against</span>
            <Seg label="Base" value={base} options={[[KURV, "Basket"] as const, ...fx.ccys.map((c) => [c, c] as const)]} onChange={setBase} />
          </>
        )}
      </Bar>
      {tab === "matrix" ? (
        <>
          <FxMatrix fx={fx} maxAbs={maxAbs} onSelect={props.onSelect} />
          <div className="note">
            Read row against column: the EUR row under JPY is EURJPY. The bar shows the change over {label}. Prices in white are traded in the terminal. Click one to see the pair on Terminal. The other crosses are calculated from the dollar pairs.
          </div>
        </>
      ) : (
        <>
          <div className="scr-vec">
            <Vectors rows={ranks.map((r) => ({ ccy: r.ccy, v: r.ret * 100 }))} format={(v) => `${signed(v, 2)}%`} label={`Return over ${label}`} />
          </div>
          <div className="note">
            {base === KURV
              ? `Each currency's average return against the 7 others over ${label}. Top = strongest.`
              : `Return against ${base} over ${label}. Positive = the currency has risen against ${base}.`}{" "}
            This is realised return. Currency strength on Market shows the model&apos;s trend score.
          </div>
        </>
      )}
    </Modal>
  );
}

// ── CORR ──────────────────────────────────────────────────────────────────
export function CorrScreen(props: { snap: Snapshot; sel: string; onSelect: (sym: string) => void; onClose: () => void }) {
  const { syms, m } = props.snap.corr;
  const [focus, setFocus] = useState(props.sel);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const fi = syms.indexOf(focus);
  const peers = useMemo(() => {
    if (fi < 0) return [];
    return syms.map((s, j) => ({ s, v: m[fi]?.[j] })).filter((x, j) => j !== fi && isNum(x.v)) as { s: string; v: number }[];
  }, [fi, syms, m]);
  const hi = [...peers].sort((a, b) => b.v - a.v).slice(0, 5);
  const lo = [...peers].sort((a, b) => a.v - b.v).slice(0, 5);
  const hv = hover ? m[hover[0]]?.[hover[1]] : null;
  return (
    <Modal title="CORR · correlation matrix" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">60 days of daily returns</span>
        <span className="sp" />
        <span className="scr-info">
          {hover ? (
            <>
              <span className="white b">{syms[hover[0]]}</span> · <span className="white b">{syms[hover[1]]}</span>{" "}
              <span className={cls("b", move(hv))}>{signed(hv, 2)}</span>
            </>
          ) : (
            <span className="dim">Point at a square to see the pair. Click a row to choose a pair.</span>
          )}
        </span>
      </Bar>
      {m.length === 0 ? (
        <div className="empty">No data.</div>
      ) : (
        <div className="scr-x">
          <div className="corr-grid" style={{ gridTemplateColumns: `62px repeat(${syms.length}, minmax(34px, 1fr))` }} role="table" aria-label="Correlation matrix" onMouseLeave={() => setHover(null)}>
            <div />
            {syms.map((s) => (
              <div key={s} className={cls("ch", s === focus && "on")}>
                {s.slice(0, 3)}
                <br />
                {s.slice(3)}
              </div>
            ))}
            {syms.map((a, i) => (
              <span key={a} style={{ display: "contents" }}>
                <button type="button" className={cls("rh", a === focus && "on")} onClick={() => setFocus(a)}>
                  {a}
                </button>
                {syms.map((b, j) => {
                  const v = m[i]?.[j];
                  return (
                    <div
                      key={b}
                      className={cls("cc", hover && (hover[0] === i || hover[1] === j) && "x", v < 0 && "is-hollow")}
                      style={i === j ? undefined : { ["--k" as string]: `${Math.round(Math.sqrt(Math.min(1, Math.abs(v))) * 100)}%` }}
                      onMouseEnter={() => setHover([i, j])}
                    >
                      {i === j ? "" : isNum(v) ? dk(Math.round(v * 100)) : ""}
                    </div>
                  );
                })}
              </span>
            ))}
          </div>
        </div>
      )}
      {fi >= 0 && (
        <div className="corr-peers">
          <div>
            <div className="sub-h">Moves with {focus}</div>
            {hi.map((x) => (
              <button key={x.s} type="button" className="peer" onClick={() => props.onSelect(x.s)}>
                <span className="white">{x.s}</span>
                <span className={move(x.v)}>{signed(x.v, 2)}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="sub-h">Moves opposite {focus}</div>
            {lo.map((x) => (
              <button key={x.s} type="button" className="peer" onClick={() => props.onSelect(x.s)}>
                <span className="white">{x.s}</span>
                <span className={move(x.v)}>{signed(x.v, 2)}</span>
              </button>
            ))}
          </div>
          <div className="note">
            The numbers are correlation × 100. Filled moves together, outlined moves opposite. Above about +70 two pairs are really the same bet, below −70 they are each other&apos;s opposite. Use it before you take a trade next to an open position.
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── HP ────────────────────────────────────────────────────────────────────
const HP_RANGE = [
  ["21", "1 mo."],
  ["63", "3 mo."],
  ["260", "1 year"],
] as const;

export function HpScreen(props: { snap: Snapshot; sel: string; onSelect: (sym: string) => void; onClose: () => void }) {
  const [sym, setSym] = useState(props.sel);
  const [range, setRange] = useState<(typeof HP_RANGE)[number][0]>("63");
  const s = props.snap.syms.find((x) => x.sym === sym) ?? props.snap.syms[0];
  const all = useMemo(() => (s ? hpRows(s) : []), [s]);
  const rows = useMemo(() => all.slice(-Number(range)).reverse(), [all, range]);
  if (!s) return null;
  const hiRow = rows.reduce((a, b) => (b.h > a.h ? b : a), rows[0]);
  const loRow = rows.reduce((a, b) => (b.l < a.l ? b : a), rows[0]);
  const avgRange = rows.reduce((a, b) => a + b.rangePips, 0) / Math.max(1, rows.length);
  const first = rows[rows.length - 1];
  const chg = first ? rows[0].c / first.c - 1 : NaN;
  const sigText = (v: number) => (v === 1 ? "Buy" : v === -1 ? "Sell" : v === 2 || v === -2 ? "Close" : "");
  const exportCsv = () =>
    download(
      `${s.sym}-daily-prices.csv`,
      toCsv(
        ["Date", "Open", "High", "Low", "Close", "Change %", "Range pips", "z", "Trend", "Signal"],
        [...all].reverse().map((r) => [r.d, r.o, r.h, r.l, r.c, r.chgPct === null ? null : +r.chgPct.toFixed(3), +r.rangePips.toFixed(1), r.z, r.reg, sigText(r.sig)]),
      ),
    );
  return (
    <Modal title={`HP · price history · ${s.sym}`} size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">Pair</span>
        <select
          className="inp"
          aria-label="Pair"
          value={s.sym}
          onChange={(e) => {
            setSym(e.target.value);
            props.onSelect(e.target.value);
          }}
        >
          {props.snap.syms.map((x) => (
            <option key={x.sym} value={x.sym}>
              {x.sym}
            </option>
          ))}
        </select>
        <span className="scr-l">Period</span>
        <Seg label="Period" value={range} options={HP_RANGE} onChange={setRange} />
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv}>
          Save CSV ({all.length} days)
        </button>
      </Bar>
      <div className="stat-row scr-stats">
        <div className="stat">
          <div className="l">Change over the period</div>
          <div className={cls("v", move(chg))}>{pctText(chg)}</div>
        </div>
        <div className="stat">
          <div className="l">Highest</div>
          <div className="v">
            {px(hiRow?.h, s.digits)} <small className="dim">{day(hiRow?.d, false)}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">Lowest</div>
          <div className="v">
            {px(loRow?.l, s.digits)} <small className="dim">{day(loRow?.d, false)}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">Average range per day</div>
          <div className="v">{num(avgRange, 0)} pips</div>
        </div>
        <div className="stat">
          <div className="l">ATR{props.snap.params.atrLen} now</div>
          <div className="v">{num(s.atr / s.pip, 0)} pips</div>
        </div>
      </div>
      <Profile
        label={`Closing prices in ${s.sym} from ${day(first?.d)} to ${day(rows[0]?.d)}`}
        x={[...rows].reverse().map((r) => r.d)}
        series={[{ name: "Close", v: [...rows].reverse().map((r) => r.c), main: true }]}
        fmt={(v) => px(v, s.digits)}
        measure={hiRow && loRow ? { from: loRow.l, to: hiRow.h, text: `${num((hiRow.h - loRow.l) / s.pip, 0)} pips`, title: "From the lowest to the highest price in the period" } : null}
        height={190}
      />
      <div className="scr-scroll">
        <table className="tbl static">
          <thead>
            <tr>
              <th>Date</th>
              <th>Open</th>
              <th>High</th>
              <th>Low</th>
              <th>Close</th>
              <th>Change</th>
              <th>Range</th>
              <th>From the average</th>
              <th>Trend</th>
              <th className="l">Signal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.d}>
                <td>{day(r.d)}</td>
                <td>{px(r.o, s.digits)}</td>
                <td>{px(r.h, s.digits)}</td>
                <td>{px(r.l, s.digits)}</td>
                <td className="white b">{px(r.c, s.digits)}</td>
                <td className={move(r.chgPct)}>{isNum(r.chgPct) ? `${signed(r.chgPct, 2)}%` : "–"}</td>
                <td className="dim">{num(r.rangePips, 0)}</td>
                <td className={isNum(r.z) && Math.abs(r.z) >= props.snap.params.zIn ? "white" : "dim"}>{signed(r.z, 2)}</td>
                <td className={isNum(r.reg) && Math.abs(r.reg) > props.snap.params.regimeThr ? move(r.reg) : "dim"}>{signed(r.reg, 2)}</td>
                <td className={cls("l b", Math.abs(r.sig) === 1 ? "white" : "dim")}>
                  {Math.abs(r.sig) === 1 && <Side side={r.sig} label={false} />} {sigText(r.sig)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="note">
        Daily prices that close at 17:00 New York, the same cut as FTMO&apos;s MT5 server. Use the table to check a price against your platform. The CSV file uses semicolons and a comma as the decimal sign, so it opens correctly in a Danish Excel.
      </div>
    </Modal>
  );
}

// ── BTST ──────────────────────────────────────────────────────────────────
export function BtstScreen(props: { snap: Snapshot; initialSym: string | null; onClose: () => void }) {
  const all = useMemo(() => modelRows(props.snap), [props.snap]);
  const [sym, setSym] = useState(props.initialSym ?? "ALLE");
  const [side, setSide] = useState<"ALLE" | "LONG" | "SHORT">("ALLE");
  const [reason, setReason] = useState<"ALLE" | "mean" | "time" | "stop">("ALLE");
  const [year, setYear] = useState("ALLE");
  const years = useMemo(() => [...new Set(all.map((t) => t.exit.slice(0, 4)))].sort(), [all]);
  const rows = useMemo(
    () =>
      all.filter(
        (t) =>
          (sym === "ALLE" || t.sym === sym) &&
          (side === "ALLE" || (side === "LONG" ? t.side > 0 : t.side < 0)) &&
          (reason === "ALLE" || t.reason === reason) &&
          (year === "ALLE" || t.exit.startsWith(year)),
      ),
    [all, sym, side, reason, year],
  );
  const st = useMemo(() => rStats(rows.map((t) => t.r)), [rows]);
  const ci = useMemo(() => rStatsCI(rows.map((t) => t.r)), [rows]);
  const cum = useMemo(() => {
    const out: number[] = [];
    for (const t of rows) out.push((out[out.length - 1] ?? 0) + t.r);
    return out;
  }, [rows]);
  const eq = useMemo(() => rows.map((t, i): [string, number] => [t.exit, cum[i]]), [rows, cum]);
  const exportCsv = () =>
    download(
      `backtest-trades${sym === "ALLE" ? "" : "-" + sym}.csv`,
      toCsv(
        ["Signal", "Pair", "Direction", "Entry", "Exit", "Days", "Entry price", "Exit price", "Reason", "R"],
        rows.map((t) => [t.signal, t.sym, t.side > 0 ? "Long" : "Short", t.entry, t.exit, t.bars, t.entryPx, t.exitPx, REASON_TEXT[t.reason], t.r]),
      ),
    );
  const p = props.snap.params;
  return (
    <Modal title="BTST · the model's trades" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">Pair</span>
        <select className="inp" aria-label="Pair" value={sym} onChange={(e) => setSym(e.target.value)}>
          <option value="ALLE">All</option>
          {props.snap.model.syms.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <span className="scr-l">Year</span>
        <select className="inp" aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="ALLE">All</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <Seg
          label="Direction"
          value={side}
          options={[
            ["ALLE", "All"],
            ["LONG", "Buy"],
            ["SHORT", "Sell"],
          ]}
          onChange={setSide}
        />
        <Seg
          label="Exit reason"
          value={reason}
          options={[
            ["ALLE", "All"],
            ["mean", "Average"],
            ["time", "Time"],
            ["stop", "Stop"],
          ]}
          onChange={setReason}
        />
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv} disabled={!rows.length}>
          Save CSV ({rows.length})
        </button>
      </Bar>
      <div className="stat-row scr-stats">
        <div className="stat">
          <div className="l">Trades</div>
          <div className="v">{st.n}</div>
        </div>
        <div className="stat">
          <div className="l">Won</div>
          <div className="v">{pct(st.winPct)}</div>
          <Unc ci={pctCi(ci)} d={0} hint="95% Wilson interval" />
        </div>
        <div className="stat">
          <div className="l">Average R</div>
          <div className={cls("v", tone(st.expR))}>{rMult(st.expR, 3)}</div>
          <Unc ci={ci?.expCI} se={ci?.expSe} hint={ci ? `95% interval and standard error · t = ${num(ci.t)}` : undefined} />
          <SpanFact value={st.expR} ci={ci?.expCI} />
        </div>
        <div className="stat">
          <div className="l">Profit factor</div>
          <div className="v">{num(st.pf)}</div>
          <Unc ci={ci?.pfCI} d={2} hint="95% bootstrap interval" />
        </div>
        <div className="stat">
          <div className="l">Total R</div>
          <div className={cls("v", tone(st.sumR))}>{rMult(st.sumR, 1)}</div>
        </div>
        <div className="stat">
          <div className="l">Largest fall</div>
          <div className="v dn">{st.n ? rMult(-st.maxDdR, 1) : "–"}</div>
        </div>
        <div className="stat">
          <div className="l">Best / worst</div>
          <div className="v">
            <span className="up">{rMult(st.best)}</span> <span className="dn">{rMult(st.worst)}</span>
          </div>
        </div>
      </div>
      {eq.length > 2 && <EquityChart eq={eq} height={190} />}
      <div className="scr-scroll">
        <table className="tbl static">
          <thead>
            <tr>
              <th>Signal</th>
              <th className="l">Pair</th>
              <th>Opened</th>
              <th>Closed</th>
              <th>Days</th>
              <th>Entry</th>
              <th>Exit</th>
              <th className="l">Reason</th>
              <th>R</th>
              <th>Total R</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .map((t, i) => ({ t, c: cum[i] }))
              .reverse()
              .map(({ t, c }) => {
                const dg = SYMBOL_MAP[t.sym]?.digits ?? 5;
                return (
                  <tr key={`${t.sym}-${t.signal}`}>
                    <td>{dayYear(t.signal)}</td>
                    <td className="l">
                      <Side side={t.side} /> <span className="white">{t.sym}</span>
                    </td>
                    <td>{day(t.entry, false)}</td>
                    <td>{day(t.exit, false)}</td>
                    <td className="dim">{t.bars}</td>
                    <td>{px(t.entryPx, dg)}</td>
                    <td>{px(t.exitPx, dg)}</td>
                    <td className={cls("l", t.reason === "stop" ? "dn" : "dim")}>{REASON_TEXT[t.reason]}</td>
                    <td className={cls("b", tone(t.r))}>{rMult(t.r)}</td>
                    <td className={tone(c)}>{rMult(c, 1)}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {!rows.length && <div className="empty">No trades with that filter.</div>}
      </div>
      <div className="note">
        The model (entry {num(p.zIn, 1)} ATR from the average, stop {num(p.stopAtr, 1)} ATR, exit at the {p.exitLen}-day average) on all {props.snap.model.syms.length} pairs, after costs per pair, swap and stop slippage. These are all signals. On the account you take at most the number the rules allow at a time.
      </div>
    </Modal>
  );
}

// ── PORT ──────────────────────────────────────────────────────────────────
export function PortScreen(props: {
  snap: Snapshot;
  accountName: string;
  closed: TradeRow[];
  /** Lukkede handler på alle konti, hvis der er flere */
  allClosed: TradeRow[] | null;
  digitsOf: (sym: string) => number;
  onClose: () => void;
}) {
  const [scope, setScope] = useState<"own" | "all">("own");
  const trades = scope === "all" && props.allClosed ? props.allClosed : props.closed;
  const rep = useMemo(() => portReport(trades, props.snap), [trades, props.snap]);
  const v = rep.vsModel;
  const ci = useMemo(() => rStatsCI(trades.flatMap((t) => (t.r_mult === null ? [] : [t.r_mult]))), [trades]);
  // Kun de handler, der fulgte et signal: din R og modellens R lagt sammen, handel for handel
  const race = useMemo(() => {
    const both = rep.rows.filter((r) => r.model && r.t.r_mult !== null);
    let you = 0;
    let model = 0;
    const out: { d: string; you: number; model: number }[] = [];
    for (const r of both) {
      you += r.t.r_mult!;
      model += r.model!.r;
      out.push({ d: r.t.closed_at?.slice(0, 10) ?? "", you, model });
    }
    return out;
  }, [rep]);
  const exportCsv = () =>
    download(
      "journal.csv",
      toCsv(
        ["Closed", "Opened", "Pair", "Direction", "Lots", "Entry", "Stop", "Exit", "P/L USD", "R", "Reason", "Signal date", "Model R", "Difference R", "Entry slip pips", "Exit slip pips", "Note"],
        rep.rows.map(({ t, model, diffR, entrySlipPips, exitSlipPips }): CsvCell[] => [
          t.closed_at?.slice(0, 16).replace("T", " ") ?? "",
          t.opened_at.slice(0, 16).replace("T", " "),
          t.symbol,
          t.side > 0 ? "Long" : "Short",
          t.lots,
          t.entry_px,
          t.stop_px,
          t.exit_px,
          t.pnl_usd,
          t.r_mult,
          t.exit_reason ? exitReason(t.exit_reason) : "",
          t.signal_date ?? "",
          model ? model.r : null,
          diffR === null ? null : +diffR.toFixed(4),
          entrySlipPips === null ? null : +entrySlipPips.toFixed(1),
          exitSlipPips === null ? null : +exitSlipPips.toFixed(1),
          t.note ?? "",
        ]),
      ),
    );
  return (
    <Modal title={`PORT · your result against the model · ${scope === "all" ? "all accounts" : props.accountName}`} size="xl" onClose={props.onClose}>
      <Bar>
        {props.allClosed && (
          <Seg
            label="Accounts"
            value={scope}
            options={[
              ["own", props.accountName],
              ["all", "All accounts"],
            ]}
            onChange={setScope}
          />
        )}
        <span className="scr-l">Your closed trades from the journal</span>
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv} disabled={!rep.n}>
          Save CSV ({rep.n})
        </button>
      </Bar>
      {rep.n === 0 ? (
        <div className="empty">
          No closed trades yet.
          <div className="note">
            When you register trades and closes, this screen shows your result per pair and month, and how close your fills are to the model&apos;s. That is how you see if the backtest holds in practice.
          </div>
        </div>
      ) : (
        <>
          <div className="stat-row scr-stats">
            <div className="stat">
              <div className="l">Trades</div>
              <div className="v">{rep.n}</div>
            </div>
            <div className="stat">
              <div className="l">Result</div>
              <div className={cls("v", tone(rep.pnl))}>{signedUsd(rep.pnl)}</div>
            </div>
            <div className="stat">
              <div className="l">Won</div>
              <div className="v">{pct(rep.winPct)}</div>
              <Unc ci={pctCi(ci)} d={0} hint="95% Wilson interval" />
            </div>
            <div className="stat">
              <div className="l">Average R</div>
              <div className={cls("v", tone(rep.avgR))}>{rMult(rep.avgR, 3)}</div>
              <Unc ci={ci?.expCI} se={ci?.expSe} hint={ci ? `95% interval and standard error · t = ${num(ci.t)}` : "The interval is shown from 10 trades"} />
          <SpanFact value={rep.avgR} ci={ci?.expCI} />
            </div>
            <div className="stat">
              <div className="l">Profit factor</div>
              <div className="v">{num(rep.pf)}</div>
            </div>
            <div className="stat">
              <div className="l">Best / worst</div>
              <div className="v">
                <span className="up">{signedUsd(rep.best, 0)}</span> <span className="dn">{signedUsd(rep.worst, 0)}</span>
              </div>
            </div>
          </div>
          {race.length > 1 && (
            <Profile
              label={`Your R against the model's on the same ${race.length} trades`}
              x={race.map((r) => r.d)}
              series={[
                { name: "You", v: race.map((r) => r.you), main: true, step: true },
                { name: "The model", v: race.map((r) => r.model), step: true },
              ]}
              refs={[{ y: 0, label: "", kind: "zero" }]}
              fmt={(x) => rMult(x, 2)}
              axis={(x, d) => (x ? signed(x, d) : "0")}
              height={180}
            />
          )}
          <div className="port-grid">
            <section>
              <div className="sub-h">You against the model · {v.n} of {rep.n} trades followed a signal</div>
              {v.n === 0 ? (
                <div className="dim">None of the trades were registered from a signal, so they cannot be compared.</div>
              ) : (
                <div className="rows">
                  <span className="k">Your sum</span>
                  <span className={cls("v b", tone(v.yourR))}>{rMult(v.yourR)}</span>
                  <span className="k">The model&apos;s sum on the same trades</span>
                  <span className={cls("v", tone(v.modelR))}>{rMult(v.modelR)}</span>
                  <span className="k">Difference per trade</span>
                  <span className={cls("v b", tone(v.avgDiffR))}>{rMult(v.avgDiffR, 3)}</span>
                  <hr />
                  <span className="k">Entry worse than the model&apos;s open</span>
                  <span className={cls("v", isNum(v.avgEntrySlip) && v.avgEntrySlip > 1 ? "white b" : undefined)}>{signed(v.avgEntrySlip, 1)} pips</span>
                  <span className="k">Exit worse than the model&apos;s</span>
                  <span className={cls("v", isNum(v.avgExitSlip) && v.avgExitSlip > 1 ? "white b" : undefined)}>{signed(v.avgExitSlip, 1)} pips</span>
                </div>
              )}
              <div className="note">
                Positive pips mean you got a worse price than the backtest assumes. If you are steadily several pips behind, the backtest&apos;s costs are too low for the way you trade.
              </div>
            </section>
            <section>
              <div className="sub-h">Per pair</div>
              <table className="tbl static">
                <thead>
                  <tr>
                    <th>Pair</th>
                    <th>Trades</th>
                    <th>Result</th>
                    <th>Average R</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.bySym.map((x) => (
                    <tr key={x.sym}>
                      <td className="white">{x.sym}</td>
                      <td>{x.n}</td>
                      <td className={tone(x.pnl)}>{signedUsd(x.pnl)}</td>
                      <td className={tone(x.avgR)}>{rMult(x.avgR)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section>
              <div className="sub-h">Per month</div>
              <table className="tbl static">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Trades</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.byMonth.map((x) => (
                    <tr key={x.m}>
                      <td className="white">{x.m || "–"}</td>
                      <td>{x.n}</td>
                      <td className={tone(x.pnl)}>{signedUsd(x.pnl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
          <div className="sub-h">
            Trades
          </div>
          <div className="scr-scroll" style={{ maxHeight: "34vh" }}>
            <table className="tbl static">
              <thead>
                <tr>
                  <th>Closed</th>
                  <th className="l">Pair</th>
                  <th>Lots</th>
                  <th>Entry</th>
                  <th>Exit</th>
                  <th>Result</th>
                  <th>Your R</th>
                  <th>Model R</th>
                  <th>Difference</th>
                  <th>Entry slip</th>
                  <th>Exit slip</th>
                </tr>
              </thead>
              <tbody>
                {[...rep.rows].reverse().map(({ t, model, diffR, entrySlipPips, exitSlipPips }) => {
                  const dg = props.digitsOf(t.symbol);
                  return (
                    <tr key={t.id}>
                      <td>{t.closed_at ? stamp(Date.parse(t.closed_at)) : "–"}</td>
                      <td className="l">
                        <Side side={t.side} /> <span className="white">{t.symbol}</span>
                      </td>
                      <td>{lots(t.lots)}</td>
                      <td>{px(t.entry_px, dg)}</td>
                      <td>{px(t.exit_px, dg)}</td>
                      <td className={tone(t.pnl_usd)}>{signedUsd(t.pnl_usd)}</td>
                      <td className={cls("b", tone(t.r_mult))}>{rMult(t.r_mult)}</td>
                      <td className={model ? tone(model.r) : "faint"}>{model ? rMult(model.r) : "own"}</td>
                      <td className={tone(diffR)}>{rMult(diffR)}</td>
                      <td className="dim">{isNum(entrySlipPips) ? `${signed(entrySlipPips, 1)} pips` : "–"}</td>
                      <td className="dim">{isNum(exitSlipPips) ? `${signed(exitSlipPips, 1)} pips` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

// ── ECO ───────────────────────────────────────────────────────────────────
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dkLong = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return `${WEEKDAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]} ${day(d, false)}`;
};

export function ImpactDots({ impact }: { impact: Impact }) {
  if (impact === 0) return <span className="imp hol">Holiday</span>;
  return (
    <span className={cls("imp", impact === 3 ? "hi" : impact === 2 ? "mid" : "lo")} title={impact === 3 ? "High impact" : impact === 2 ? "Medium impact" : "Low impact"}>
      {[1, 2, 3].map((k) => (
        <i key={k} className={cls(k <= impact && "on")} />
      ))}
      <span className="sr">{impact === 3 ? "high" : impact === 2 ? "medium" : "low"}</span>
    </span>
  );
}

function EcoRow({ e, now, mine }: { e: EcoEvent; now: number; mine: boolean }) {
  const past = e.t < now;
  return (
    <tr className={cls(past && "past", mine && "mine")}>
      <td>{dkTime(e.t)}</td>
      <td className="l">
        <span className={cls("ccy", mine && "on")}>{e.ccy}</span>
      </td>
      <td className="l">
        <ImpactDots impact={e.impact} />
      </td>
      <td className="l white">{e.title}</td>
      <td>{e.fc || "–"}</td>
      <td className="dim">{e.prev || "–"}</td>
      <td className={past ? "faint" : e.t - now < 3 * 3600000 ? "white b" : "dim"}>{past ? "done" : `in ${countdown(e.t - now)}`}</td>
    </tr>
  );
}

export function EcoScreen(props: { snap: Snapshot; now: number; mine: string[]; onClose: () => void }) {
  const eco = props.snap.eco;
  const [minImpact, setMinImpact] = useState<"3" | "2" | "0">("2");
  const [scope, setScope] = useState<"all" | "mine">("all");
  const mine = useMemo(() => new Set(props.mine), [props.mine]);
  const days = useMemo(() => {
    const ev = (eco?.events ?? []).filter((e) => (e.impact >= Number(minImpact) || (minImpact !== "3" && e.impact === 0)) && (scope === "all" || mine.has(e.ccy)));
    return groupByDay(ev);
  }, [eco, minImpact, scope, mine]);
  const today = dkDay(props.now);
  return (
    <Modal title="ECO · economic calendar" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">Impact</span>
        <Seg
          label="Impact"
          value={minImpact}
          options={[
            ["3", "High only"],
            ["2", "Medium and high"],
            ["0", "All"],
          ]}
          onChange={setMinImpact}
        />
        <span className="scr-l">Currencies</span>
        <Seg
          label="Currencies"
          value={scope}
          options={[
            ["all", "All 8"],
            ["mine", props.mine.length ? `Mine (${props.mine.join(" ")})` : "Mine (none)"],
          ]}
          onChange={setScope}
        />
        <span className="sp" />
        <span className="scr-info dim">{eco ? `Copenhagen time · loaded ${stamp(eco.asof)}` : ""}</span>
      </Bar>
      {!eco ? (
        <div className="empty">
          The calendar is not loaded yet.
          <div className="note">It is loaded together with the prices. Type REFRESH, or wait for the next automatic refresh.</div>
        </div>
      ) : days.length === 0 ? (
        <div className="empty">No key figures with that filter this week.</div>
      ) : (
        <div className="scr-scroll">
          <table className="tbl static eco">
            <thead>
              <tr>
                <th>Time</th>
                <th className="l">Currency</th>
                <th className="l">Impact</th>
                <th className="l">Key figure</th>
                <th>Forecast</th>
                <th>Previous</th>
                <th>When</th>
              </tr>
            </thead>
            {days.map((g) => (
              <tbody key={g.d}>
                <tr className="dayrow">
                  <td colSpan={7}>
                    {dkLong(g.d)}
                    {g.d === today && <span className="chip solid-amber">Today</span>}
                  </td>
                </tr>
                {g.events.map((e, i) => (
                  <EcoRow key={`${e.t}-${e.ccy}-${i}`} e={e} now={props.now} mine={mine.has(e.ccy)} />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <div className="note">
        The strategy trades on daily bars and does not use key figures, but big ones can cause gaps and a wide spread. Mine = currencies in your open trades and today&apos;s signals. Source: Forex Factory. Shows the current week.
      </div>
    </Modal>
  );
}

// ── Paneler i gitteret (sektion 8) ────────────────────────────────────────
export function EcoPanel(props: { snap: Snapshot; now: number; mine: string[]; onOpen: () => void }) {
  const eco = props.snap.eco;
  const mine = new Set(props.mine);
  const next = (eco?.events ?? []).filter((e) => e.t >= props.now - 30 * 60000 && e.impact >= 2).slice(0, 12);
  return (
    <Panel
      id="sec-mkt"
      title="Key figures"
      meta="coming up · medium and high impact · Copenhagen time"
     
      className="col-5"
      bodyClass="flush"
      right={
        <button className="btn sm" onClick={props.onOpen}>
          ECO
        </button>
      }
    >
      {!eco ? (
        <div className="empty">The calendar is loaded with the next price refresh.</div>
      ) : next.length === 0 ? (
        <div className="empty">No more major key figures this week.</div>
      ) : (
        <table className="tbl static eco">
          <tbody>
            {next.map((e, i) => (
              <tr key={`${e.t}-${e.ccy}-${i}`} className={cls(mine.has(e.ccy) && "mine")}>
                <td className="dim">{day(dkDay(e.t)).slice(0, 3)}</td>
                <td>{dkTime(e.t)}</td>
                <td className="l">
                  <span className={cls("ccy", mine.has(e.ccy) && "on")}>{e.ccy}</span>
                </td>
                <td className="l">
                  <ImpactDots impact={e.impact} />
                </td>
                <td className="l white ell">{e.title}</td>
                <td className={e.t < props.now ? "faint" : e.t - props.now < 3 * 3600000 ? "white b" : "dim"}>
                  {e.t < props.now ? "now" : countdown(e.t - props.now)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function RankPanel(props: { snap: Snapshot; onOpen: () => void }) {
  const [period, setPeriod] = useState<Period>("1U");
  const ranks = useMemo(() => rankedReturns(props.snap, KURV, barsOf(period)), [props.snap, period]);
  return (
    <Panel
      title="Currency returns"
      className="col-4"
      right={
        <>
          <Seg label="Period" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
          <button className="btn sm" onClick={props.onOpen}>
            WCRS
          </button>
        </>
      }
    >
      <div className="pa-vec">
        <Vectors rows={ranks.map((r) => ({ ccy: r.ccy, v: r.ret * 100 }))} format={(v) => `${signed(v, 2)}%`} label="Currency returns" />
      </div>
      <div className="note">Each currency&apos;s average against the 7 others.</div>
    </Panel>
  );
}

const PANEL_FNS: FnId[] = ["FXC", "WCRS", "ECO", "TOP", "TV", "IMAP", "EQS", "SECT", "MOV", "CORR", "HP", "BTST", "PORT", "FASE", "BLP", "ALRT"];

export function FunctionsPanel(props: { onRun: (code: string) => void }) {
  return (
    <Panel title="Functions" meta="type the code and press Enter" className="col-3" bodyClass="flush">
      <div className="fnlist">
        {FUNCTIONS.filter((f) => PANEL_FNS.includes(f.code)).map((f) => (
          <button key={f.code} type="button" onClick={() => props.onRun(f.code)} title={f.desc}>
            <b>{codeText(f.code)}</b>
            <span>{f.name}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

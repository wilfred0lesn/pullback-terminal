"use client";

// Funktionsskærme i Bloomberg-stil: FXC/WCRS, CORR, HP, BTST, PORT og ECO.
// Alt regnes i src/lib/screens.ts ud fra det snapshot og den journal, terminalen allerede har.

import { useMemo, useState, type ReactNode } from "react";
import { SYMBOL_MAP } from "@/lib/config";
import type { EcoEvent, Impact } from "@/lib/data/calendar";
import { cls, countdown, day, dayYear, isNum, lots, num, pct, px, rMult, signed, signedUsd, stamp, move, tone } from "@/lib/format";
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
import { Spark } from "./charts";
import { Modal } from "./modals";
import { Panel } from "./panels";

// ── Fælles ────────────────────────────────────────────────────────────────
/** 95 %-interval eller standardfejl under et tal (F5: usikkerheden står ved tallet). Under 10 handler: intet interval. */
function Unc({ ci, se, d = 3, hint }: { ci?: [number, number] | null; se?: number; d?: number; hint?: string }) {
  if (!ci && !isNum(se)) return null;
  return (
    <div className="unc" title={hint}>
      {ci ? `[${ci[0].toFixed(d)} – ${ci[1].toFixed(d)}]` : ""}
      {isNum(se) ? ` ± ${se.toFixed(d)} SE` : ""}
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

const PERIOD_OPTS = PERIODS.map((p) => [p.id, p.id] as const);
const pctText = (x: number, d = 2) => (isNum(x) ? `${signed(x * 100, d)}%` : "–");
const heat = (v: number, max: number) => {
  if (!isNum(v) || !(max > 0)) return "transparent";
  const a = Math.min(1, Math.abs(v) / max);
  return v >= 0 ? `rgba(217,148,74,${0.05 + a * 0.5})` : `rgba(99,179,209,${0.05 + a * 0.5})`;
};
const REASON_TEXT: Record<string, string> = { mean: "SMA", time: "TID", stop: "STOP" };

// ── FXC / WCRS ────────────────────────────────────────────────────────────
type Fx = ReturnType<typeof crossMatrix>;

function FxMatrix(props: { fx: Fx; maxAbs: number; onSelect: (sym: string) => void }) {
  const { fx, maxAbs } = props;
  return (
    <div className="scr-x">
      <table className="fx" aria-label="Krydskursmatrix">
        <thead>
          <tr>
            <th className="corner">
              BASIS ↓ <span className="faint">/</span> MOD →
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
                  <td key={j} style={{ background: heat(c.chg, maxAbs) }}>
                    <button
                      type="button"
                      disabled={!c.sym}
                      title={c.sym ? `${c.sym}${c.inverted ? " (noteret omvendt)" : ""} · vis i chart` : `${b}/${fx.ccys[j]} handles ikke i terminalen`}
                      onClick={() => c.sym && props.onSelect(c.sym)}
                    >
                      <span className={cls("rate", c.sym && !c.inverted && "own")}>{rateText(c.rate)}</span>
                      <span className={move(c.chg)}>{pctText(c.chg)}</span>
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
      title="KRYDSKURSER"
      meta="række mod kolonne"
      className={props.className ?? "col-7"}
      bodyClass="flush"
      right={
        <>
          <Seg label="Periode" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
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
  const [base, setBase] = useState("KURV");
  const bars = barsOf(period);
  const fx = useMemo(() => crossMatrix(props.snap, bars), [props.snap, bars]);
  const ranks = useMemo(() => rankedReturns(props.snap, base, bars), [props.snap, base, bars]);
  const maxAbs = useMemo(() => Math.max(1e-9, ...fx.cells.flat().map((c) => (c && isNum(c.chg) ? Math.abs(c.chg) : 0))), [fx]);
  const maxRank = Math.max(1e-9, ...ranks.map((r) => Math.abs(r.ret)));
  const label = PERIODS.find((p) => p.id === period)?.label ?? "";
  return (
    <Modal title={tab === "matrix" ? "FXC · KRYDSKURSER" : "WCRS · RANGEREDE AFKAST"} size="xl" onClose={props.onClose}>
      <Bar>
        <Seg
          label="Visning"
          value={tab}
          options={[
            ["matrix", "FXC MATRIX"],
            ["rank", "WCRS RANGERET"],
          ]}
          onChange={setTab}
        />
        <span className="scr-l">PERIODE</span>
        <Seg label="Periode" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
        {tab === "rank" && (
          <>
            <span className="scr-l">MOD</span>
            <Seg label="Basis" value={base} options={[["KURV", "KURV"] as const, ...fx.ccys.map((c) => [c, c] as const)]} onChange={setBase} />
          </>
        )}
      </Bar>
      {tab === "matrix" ? (
        <>
          <FxMatrix fx={fx} maxAbs={maxAbs} onSelect={props.onSelect} />
          <div className="note">
            Læs række mod kolonne: EUR-rækken under JPY er EURJPY. Farven viser ændringen over {label}. Kurser med hvid skrift handles i
            terminalen; klik for at åbne chartet. De øvrige kryds er regnet ud fra dollarparrene.
          </div>
        </>
      ) : (
        <>
          <div className="rank" role="list" aria-label="Valutaer rangeret efter afkast">
            {ranks.map((r) => {
              const w = (Math.abs(r.ret) / maxRank) * 50;
              return (
                <span key={r.ccy} role="listitem" style={{ display: "contents" }}>
                  <span className="white b">{r.ccy}</span>
                  <div className="rank-bar">
                    <i style={{ left: r.ret >= 0 ? "50%" : `${50 - w}%`, width: `${w}%`, background: r.ret >= 0 ? "var(--long)" : "var(--short)" }} />
                  </div>
                  <span className={cls("r b", move(r.ret))}>{pctText(r.ret)}</span>
                </span>
              );
            })}
          </div>
          <div className="note">
            {base === "KURV"
              ? `Hver valutas gennemsnitlige afkast mod de 7 andre over ${label}. Øverst = stærkest.`
              : `Afkast mod ${base} over ${label}. Positiv = valutaen er steget mod ${base}.`}{" "}
            Det er realiseret afkast; VALUTASTYRKE-panelet viser modellens trendscore.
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
    <Modal title="CORR · KORRELATIONSMATRIX" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">60 DAGES DAGLIGE AFKAST</span>
        <span className="sp" />
        <span className="scr-info">
          {hover ? (
            <>
              <span className="white b">{syms[hover[0]]}</span> · <span className="white b">{syms[hover[1]]}</span>{" "}
              <span className={cls("b", move(hv))}>{signed(hv, 2)}</span>
            </>
          ) : (
            <span className="dim">Peg på et felt for at se parret. Klik på en række for at vælge par.</span>
          )}
        </span>
      </Bar>
      {m.length === 0 ? (
        <div className="empty">Ingen data.</div>
      ) : (
        <div className="scr-x">
          <div className="corr-grid" style={{ gridTemplateColumns: `62px repeat(${syms.length}, minmax(34px, 1fr))` }} role="table" aria-label="Korrelationsmatrix" onMouseLeave={() => setHover(null)}>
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
                      className={cls("cc", hover && (hover[0] === i || hover[1] === j) && "x")}
                      style={{ background: i === j ? "transparent" : heat(v, 1), color: Math.abs(v) > 0.6 ? "#fff" : "var(--txt)" }}
                      onMouseEnter={() => setHover([i, j])}
                    >
                      {i === j ? "·" : isNum(v) ? Math.round(v * 100) : ""}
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
            <div className="sub-h">FØLGES MED {focus}</div>
            {hi.map((x) => (
              <button key={x.s} type="button" className="peer" onClick={() => props.onSelect(x.s)}>
                <span className="white">{x.s}</span>
                <span className={move(x.v)}>{signed(x.v, 2)}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="sub-h">GÅR MODSAT {focus}</div>
            {lo.map((x) => (
              <button key={x.s} type="button" className="peer" onClick={() => props.onSelect(x.s)}>
                <span className="white">{x.s}</span>
                <span className={move(x.v)}>{signed(x.v, 2)}</span>
              </button>
            ))}
          </div>
          <div className="note" style={{ marginTop: 0 }}>
            Tallene er korrelation × 100. Over ca. +70 er to par reelt samme væddemål, under −70 er de hinandens modsætning. Brug det, før
            du tager en handel ved siden af en åben position.
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── HP ────────────────────────────────────────────────────────────────────
const HP_RANGE = [
  ["21", "1M"],
  ["63", "3M"],
  ["260", "1Å"],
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
  const sigText = (v: number) => (v === 1 ? "▲ KØB" : v === -1 ? "▼ SÆLG" : v === 2 || v === -2 ? "✕ EXIT" : "");
  const exportCsv = () =>
    download(
      `${s.sym}-dagskurser.csv`,
      toCsv(
        ["Dato", "Open", "High", "Low", "Close", "Ændring %", "Range pips", "z", "Trend", "Signal"],
        [...all].reverse().map((r) => [r.d, r.o, r.h, r.l, r.c, r.chgPct === null ? null : +r.chgPct.toFixed(3), +r.rangePips.toFixed(1), r.z, r.reg, sigText(r.sig)]),
      ),
    );
  return (
    <Modal title={`HP · KURSHISTORIK · ${s.sym}`} size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">PAR</span>
        <select
          className="inp"
          aria-label="Par"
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
        <span className="scr-l">PERIODE</span>
        <Seg label="Periode" value={range} options={HP_RANGE} onChange={setRange} />
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv}>
          ⤓ CSV ({all.length} DAGE)
        </button>
      </Bar>
      <div className="stat-row" style={{ border: "1px solid var(--line)", marginBottom: 8 }}>
        <div className="stat">
          <div className="l">PERIODENS ÆNDRING</div>
          <div className={cls("v", move(chg))}>{pctText(chg)}</div>
        </div>
        <div className="stat">
          <div className="l">HØJESTE</div>
          <div className="v">
            {px(hiRow?.h, s.digits)} <small className="dim">{day(hiRow?.d, false)}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">LAVESTE</div>
          <div className="v">
            {px(loRow?.l, s.digits)} <small className="dim">{day(loRow?.d, false)}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">GNS. DAGSRANGE</div>
          <div className="v">{num(avgRange, 0)} pips</div>
        </div>
        <div className="stat">
          <div className="l">ATR{props.snap.params.atrLen} NU</div>
          <div className="v">{num(s.atr / s.pip, 0)} pips</div>
        </div>
      </div>
      <div className="scr-scroll">
        <table className="tbl static">
          <thead>
            <tr>
              <th>DATO</th>
              <th>OPEN</th>
              <th>HIGH</th>
              <th>LOW</th>
              <th>CLOSE</th>
              <th>Δ %</th>
              <th>RANGE</th>
              <th>Z</th>
              <th>TREND</th>
              <th className="l">SIGNAL</th>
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
                <td className={isNum(r.z) && Math.abs(r.z) >= props.snap.params.zIn ? "amber b" : "dim"}>{signed(r.z, 2)}</td>
                <td className={isNum(r.reg) && Math.abs(r.reg) > props.snap.params.regimeThr ? move(r.reg) : "dim"}>{signed(r.reg, 2)}</td>
                <td className={cls("l b", r.sig === 1 ? "mv-up" : r.sig === -1 ? "mv-dn" : "dim")}>{sigText(r.sig)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="note">
        Dagsbars med close 17:00 New York, samme snit som FTMOs MT5-server. Brug tabellen til at tjekke en kurs mod din platform. CSV-filen
        bruger semikolon og komma som decimaltegn, så den åbner rigtigt i dansk Excel.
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
  const exportCsv = () =>
    download(
      `backtest-handler${sym === "ALLE" ? "" : "-" + sym}.csv`,
      toCsv(
        ["Signal", "Par", "Retning", "Entry", "Exit", "Dage", "Entrykurs", "Exitkurs", "Årsag", "R"],
        rows.map((t) => [t.signal, t.sym, t.side > 0 ? "LONG" : "SHORT", t.entry, t.exit, t.bars, t.entryPx, t.exitPx, REASON_TEXT[t.reason], t.r]),
      ),
    );
  const p = props.snap.params;
  return (
    <Modal title="BTST · MODELLENS HANDLER" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">PAR</span>
        <select className="inp" aria-label="Par" value={sym} onChange={(e) => setSym(e.target.value)}>
          <option value="ALLE">ALLE</option>
          {props.snap.model.syms.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <span className="scr-l">ÅR</span>
        <select className="inp" aria-label="År" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="ALLE">ALLE</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <Seg
          label="Retning"
          value={side}
          options={[
            ["ALLE", "ALLE"],
            ["LONG", "▲ LONG"],
            ["SHORT", "▼ SHORT"],
          ]}
          onChange={setSide}
        />
        <Seg
          label="Exit-årsag"
          value={reason}
          options={[
            ["ALLE", "ALLE"],
            ["mean", "SMA"],
            ["time", "TID"],
            ["stop", "STOP"],
          ]}
          onChange={setReason}
        />
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv} disabled={!rows.length}>
          ⤓ CSV ({rows.length})
        </button>
      </Bar>
      <div className="stat-row" style={{ border: "1px solid var(--line)", marginBottom: 8 }}>
        <div className="stat">
          <div className="l">HANDLER</div>
          <div className="v">{st.n}</div>
        </div>
        <div className="stat">
          <div className="l">WIN</div>
          <div className="v">{pct(st.winPct)}</div>
          <Unc ci={pctCi(ci)} d={0} hint="95 % Wilson-interval" />
        </div>
        <div className="stat">
          <div className="l">E[R]</div>
          <div className={cls("v", tone(st.expR))}>{rMult(st.expR, 3)}</div>
          <Unc ci={ci?.expCI} se={ci?.expSe} hint={ci ? `95 %-interval og standardfejl · t = ${ci.t.toFixed(2)}` : undefined} />
        </div>
        <div className="stat">
          <div className="l">PROFIT FACTOR</div>
          <div className="v">{num(st.pf)}</div>
          <Unc ci={ci?.pfCI} d={2} hint="95 % bootstrap-interval" />
        </div>
        <div className="stat">
          <div className="l">SUM</div>
          <div className={cls("v", tone(st.sumR))}>{rMult(st.sumR, 1)}</div>
        </div>
        <div className="stat">
          <div className="l">STØRSTE FALD</div>
          <div className="v dn">{st.n ? `-${st.maxDdR.toFixed(1)}R` : "–"}</div>
        </div>
        <div className="stat">
          <div className="l">BEDSTE / VÆRSTE</div>
          <div className="v">
            <span className="up">{rMult(st.best)}</span> <span className="dn">{rMult(st.worst)}</span>
          </div>
        </div>
        <div className="stat">
          <div className="l">KUMULATIV R</div>
          {cum.length > 1 ? <Spark data={cum} w={110} h={18} color={st.sumR >= 0 ? "var(--up)" : "var(--dn)"} /> : <div className="v dim">–</div>}
        </div>
      </div>
      <div className="scr-scroll">
        <table className="tbl static">
          <thead>
            <tr>
              <th>SIGNAL</th>
              <th className="l">PAR</th>
              <th>ENTRY</th>
              <th>EXIT</th>
              <th>DAGE</th>
              <th>ENTRYKURS</th>
              <th>EXITKURS</th>
              <th className="l">ÅRSAG</th>
              <th>R</th>
              <th>KUM. R</th>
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
                      <span className={t.side > 0 ? "mv-up" : "mv-dn"}>{t.side > 0 ? "▲" : "▼"}</span> <span className="white">{t.sym}</span>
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
        {!rows.length && <div className="empty">Ingen handler med det filter.</div>}
      </div>
      <div className="note">
        Modellen (z {p.zIn} · stop {p.stopAtr} ATR · exit SMA{p.exitLen}) på alle {props.snap.model.syms.length} par, efter omkostninger pr. par,
        swap og stop-slippage. Det er alle signaler; på kontoen tager du højst det antal, reglerne tillader ad gangen.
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
  const exportCsv = () =>
    download(
      "journal.csv",
      toCsv(
        ["Lukket", "Åbnet", "Par", "Retning", "Lots", "Entry", "Stop", "Exit", "P/L USD", "R", "Årsag", "Signaldato", "Model R", "Forskel R", "Entry-slip pips", "Exit-slip pips", "Note"],
        rep.rows.map(({ t, model, diffR, entrySlipPips, exitSlipPips }): CsvCell[] => [
          t.closed_at?.slice(0, 16).replace("T", " ") ?? "",
          t.opened_at.slice(0, 16).replace("T", " "),
          t.symbol,
          t.side > 0 ? "LONG" : "SHORT",
          t.lots,
          t.entry_px,
          t.stop_px,
          t.exit_px,
          t.pnl_usd,
          t.r_mult,
          t.exit_reason ?? "",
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
    <Modal title={`PORT · RESULTAT MOD MODEL · ${scope === "all" ? "ALLE KONTI" : props.accountName.toUpperCase()}`} size="xl" onClose={props.onClose}>
      <Bar>
        {props.allClosed && (
          <Seg
            label="Konti"
            value={scope}
            options={[
              ["own", props.accountName.toUpperCase()],
              ["all", "ALLE KONTI"],
            ]}
            onChange={setScope}
          />
        )}
        <span className="scr-l">DINE LUKKEDE HANDLER FRA JOURNALEN</span>
        <span className="sp" />
        <button type="button" className="btn sm" onClick={exportCsv} disabled={!rep.n}>
          ⤓ CSV ({rep.n})
        </button>
      </Bar>
      {rep.n === 0 ? (
        <div className="empty">
          Ingen lukkede handler endnu.
          <div className="note">
            Når du registrerer handler via REGISTRÉR og LUK, viser skærmen dit resultat pr. par og måned, og hvor tæt dine fyldninger ligger
            på modellens. Det er sådan, du ser, om backtesten holder i praksis.
          </div>
        </div>
      ) : (
        <>
          <div className="stat-row" style={{ border: "1px solid var(--line)", marginBottom: 8 }}>
            <div className="stat">
              <div className="l">HANDLER</div>
              <div className="v">{rep.n}</div>
            </div>
            <div className="stat">
              <div className="l">RESULTAT</div>
              <div className={cls("v", tone(rep.pnl))}>{signedUsd(rep.pnl)}</div>
            </div>
            <div className="stat">
              <div className="l">WIN</div>
              <div className="v">{pct(rep.winPct)}</div>
              <Unc ci={pctCi(ci)} d={0} hint="95 % Wilson-interval" />
            </div>
            <div className="stat">
              <div className="l">GNS. R</div>
              <div className={cls("v", tone(rep.avgR))}>{rMult(rep.avgR, 3)}</div>
              <Unc ci={ci?.expCI} se={ci?.expSe} hint={ci ? `95 %-interval og standardfejl · t = ${ci.t.toFixed(2)}` : "Interval vises fra 10 handler"} />
            </div>
            <div className="stat">
              <div className="l">PROFIT FACTOR</div>
              <div className="v">{num(rep.pf)}</div>
            </div>
            <div className="stat">
              <div className="l">BEDSTE / VÆRSTE</div>
              <div className="v">
                <span className="up">{signedUsd(rep.best, 0)}</span> <span className="dn">{signedUsd(rep.worst, 0)}</span>
              </div>
            </div>
          </div>
          <div className="port-grid">
            <section>
              <div className="sub-h">DIG MOD MODELLEN · {v.n} AF {rep.n} HANDLER FULGTE ET SIGNAL</div>
              {v.n === 0 ? (
                <div className="dim">Ingen af handlerne er registreret fra et signal, så de kan ikke sammenlignes.</div>
              ) : (
                <div className="rows">
                  <span className="k">Din sum</span>
                  <span className={cls("v b", tone(v.yourR))}>{rMult(v.yourR)}</span>
                  <span className="k">Modellens sum på de samme handler</span>
                  <span className={cls("v", tone(v.modelR))}>{rMult(v.modelR)}</span>
                  <span className="k">Forskel pr. handel</span>
                  <span className={cls("v b", tone(v.avgDiffR))}>{rMult(v.avgDiffR, 3)}</span>
                  <hr />
                  <span className="k">Entry dårligere end modellens åbning</span>
                  <span className={cls("v", isNum(v.avgEntrySlip) && v.avgEntrySlip > 1 ? "amber" : undefined)}>{signed(v.avgEntrySlip, 1)} pips</span>
                  <span className="k">Exit dårligere end modellens</span>
                  <span className={cls("v", isNum(v.avgExitSlip) && v.avgExitSlip > 1 ? "amber" : undefined)}>{signed(v.avgExitSlip, 1)} pips</span>
                </div>
              )}
              <div className="note">
                Positive pips betyder, at du fik en dårligere kurs end backtesten antager. Ligger du fast flere pips bagefter, er
                backtestens omkostninger for lave for din måde at handle på.
              </div>
            </section>
            <section>
              <div className="sub-h">PR. PAR</div>
              <table className="tbl static">
                <thead>
                  <tr>
                    <th>PAR</th>
                    <th>HANDLER</th>
                    <th>RESULTAT</th>
                    <th>GNS. R</th>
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
              <div className="sub-h">PR. MÅNED</div>
              <table className="tbl static">
                <thead>
                  <tr>
                    <th>MÅNED</th>
                    <th>HANDLER</th>
                    <th>RESULTAT</th>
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
          <div className="sub-h" style={{ marginTop: 10 }}>
            HANDLER
          </div>
          <div className="scr-scroll" style={{ maxHeight: "34vh" }}>
            <table className="tbl static">
              <thead>
                <tr>
                  <th>LUKKET</th>
                  <th className="l">PAR</th>
                  <th>LOTS</th>
                  <th>ENTRY</th>
                  <th>EXIT</th>
                  <th>P/L</th>
                  <th>DIN R</th>
                  <th>MODEL R</th>
                  <th>FORSKEL</th>
                  <th>ENTRY-SLIP</th>
                  <th>EXIT-SLIP</th>
                </tr>
              </thead>
              <tbody>
                {[...rep.rows].reverse().map(({ t, model, diffR, entrySlipPips, exitSlipPips }) => {
                  const dg = props.digitsOf(t.symbol);
                  return (
                    <tr key={t.id}>
                      <td>{t.closed_at ? stamp(Date.parse(t.closed_at)) : "–"}</td>
                      <td className="l">
                        <span className={t.side > 0 ? "mv-up" : "mv-dn"}>{t.side > 0 ? "▲" : "▼"}</span> <span className="white">{t.symbol}</span>
                      </td>
                      <td>{lots(t.lots)}</td>
                      <td>{px(t.entry_px, dg)}</td>
                      <td>{px(t.exit_px, dg)}</td>
                      <td className={tone(t.pnl_usd)}>{signedUsd(t.pnl_usd)}</td>
                      <td className={cls("b", tone(t.r_mult))}>{rMult(t.r_mult)}</td>
                      <td className={model ? tone(model.r) : "faint"}>{model ? rMult(model.r) : "egen"}</td>
                      <td className={tone(diffR)}>{rMult(diffR)}</td>
                      <td className="dim">{isNum(entrySlipPips) ? `${signed(entrySlipPips, 1)} p` : "–"}</td>
                      <td className="dim">{isNum(exitSlipPips) ? `${signed(exitSlipPips, 1)} p` : "–"}</td>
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
const WEEKDAY = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const dkLong = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return `${WEEKDAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]} ${day(d, false)}`;
};

export function ImpactDots({ impact }: { impact: Impact }) {
  if (impact === 0) return <span className="imp hol">HELLIGDAG</span>;
  return (
    <span className={cls("imp", impact === 3 ? "hi" : impact === 2 ? "mid" : "lo")} title={impact === 3 ? "Høj betydning" : impact === 2 ? "Mellem betydning" : "Lav betydning"}>
      {"●".repeat(impact)}
      <span className="off">{"●".repeat(3 - impact)}</span>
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
      <td className={past ? "faint" : e.t - now < 3 * 3600000 ? "amber b" : "dim"}>{past ? "afholdt" : `om ${countdown(e.t - now)}`}</td>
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
    <Modal title="ECO · ØKONOMISK KALENDER" size="xl" onClose={props.onClose}>
      <Bar>
        <span className="scr-l">BETYDNING</span>
        <Seg
          label="Betydning"
          value={minImpact}
          options={[
            ["3", "KUN HØJ"],
            ["2", "MELLEM +"],
            ["0", "ALLE"],
          ]}
          onChange={setMinImpact}
        />
        <span className="scr-l">VALUTAER</span>
        <Seg
          label="Valutaer"
          value={scope}
          options={[
            ["all", "ALLE 8"],
            ["mine", props.mine.length ? `MINE (${props.mine.join(" ")})` : "MINE (INGEN)"],
          ]}
          onChange={setScope}
        />
        <span className="sp" />
        <span className="scr-info dim">{eco ? `dansk tid · hentet ${stamp(eco.asof)}` : ""}</span>
      </Bar>
      {!eco ? (
        <div className="empty">
          Kalenderen er ikke hentet endnu.
          <div className="note">Den hentes sammen med kurserne. Skriv OPDATER, eller vent til næste automatiske opdatering.</div>
        </div>
      ) : days.length === 0 ? (
        <div className="empty">Ingen nøgletal med det filter i denne uge.</div>
      ) : (
        <div className="scr-scroll">
          <table className="tbl static eco">
            <thead>
              <tr>
                <th>TID</th>
                <th className="l">VALUTA</th>
                <th className="l">BETYDNING</th>
                <th className="l">NØGLETAL</th>
                <th>FORVENTET</th>
                <th>FORRIGE</th>
                <th>HVORNÅR</th>
              </tr>
            </thead>
            {days.map((g) => (
              <tbody key={g.d}>
                <tr className="dayrow">
                  <td colSpan={7}>
                    {dkLong(g.d).toUpperCase()}
                    {g.d === today && <span className="chip solid-amber">I DAG</span>}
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
        Strategien handler på dagsbars og bruger ikke nøgletal, men store tal kan give gaps og bredt spread. Mine = valutaer i dine åbne
        handler og dagens signaler. Kilde: Forex Factory. Viser den aktuelle uge.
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
      title="NØGLETAL"
      meta="kommende · mellem og høj betydning · dansk tid"
      fk="8"
      className="col-5"
      bodyClass="flush"
      right={
        <button className="btn sm" onClick={props.onOpen}>
          ECO
        </button>
      }
    >
      {!eco ? (
        <div className="empty">Kalenderen hentes ved næste opdatering af kurser.</div>
      ) : next.length === 0 ? (
        <div className="empty">Ingen flere større nøgletal i denne uge.</div>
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
                <td className={e.t < props.now ? "faint" : e.t - props.now < 3 * 3600000 ? "amber b" : "dim"}>
                  {e.t < props.now ? "nu" : countdown(e.t - props.now)}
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
  const ranks = useMemo(() => rankedReturns(props.snap, "KURV", barsOf(period)), [props.snap, period]);
  const max = Math.max(1e-9, ...ranks.map((r) => Math.abs(r.ret)));
  return (
    <Panel
      title="VALUTAAFKAST"
      meta="mod de 7 andre"
      className="col-4"
      right={
        <>
          <Seg label="Periode" value={period} options={PERIOD_OPTS} onChange={setPeriod} />
          <button className="btn sm" onClick={props.onOpen}>
            WCRS
          </button>
        </>
      }
    >
      <div className="rank sm" role="list" aria-label="Valutaer rangeret efter afkast">
        {ranks.map((r) => {
          const w = (Math.abs(r.ret) / max) * 50;
          return (
            <span key={r.ccy} role="listitem" style={{ display: "contents" }}>
              <span className="white b">{r.ccy}</span>
              <div className="rank-bar">
                <i style={{ left: r.ret >= 0 ? "50%" : `${50 - w}%`, width: `${w}%`, background: r.ret >= 0 ? "var(--long)" : "var(--short)" }} />
              </div>
              <span className={cls("r", move(r.ret))}>{pctText(r.ret)}</span>
            </span>
          );
        })}
      </div>
    </Panel>
  );
}

const PANEL_FNS: FnId[] = ["FXC", "WCRS", "ECO", "TOP", "TV", "IMAP", "EQS", "SECT", "MOV", "CORR", "HP", "BTST", "PORT", "FASE", "BLP", "ALRT"];

export function FunctionsPanel(props: { onRun: (code: string) => void }) {
  return (
    <Panel title="FUNKTIONER" meta="skriv koden + Enter" className="col-3" bodyClass="flush">
      <div className="fnlist">
        {FUNCTIONS.filter((f) => PANEL_FNS.includes(f.code)).map((f) => (
          <button key={f.code} type="button" onClick={() => props.onRun(f.code)} title={f.desc}>
            <b>{f.code}</b>
            <span>{f.name}</span>
            <kbd>GO</kbd>
          </button>
        ))}
      </div>
    </Panel>
  );
}

"use client";

// MODEL: brugerens handler over for modellens i samme periode. Alle nøgletal, dommen og opdelingen kommer fra serveren
// (src/lib/personal/model.ts); her tegnes de, og kurverne lægges sammen.

import { useMemo } from "react";
import { cls, dayYear } from "@/lib/format";
import { Profile } from "../drawing/Profile";
import { SpanRows } from "../drawing/SpanRows";
import { Side } from "../drawing";
import { Panel } from "../panels";
import { Cell, phase, range, trades } from "./Compare";
import { defaultAccount } from "./edgeStats";
import { f, money, pct, period, sgnR, signed } from "./format";
import type {
  AnalyzedTrade,
  CurrentTrading,
  Est,
  HowKind,
  ModelCompare,
  ModelStats,
  ModelTrading,
  PersonalReport,
} from "./types";

export const JOURNAL = "journal";
const HOW_TEXT: Record<HowKind, [string, string]> = {
  follow: [
    "Followed the signal",
    "same pair and direction, opened the same day or the day after",
  ],
  late: [
    "Entered later",
    "same direction, while the model was already in the trade",
  ],
  against: ["Against the model", "opposite direction of the model's open trade"],
  alone: ["No signal", "the model had no trade in the pair"],
  other: ["Outside the 20 pairs", "the model does not trade it"],
};

export function ModelPanel(props: {
  report: PersonalReport | null;
  current: CurrentTrading | null | undefined;
  model: ModelTrading | null | undefined;
  onRetry: () => void;
  retrying: boolean;
  /** Kilden, der er valgt øverst på siden */
  picked: string | null;
  onPick: (id: string) => void;
}) {
  const { model, report } = props;
  if (!model) {
    return (
      <Panel id="pk-model" title="You against the model">
        <div className="empty">
          <div className="dim">
            The model&apos;s trades could not be read right now. The rest of the page works as usual.
          </div>
          <button
            className="btn sm pk-cmp-btn"
            disabled={props.retrying}
            onClick={props.onRetry}
          >
            {props.retrying ? "Loading…" : "Try again"}
          </button>
        </div>
      </Panel>
    );
  }

  const accounts = props.current?.accounts ?? [];
  const sources = [
    ...accounts.map((a) => ({
      id: a.id,
      name: a.name,
      label: `${a.name} · ${phase(a.phase)}`,
      cmp: model.accounts[a.id] ?? null,
      trades: a.trades,
    })),
    {
      id: JOURNAL,
      name: "The journal",
      label: "Imported journal",
      cmp: model.journal,
      trades: report?.trades ?? [],
    },
  ].filter((s) => s.cmp);
  const first = defaultAccount(accounts)?.id;
  const src =
    sources.find((s) => s.id === props.picked) ??
    sources.find((s) => s.id === first) ??
    sources[0];

  return (
    <Panel
      id="pk-model"
      title="You against the model"
      meta="your trades against the model's in the same period"
    >
      {!src?.cmp ? (
        <div className="empty">
          <div className="dim">
            You have no closed trades yet. When the first one is closed or a journal is imported, they are set against the model&apos;s here.
          </div>
        </div>
      ) : (
        <>
          <div className="pk-cmp-bar">
            {sources.length > 1 ? (
              <label>
                <span>Trades from</span>
                <select
                  className="inp"
                  value={src.id}
                  onChange={(e) => props.onPick(e.target.value)}
                >
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <b>{src.name}</b>
            )}
            <span className="dim">
              Opened {period(noon(src.cmp.from), noon(src.cmp.to))}
            </span>
          </div>
          <div role="status">
            <p
              className={cls(
                "pk-cmp-v",
                src.cmp.diff.verdict === "too-few" && "few",
              )}
            >
              {verdict(src.cmp)}
            </p>
          </div>
          <Body key={src.id} m={src.cmp} mine={src.trades} asof={model.asof} />
        </>
      )}
    </Panel>
  );
}

/** Midt på dagen, så datoen er den samme i dansk tid */
const noon = (day: string) => `${day}T12:00:00Z`;

function verdict({ diff: d, you, one }: ModelCompare): string {
  const e = d.expR;
  if (d.verdict === "too-few" || !e) {
    const have = `You have ${trades(d.nYou)} with a usable R and the model ${d.nModel}. Each side needs at least ${d.minTrades}.`;
    return you.expR && one.expR
      ? `Too few trades to say whether you or the model is better. Average so far: you ${sgnR(you.expR.value)}, the model ${sgnR(one.expR.value)} per trade. ${have}`
      : `Too few trades to compare. ${have}`;
  }
  if (!e.ci)
    return "No clear difference. The uncertainty cannot be measured, so the results cannot be told apart.";
  const ci = `95% interval ${sgnR(e.ci[0])} to ${sgnR(e.ci[1])}`;
  const by = `${f(Math.abs(e.value), 2)} R`;
  if (d.withheld)
    return `Cannot be decided. The number points to the model doing better (you ${sgnR(e.value)} per trade relative to it, ${ci}), but ${trades(d.movedYou)} with the stop moved to the entry or into profit ${d.movedYou === 1 ? "is" : "are"} missing in your R, and that often pulls your average down.`;
  if (d.verdict === "better")
    return `You did better than the model: on average ${by} more per trade (${ci}).`;
  if (d.verdict === "worse")
    return `The model did better than you: on average you got ${by} less per trade (${ci}).`;
  return `No clear difference. You are ${sgnR(e.value)} per trade from the model on average (${ci}), so it can be chance.`;
}

function Body({
  m,
  mine,
  asof,
}: {
  m: ModelCompare;
  mine: AnalyzedTrade[];
  asof: string;
}) {
  const lines = useMemo(() => {
    const you = mine.flatMap((t) =>
      t.inR && t.r !== null
        ? [{ d: t.closeTime.slice(0, 10), at: t.closeTime, r: t.r }]
        : [],
    );
    you.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return {
      you: sum(you),
      one: sum(
        m.trades.filter((t) => t.one).map((t) => ({ d: t.exit, r: t.r })),
      ),
    };
  }, [m, mine]);
  const signals = m.all.n;

  return (
    <>
      {m.you.expR && m.one.expR && (
        <SpanRows
          label={`Average per trade in R: you ${sgnR(m.you.expR.value)}, the model ${sgnR(m.one.expR.value)}`}
          rows={[
            { name: "You", value: m.you.expR.value, ci: m.you.expR.ci, text: sgnR(m.you.expR.value) },
            { name: "Model", value: m.one.expR.value, ci: m.one.expR.ci, text: sgnR(m.one.expR.value) },
            ...(m.diff.expR ? [{ name: "Difference", value: m.diff.expR.value, ci: m.diff.expR.ci, text: sgnR(m.diff.expR.value), main: true }] : []),
          ]}
          zeroText="0 = breaks even, and for the difference: the same"
        />
      )}
      <div className="pk-cmp-grid">
        <div>
          <Metrics m={m} />
        </div>
        <div>
          <div className="pk-cmp-h">
            <h3>Total result in R</h3>
          </div>
          <DayCurves from={m.from} you={lines.you} one={lines.one} />
        </div>
      </div>
      <div className="pk-scroll">
        <table className="tbl static pk-cmp">
          <caption>Your trades relative to the model</caption>
          <thead>
            <tr>
              <th scope="col">Relation</th>
              <th scope="col">Number</th>
              <th scope="col">Average</th>
              <th scope="col">Net result</th>
            </tr>
          </thead>
          <tbody>
            {m.how
              .filter((h) => h.n > 0)
              .map((h) => (
                <tr key={h.kind}>
                  <th scope="row">
                    {HOW_TEXT[h.kind][0]}
                    <div className="unc pk-mod-n">{HOW_TEXT[h.kind][1]}</div>
                  </th>
                  <Cell
                    v={h.n}
                    unc={h.nWithR < h.n ? `${h.nWithR} in R` : null}
                  />
                  <Cell v={h.avgR === null ? null : sgnR(h.avgR)} />
                  <Cell v={money(h.netUsd, true)} />
                </tr>
              ))}
            <tr>
              <th scope="row">
                Signals you did not take
                <div className="unc pk-mod-n">
                  of the model&apos;s {signals} in the period
                </div>
              </th>
              <Cell v={m.missed.n} />
              <Cell v={m.missed.avgR === null ? null : sgnR(m.missed.avgR)} />
              <Cell v={null} />
            </tr>
          </tbody>
        </table>
      </div>
      {signals > 0 && (
        <details className="pk-mod-list">
          <summary>Show the model&apos;s {trades(signals)} in the period</summary>
          <div
            className="pk-scroll"
            tabIndex={0}
            role="region"
            aria-label="The model's trades in the period"
          >
            <table className="tbl static pk-cmp">
              <thead>
                <tr>
                  <th scope="col">Opened</th>
                  <th scope="col">Closed</th>
                  <th scope="col">Pair</th>
                  <th scope="col">R</th>
                  <th scope="col">One at a time</th>
                  <th scope="col">You took it</th>
                </tr>
              </thead>
              <tbody>
                {[...m.trades].reverse().map((t) => (
                  <tr key={`${t.symbol}${t.entry}`}>
                    <th scope="row">{dayYear(t.entry)}</th>
                    <td>{dayYear(t.exit)}</td>
                    <td>
                      {t.symbol} <Side side={t.side === "buy" ? 1 : -1} label={false} /> {t.side === "buy" ? "Buy" : "Sell"}
                    </td>
                    <Cell v={sgnR(t.r)} />
                    <td>{t.one ? "yes" : "no"}</td>
                    <td>{t.taken ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="pk-cmp-notes">
        <p className="note">
          The model&apos;s trades are calculated on daily prices and were not traded. Its R is after spread, swap and slippage. It has data up to and including {dayYear(asof)}.
          {m.open > 0 &&
            ` ${m.open} of its trades from the period ${m.open === 1 ? "is" : "are"} still open and ${m.open === 1 ? "does" : "do"} not count.`}
        </p>
        <p className="note">
          The period runs from the first to the last trade you opened, and the model&apos;s trades are those opened in the same period. The verdict and the curve use the model with one open trade at a time, where the cheapest is chosen when several signals come on the same day. One per currency and the account&apos;s risk limits are not included.
        </p>
        <p className="note">
          The comparison is in R, because the model has no account size. Numbers with &quot;to&quot; between them are 95% intervals. A short period says almost nothing about who is better, and the numbers must not be used to change the model.
        </p>
      </div>
    </>
  );
}

// ── Nøgletal ───────────────────────────────────────────────────────────────
function Metrics({ m: { you, one, all, diff } }: { m: ModelCompare }) {
  const r2 = (v: number) => f(v, 2);
  const row = (
    label: string,
    get: (s: ModelStats) => number | null,
    show: (v: number) => string,
    delta: (v: number) => string,
  ) => {
    const [a, b, c] = [you, one, all].map(get);
    const cell = (v: number | null) => <Cell v={v === null ? null : show(v)} />;
    return (
      <tr>
        <th scope="row">{label}</th>
        {cell(a)}
        {cell(b)}
        <Cell v={a === null || b === null ? null : delta(a - b)} />
        {cell(c)}
      </tr>
    );
  };
  const mean = (e: Est | null) => (
    <Cell v={e ? sgnR(e.value) : null} unc={range(e, r2)} />
  );
  // Uden handler er summen ikke 0, men ukendt
  const some = (get: (s: ModelStats) => number) => (s: ModelStats) =>
    s.n ? get(s) : null;
  const depth = (v: number) => {
    const s = `${f(Math.abs(v), 2)} R`;
    return /[1-9]/.test(s) ? `${s} ${v > 0 ? "deeper" : "smaller"}` : s;
  };
  return (
    <table
      className="tbl static pk-cmp"
      aria-label="Key numbers: you, the model with one trade at a time, difference and all the model's signals"
    >
      <thead>
        <tr>
          <th scope="col">Key numbers</th>
          <th scope="col">You</th>
          <th scope="col">Model</th>
          <th scope="col">Difference</th>
          <th scope="col">All signals</th>
        </tr>
      </thead>
      <tbody>
        {row(
          "Trades in R",
          (s) => s.n,
          String,
          (v) => signed(v, 0),
        )}
        <tr className="pk-cmp-main">
          <th scope="row">E[R]</th>
          {mean(you.expR)}
          {mean(one.expR)}
          {mean(diff.expR)}
          {mean(all.expR)}
        </tr>
        {row(
          "Win rate",
          (s) => s.win,
          pct,
          (v) => `${signed(v * 100, 0)} pp`,
        )}
        {row(
          "Profit factor",
          (s) => s.pf,
          r2,
          (v) => signed(v, 2),
        )}
        {row(
          "Total R",
          some((s) => s.sumR),
          sgnR,
          sgnR,
        )}
        {row(
          "Max drawdown in R",
          some((s) => s.ddR),
          (v) => `${f(-v, 2)} R`,
          depth,
        )}
      </tbody>
    </table>
  );
}

// ── Kurver ─────────────────────────────────────────────────────────────────
interface Point {
  /** Dage siden 1970 */
  x: number;
  v: number;
}
const dayNo = (d: string) => Date.parse(d) / 864e5;
const dayName = (x: number) => new Date(x * 864e5).toISOString().slice(0, 10);

/** Løbende sum, ét punkt pr. dag: summen, når dagens sidste handel er lukket */
function sum(t: { d: string; r: number }[]): Point[] {
  const byDay = new Map<number, number>();
  let v = 0;
  for (const p of t) byDay.set(dayNo(p.d), (v += p.r));
  return [...byDay].map(([x, v]) => ({ x, v }));
}
/** Begge kurver efter dato, for her er perioden den samme. Trin, fordi resultatet kun ændrer sig, når en handel lukkes. */
function DayCurves({ from, you, one }: { from: string; you: Point[]; one: Point[] }) {
  if (you.length + one.length === 0) return <p className="empty">Neither you nor the model has closed trades with R in the period.</p>;
  const x0 = dayNo(from);
  const x1 = Math.max(x0 + 1, ...you.map((p) => p.x), ...one.map((p) => p.x));
  const days = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i);
  const row = (p: Point[]) => {
    const at = new Map(p.map((q) => [q.x, q.v]));
    let v = 0;
    return days.map((x) => (v = at.get(x) ?? v));
  };
  const end = (p: Point[]) => sgnR(p[p.length - 1]?.v ?? 0);
  return (
    <Profile
      label={`Total result in R by day. You ${end(you)}, the model ${end(one)}.`}
      x={days.map(dayName)}
      series={[
        { name: "You", v: row(you), main: true, step: true },
        { name: "Model", v: row(one), step: true },
      ]}
      refs={[{ y: 0, label: "", kind: "zero" }]}
      fmt={sgnR}
      axis={signed}
      height={240}
    />
  );
}

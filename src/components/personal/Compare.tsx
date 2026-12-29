"use client";

// SAMMENLIGN: den importerede journal over for de lukkede handler på en konto, der handles nu.
// Nøgletal, intervaller og dommen kommer fra serveren; kurver, drawdown og par lægges sammen i edgeStats.ts.

import { useMemo, useState, type ReactNode } from "react";
import { cls, dk } from "@/lib/format";
import { Profile } from "../drawing/Profile";
import { SpanRows } from "../drawing/SpanRows";
import { Panel } from "../panels";
import {
  byPair,
  curve,
  defaultAccount,
  drawdown,
  type PairSide,
  type Unit,
} from "./edgeStats";
import { f, money, pct, period, sgnR, signed, usd } from "./format";
import type {
  CurrentAccount,
  CurrentTrading,
  EdgeDiff,
  Est,
  PersonalReport,
} from "./types";

/** Serverens navne på faserne er allerede de engelske: Challenge, Verification og Funded */
export const phase = (p: string) => p;
const sgnUsd = (v: number) => money(v, true);
export const trades = (n: number) => `${n} ${n === 1 ? "trade" : "trades"}`;
export const range = (e: Est | null | undefined, show: (v: number) => string) =>
  e?.ci ? `${show(e.ci[0])} to ${show(e.ci[1])}` : null;

/** none = intet importeret; pending = handler findes, men rapporten er ikke klar */
export type JournalState = "none" | "pending" | "ok";

export function Compare(props: {
  report: PersonalReport | null;
  journal: JournalState;
  current: CurrentTrading | null | undefined;
  onRetry: () => void;
  retrying: boolean;
  onImport: () => void;
  /** Kilden, der er valgt øverst på siden */
  picked: string | null;
  onPick: (id: string) => void;
}) {
  const [unit, setUnit] = useState<Unit>("R");
  const accounts = props.current?.accounts ?? [];
  const acc =
    accounts.find((a) => a.id === props.picked) ?? defaultAccount(accounts);

  if (!props.current || !acc) {
    return (
      <Panel id="pk-sammenlign" title="Compare">
        <div className="empty">
          {props.current ? (
            <div className="dim">
              You have no account yet. Create one on the Terminal with the code NEW, and{" "}
              {props.journal === "none"
                ? "its closed trades are shown here."
                : "its closed trades are compared with the journal here."}
            </div>
          ) : (
            <>
              <div className="dim">
                Your current accounts could not be read right now. The rest of the page works as usual.
              </div>
              <button
                className="btn sm pk-cmp-btn"
                disabled={props.retrying}
                onClick={props.onRetry}
              >
                {props.retrying ? "Loading…" : "Try again"}
              </button>
            </>
          )}
        </div>
      </Panel>
    );
  }

  const { report, journal } = props;
  const old = report?.summary.n ? report.summary : null;
  const now = acc.summary;
  const none = now.n === 0;

  return (
    <Panel
      id="pk-sammenlign"
      title="Compare"
      meta="your journal against your account now"
    >
      <div className="pk-cmp-bar">
        {accounts.length > 1 ? (
          <label>
            <span>Account</span>
            <select
              className="inp"
              value={acc.id}
              onChange={(e) => props.onPick(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {phase(a.phase)} · {a.summary.n} closed
                </option>
              ))}
            </select>
          </label>
        ) : (
          <b>{acc.name}</b>
        )}
        <span className="dim">
          {phase(acc.phase)} · {usd(acc.acctSize)} · balance {usd(acc.balance)}{" "}
          · {acc.openCount} open
        </span>
      </div>
      {/* Altid på siden, så en skærmlæser får besked, når kontoen skiftes */}
      <div role="status">
        <p
          className={cls(
            "pk-cmp-v",
            !none && old && acc.diff.verdict === "too-few" && "few",
          )}
        >
          {none
            ? `No closed trades on ${acc.name} yet. Trades are added when they are closed.`
            : old
              ? verdictText(acc.diff, old, now)
              : journal === "pending"
                ? "The journal's report is not ready on the server yet, so only the account's numbers are shown here."
                : "No journal is imported, so only the account's numbers are shown here."}
        </p>
      </div>
      {!none && journal === "none" && (
        <button className="btn sm pk-cmp-imp" onClick={props.onImport}>
          Import journal
        </button>
      )}
      {none ? (
        <p className="note">{COVERAGE}</p>
      ) : (
        <Body
          acc={acc}
          report={report}
          old={old}
          unit={unit}
          setUnit={setUnit}
        />
      )}
    </Panel>
  );
}

/** Kontosiden er kun det, der er registreret her. scripts/mt5-journal.mjs og formularen kender kun de 20 valutapar */
const COVERAGE =
  "The account only shows trades registered on this site. That can only be the 20 currency pairs, and MT5 only fills in trades opened after the sync was set up. Gold, indices, crypto, other pairs and older trades can therefore be missing.";

function verdictText(d: EdgeDiff, old: Summary, now: Summary): string {
  const e = d.expR;
  if (d.verdict === "too-few" || !e) {
    const have = `The journal has ${trades(d.nImported)} with a usable R and the account ${d.nCurrent}. Each side needs at least ${d.minTrades}.`;
    return e && old.expR && now.expR
      ? `Too few trades to say whether the difference is real. Average so far: journal ${sgnR(old.expR.value)}, account ${sgnR(now.expR.value)} per trade. ${have}`
      : `Too few trades to compare. ${have}`;
  }
  if (!e.ci)
    return "No clear difference. The uncertainty cannot be measured, so the results cannot be told apart.";
  const ci = `95% interval ${sgnR(e.ci[0])} to ${sgnR(e.ci[1])}`;
  const by = `${f(Math.abs(e.value), 2)} R`;
  if (d.withheld)
    return `Cannot be decided. The number points to better trading now (${sgnR(e.value)} per trade on average, ${ci}), but ${trades(d.movedImported)} with the stop moved to the entry or into profit ${d.movedImported === 1 ? "is" : "are"} missing in the journal's R, and that often pulls the journal's average down.`;
  if (d.verdict === "better")
    return `You trade better now than in the journal: on average ${by} more per trade (${ci}).`;
  if (d.verdict === "worse")
    return `You trade worse now than in the journal: on average ${by} less per trade (${ci}).`;
  return `No clear difference. The difference is ${sgnR(e.value)} per trade on average (${ci}), so it can be chance.`;
}

/** Tæller de samme handler på begge sider, passer hverken forskel eller interval */
const overlaps = (a: Summary, b: Summary) =>
  !!(a.from && a.to && b.from && b.to) &&
  Date.parse(a.from) <= Date.parse(b.to) &&
  Date.parse(b.from) <= Date.parse(a.to);

function Body({
  acc,
  report,
  old,
  unit,
  setUnit,
}: {
  acc: CurrentAccount;
  report: PersonalReport | null;
  old: Summary | null;
  unit: Unit;
  setUnit: (u: Unit) => void;
}) {
  const now = acc.summary;
  const oldTrades = useMemo(() => report?.trades ?? [], [report]);
  const c = useMemo(
    () => ({
      R: [curve(oldTrades, "R"), curve(acc.trades, "R")] as const,
      $: [curve(oldTrades, "$"), curve(acc.trades, "$")] as const,
    }),
    [oldTrades, acc],
  );
  const pairs = useMemo(() => byPair(oldTrades, acc.trades), [oldTrades, acc]);
  const { diff } = acc;
  const noResult = acc.trades.filter((t) =>
    t.flags.includes("no-value"),
  ).length;
  const outOfR = [
    old ? old.n - old.nWithR : 0,
    now.n - now.nWithR,
  ] as const;
  const spans = [
    old && ["Journal", period(old.from, old.to)],
    [acc.name, period(now.from, now.to)],
  ].flatMap((x) => (x && x[1] ? [`${x[0]}: ${x[1]}`] : []));

  return (
    <>
      {spans.length > 0 && <p className="note">{spans.join(" · ")}</p>}
      {old && overlaps(old, now) && (
        <p className="note warn">
          The two periods overlap. If the same trades are in both the journal and the account, they count on both sides and the difference is misleading.
        </p>
      )}
      {now.expR && (
        <SpanRows
          label={`Average per trade in R: ${[old?.expR && `journal ${sgnR(old.expR.value)}`, `now ${sgnR(now.expR.value)}`, diff.expR && `difference ${sgnR(diff.expR.value)}`].filter(Boolean).join(", ")}`}
          rows={[
            ...(old?.expR ? [{ name: "Journal", value: old.expR.value, ci: old.expR.ci, text: sgnR(old.expR.value) }] : []),
            { name: "Now", value: now.expR.value, ci: now.expR.ci, text: sgnR(now.expR.value) },
            ...(old && diff.expR ? [{ name: "Difference", value: diff.expR.value, ci: diff.expR.ci, text: sgnR(diff.expR.value), main: true }] : []),
          ]}
          zeroText={old && diff.expR ? "0 = breaks even, and for the difference: the same" : "0 = breaks even"}
        />
      )}
      <div className="pk-cmp-grid">
        <div>
          <Metrics
            old={old}
            now={now}
            diff={diff}
            dd={{
              R: [drawdown(c.R[0]), drawdown(c.R[1])],
              $: [drawdown(c.$[0]), drawdown(c.$[1])],
            }}
          />
        </div>
        <div>
          <div className="pk-cmp-h">
            <h3>Total result by trade number</h3>
            <span className="seg" role="group" aria-label="Unit">
              {(["R", "$"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  className={cls(unit === u && "on")}
                  aria-pressed={unit === u}
                  onClick={() => setUnit(u)}
                >
                  {u}
                </button>
              ))}
            </span>
          </div>
          <Curves
            unit={unit}
            old={old ? c[unit][0] : null}
            now={c[unit][1]}
          />
          {unit === "R" && outOfR[0] + outOfR[1] > 0 && (
            <p className="note">
              Without a usable R and therefore not in the curve:{" "}
              {old ? `${outOfR[0]} from the journal, ` : ""}
              {outOfR[1]} from the account. This includes trades of 0.01 lots or under 1 minute.
            </p>
          )}
        </div>
      </div>
      <div className="pk-scroll">
        <table className="tbl static pk-cmp">
          <caption>
            By pair · {unit === "R" ? "Average R" : "Net result in dollars"}
          </caption>
          <thead>
            <tr>
              <th scope="col">Pair</th>
              {old && <th scope="col">Journal</th>}
              <th scope="col">Now</th>
              {old && <th scope="col">Difference</th>}
            </tr>
          </thead>
          <tbody>
            {pairs.map((p) => {
              const v = (s: PairSide | null) =>
                s ? (unit === "R" ? s.avgR : s.netUsd) : null;
              const show = unit === "R" ? (x: number) => sgnR(x) : sgnUsd;
              const a = v(p.journal);
              const b = v(p.now);
              const cell = (s: PairSide | null, x: number | null) => (
                <Cell
                  v={x === null ? null : show(x)}
                  unc={s ? `${trades(s.n)} · ${pct(s.win)} won` : null}
                />
              );
              return (
                <tr key={p.symbol}>
                  <th scope="row">{p.symbol}</th>
                  {old && cell(p.journal, a)}
                  {cell(p.now, b)}
                  {old && (
                    <Cell v={a === null || b === null ? null : show(b - a)} />
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="pk-cmp-notes">
        <p className="note">
          Numbers with &quot;to&quot; between them are 95% intervals.
          {old && " Difference is now minus journal, calculated before rounding."} E[R], win rate and profit factor only use trades with a usable R, while the percentage won by pair counts all trades above $0. Only closed trades are included.
        </p>
        <p className="note">
          {old && "Compare E[R] where you can. "}
          Net result and drawdown depend on the number of trades, and amounts in $ depend on the size of the account
          {report && old
            ? ` (the journal is calculated on ${usd(report.account.size)}${report.account.assumed ? ", assumed" : ""}, ${acc.name} is ${usd(acc.acctSize)})`
            : ""}
          . A single pair with few trades says almost nothing.
        </p>
        <p className="note">{COVERAGE}</p>
        {old && (
          <p className="note">
            R is not measured in quite the same way: the journal only has the last stop, while the account uses the risk registered with the trade. If a stop was tightened along the way, the journal&apos;s R is too large for both gains and losses. If it was moved further away, R is too small. Trades where the stop was moved to the entry or into profit ({diff.movedImported} in the journal), or that were closed exactly at the entry, are left out of R in the journal but count on the account. That often makes the journal&apos;s average too low.
          </p>
        )}
        <p className="note">
          Results you typed in yourself are used as they are and can lack swap and commission. The account&apos;s risk in % is calculated back from the balance now and can be slightly off.
        </p>
        {noResult > 0 && (
          <p className="note">
            {noResult} closed {noResult === 1 ? "trade" : "trades"} on {acc.name} {noResult === 1 ? "lacks" : "lack"} a registered result or a risk and {noResult === 1 ? "is" : "are"} not counted in R. Without a result, a trade counts as $0.
          </p>
        )}
        {now.n + acc.openCount >= 500 && (
          <p className="note">
            Only the account&apos;s 500 newest trades are included.
          </p>
        )}
      </div>
    </>
  );
}

// ── Nøgletal ───────────────────────────────────────────────────────────────
export function Cell({ v, unc }: { v: ReactNode; unc?: string | null }) {
  return (
    <td>
      <b>
        {v ?? (
          <>
            <span aria-hidden>–</span>
            <span className="pk-cmp-sr">no number</span>
          </>
        )}
      </b>
      {unc && <div className="unc">{unc}</div>}
    </td>
  );
}

type Summary = CurrentAccount["summary"];
type Two = readonly [number | null, number | null];

function Metrics(props: {
  old: Summary | null;
  now: Summary;
  diff: EdgeDiff;
  dd: { R: Two; $: Two };
}) {
  const { old, now, diff, dd } = props;
  const row = (
    label: string,
    [a, b]: Two,
    show: (v: number) => string,
    delta: (v: number) => string,
    unc?: [string | null, string | null],
  ) => (
    <tr>
      <th scope="row">{label}</th>
      {old && <Cell v={a === null ? null : show(a)} unc={unc?.[0]} />}
      <Cell v={b === null ? null : show(b)} unc={unc?.[1]} />
      {old && <Cell v={a === null || b === null ? null : delta(b - a)} />}
    </tr>
  );
  const plus = (d: number) => (v: number) => signed(v, d);
  const count = (v: number) => dk(v);
  const est = (
    k: "win" | "pf",
    show: (v: number) => string,
  ): [string | null, string | null] => [
    range(old?.[k], show),
    range(now[k], show),
  ];
  const fall = (v: number) => `${f(-v, 2)} R`;
  // Retningen skrives kun, når det afrundede tal ikke er nul
  const depth = (show: (v: number) => string) => (v: number) => {
    const s = show(Math.abs(v));
    return /[1-9]/.test(s) ? `${s} ${v > 0 ? "deeper" : "smaller"}` : s;
  };
  const share = (v: number) => `${plus(0)(v * 100)} pp`;
  const r2 = (v: number) => f(v, 2);
  const risk = (s: Summary | null) =>
    s?.riskPct
      ? `min ${f(s.riskPct.min, 2)} · max ${f(s.riskPct.max, 2)}`
      : null;
  return (
    <table
      className="tbl static pk-cmp"
      aria-label={
        old ? "Key numbers: journal, now and difference" : "Key numbers for the account now"
      }
    >
      <thead>
        <tr>
          <th scope="col">Key numbers</th>
          {old && <th scope="col">Journal</th>}
          <th scope="col">Now</th>
          {old && <th scope="col">Difference</th>}
        </tr>
      </thead>
      <tbody>
        {row("Trades", [old?.n ?? null, now.n], count, (v) => `${v > 0 ? "+" : ""}${count(v)}`, [
          old && `${old.nWithR} in R`,
          `${now.nWithR} in R`,
        ])}
        <tr className="pk-cmp-main">
          <th scope="row">E[R]</th>
          {old && (
            <Cell
              v={old.expR ? sgnR(old.expR.value) : null}
              unc={range(old.expR, r2)}
            />
          )}
          <Cell
            v={now.expR ? sgnR(now.expR.value) : null}
            unc={range(now.expR, r2)}
          />
          {old && (
            <Cell
              v={diff.expR ? sgnR(diff.expR.value) : null}
              unc={range(diff.expR, r2)}
            />
          )}
        </tr>
        {row(
          "Win rate",
          [old?.win?.value ?? null, now.win?.value ?? null],
          pct,
          share,
          est("win", (v) => f(v * 100, 0)),
        )}
        {row(
          "Profit factor",
          [old?.pf?.value ?? null, now.pf?.value ?? null],
          (v) => f(v, 2),
          plus(2),
          est("pf", (v) => f(v, 2)),
        )}
        {row(
          "Max drawdown in R",
          dd.R,
          fall,
          depth((v) => `${f(v, 2)} R`),
        )}
        {row("Max drawdown in $", dd.$, (v) => money(-v), depth(money))}
        {row("Net result", [old?.netUsd ?? null, now.netUsd], sgnUsd, sgnUsd)}
        {row(
          "Trades per month",
          [old?.tradesPerMonth ?? null, now.tradesPerMonth],
          (v) => f(v, 1),
          plus(1),
        )}
        {row(
          "Risk (median)",
          [old?.riskPct?.median ?? null, now.riskPct?.median ?? null],
          (v) => `${f(v, 2)}%`,
          (v) => `${plus(2)(v)} pp`,
          [risk(old), risk(now)],
        )}
        {row(
          "Top 3 share",
          [old?.top3Share ?? null, now.top3Share],
          pct,
          share,
          [old && "of gains", "of gains"],
        )}
      </tbody>
    </table>
  );
}

// ── Kurver ─────────────────────────────────────────────────────────────────
/** Begge kurver starter i 0 før første handel. x = handel nr., fordi perioderne sjældent er de samme */
function Curves({ unit, old, now }: { unit: Unit; old: number[] | null; now: number[] }) {
  const n = Math.max(old?.length ?? 0, now.length);
  if (n < 1) return <p className="empty">No trades with a usable R yet. Switch to $ to see the curve in dollars.</p>;
  const show = unit === "R" ? (v: number) => sgnR(v) : sgnUsd;
  const row = (c: number[]) => Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : (c[i - 1] ?? null)));
  const lines = [...(old?.length ? [{ name: "Journal", c: old }] : []), ...(now.length ? [{ name: "Now", c: now }] : [])];
  const ends = lines.map((l) => `${l.name}: ${show(l.c[l.c.length - 1])} after ${trades(l.c.length)}`).join(". ");
  return (
    <Profile
      label={`Total result in ${unit}. ${ends}.`}
      x={Array.from({ length: n + 1 }, (_, i) => String(i))}
      xName="After trade"
      series={lines.map((l) => ({ name: l.name, v: row(l.c), main: l.name === "Now", step: true }))}
      refs={[{ y: 0, label: "", kind: "zero" }]}
      fmt={show}
      axis={unit === "R" ? (v, d) => signed(v, d) : (v) => money(v)}
      height={240}
    />
  );
}

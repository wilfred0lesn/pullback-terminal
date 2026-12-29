"use client";

// SAMMENLIGN: den importerede journal over for de lukkede handler på en konto, der handles nu.
// Nøgletal, intervaller og dommen kommer fra serveren; kurver, drawdown og par lægges sammen i edgeStats.ts.

import { useMemo, useRef, useState, type ReactNode } from "react";
import { cls } from "@/lib/format";
import { useSize } from "../charts";
import { Panel } from "../panels";
import {
  byPair,
  curve,
  defaultAccount,
  drawdown,
  ticks,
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

const PHASE: Record<string, string> = {
  Challenge: "FASE 1",
  Verification: "FASE 2",
  Funded: "FUNDED",
};
export const phase = (p: string) => PHASE[p] ?? p.toUpperCase();
const sgnUsd = (v: number) => money(v, true);
export const trades = (n: number) => `${n} ${n === 1 ? "handel" : "handler"}`;
export const range = (e: Est | null | undefined, show: (v: number) => string) =>
  e?.ci ? `[${show(e.ci[0])} – ${show(e.ci[1])}]` : null;

/** none = intet importeret; pending = handler findes, men rapporten er ikke klar */
export type JournalState = "none" | "pending" | "ok";

export function Compare(props: {
  report: PersonalReport | null;
  journal: JournalState;
  current: CurrentTrading | null | undefined;
  onRetry: () => void;
  retrying: boolean;
  onImport: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [unit, setUnit] = useState<Unit>("R");
  const accounts = props.current?.accounts ?? [];
  const acc =
    accounts.find((a) => a.id === picked) ?? defaultAccount(accounts);

  if (!props.current || !acc) {
    return (
      <Panel id="pk-sammenlign" title="SAMMENLIGN">
        <div className="empty">
          {props.current ? (
            <div className="dim">
              Du har ingen konto endnu. Opret den på FX-siden med koden NY, så{" "}
              {props.journal === "none"
                ? "vises dens lukkede handler her."
                : "sammenlignes dens lukkede handler med journalen her."}
            </div>
          ) : (
            <>
              <div className="dim">
                Dine nuværende konti kunne ikke læses lige nu. Resten af siden
                virker som normalt.
              </div>
              <button
                className="btn sm pk-cmp-btn"
                disabled={props.retrying}
                onClick={props.onRetry}
              >
                {props.retrying ? "HENTER…" : "PRØV IGEN"}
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
      title="SAMMENLIGN"
      meta="din journal mod din konto nu"
    >
      <div className="pk-cmp-bar">
        {accounts.length > 1 ? (
          <label>
            <span>KONTO</span>
            <select
              className="inp"
              value={acc.id}
              onChange={(e) => setPicked(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {phase(a.phase)} · {a.summary.n} lukkede
                </option>
              ))}
            </select>
          </label>
        ) : (
          <b>{acc.name}</b>
        )}
        <span className="dim">
          {phase(acc.phase)} · {usd(acc.acctSize)} · balance {usd(acc.balance)}{" "}
          · {acc.openCount} {acc.openCount === 1 ? "åben" : "åbne"}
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
            ? `Ingen lukkede handler på ${acc.name} endnu. Handlerne kommer med, når de er lukket.`
            : old
              ? verdictText(acc.diff, old, now)
              : journal === "pending"
                ? "Journalens rapport er ikke klar på serveren endnu, så her står kun kontoens tal."
                : "Ingen journal er indlæst, så her står kun kontoens tal."}
        </p>
      </div>
      {!none && journal === "none" && (
        <button className="btn sm pk-cmp-imp" onClick={props.onImport}>
          INDLÆS JOURNAL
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
  "Kontoen viser kun de handler, der er registreret her på siden. Det kan kun være de 20 valutapar, og MT5 udfylder kun handler, der er åbnet, efter synkroniseringen blev sat op. Guld, indeks, krypto, andre par og ældre handler kan derfor mangle.";

function verdictText(d: EdgeDiff, old: Summary, now: Summary): string {
  const e = d.expR;
  if (d.verdict === "too-few" || !e) {
    const have = `Journalen har ${trades(d.nImported)} med brugbar R og kontoen ${d.nCurrent}. Der skal være mindst ${d.minTrades} på hver side.`;
    return e && old.expR && now.expR
      ? `For få handler til at sige, om forskellen er reel. Snit indtil nu: journal ${sgnR(old.expR.value)}, konto ${sgnR(now.expR.value)} pr. handel. ${have}`
      : `For få handler til at sammenligne. ${have}`;
  }
  if (!e.ci)
    return "Ingen tydelig forskel. Usikkerheden kan ikke beregnes, så resultaterne kan ikke skilles ad.";
  const ci = `95 %-interval ${sgnR(e.ci[0])} til ${sgnR(e.ci[1])}`;
  const by = `${f(Math.abs(e.value), 2)}R`;
  if (d.withheld)
    return `Kan ikke afgøres. Tallet peger på bedre handel nu (${sgnR(e.value)} pr. handel i snit, ${ci}), men ${trades(d.movedImported)} med SL flyttet til entry eller i plus mangler i journalens R, og det trækker ofte journalens snit ned.`;
  if (d.verdict === "better")
    return `Du handler bedre nu end i journalen: i snit ${by} mere pr. handel (${ci}).`;
  if (d.verdict === "worse")
    return `Du handler dårligere nu end i journalen: i snit ${by} mindre pr. handel (${ci}).`;
  return `Ingen tydelig forskel. Forskellen er ${sgnR(e.value)} pr. handel i snit (${ci}), så den kan være tilfældig.`;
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
          Perioderne overlapper. Er de samme handler både i journalen og på
          kontoen, tæller de med på begge sider, og forskellen bliver
          misvisende.
        </p>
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
            <h3>SAMLET RESULTAT EFTER HANDEL NR.</h3>
            <span className="seg" role="group" aria-label="Enhed">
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
              Uden brugbar R og derfor ikke med i kurven:{" "}
              {old ? `${outOfR[0]} fra journalen, ` : ""}
              {outOfR[1]} fra kontoen. Det gælder også handler på 0.01 lot eller
              under 1 minut.
            </p>
          )}
        </div>
      </div>
      <div className="pk-scroll">
        <table className="tbl static pk-cmp">
          <caption>
            PR. PAR · {unit === "R" ? "GENNEMSNITLIG R" : "NETTO I $"}
          </caption>
          <thead>
            <tr>
              <th scope="col">PAR</th>
              {old && <th scope="col">JOURNAL</th>}
              <th scope="col">NU</th>
              {old && <th scope="col">FORSKEL</th>}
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
                  unc={s ? `${s.n} stk. · ${pct(s.win)} vundet` : null}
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
          Tal i [klammer] er 95 %-intervaller.
          {old && " Forskel er nu minus journal, regnet før afrunding."} E[R],
          vindere og profit factor bruger kun handler med brugbar R, mens
          procenten vundet pr. par tæller alle handler over $0. Kun lukkede
          handler er med.
        </p>
        <p className="note">
          {old && "Sammenlign helst E[R]. "}
          Netto og drawdown afhænger af antallet af handler, og beløb i $
          afhænger af kontoens størrelse
          {report && old
            ? ` (journalen er regnet på ${usd(report.account.size)}${report.account.assumed ? ", antaget" : ""}, ${acc.name} er på ${usd(acc.acctSize)})`
            : ""}
          . Et enkelt par med få handler siger næsten intet.
        </p>
        <p className="note">{COVERAGE}</p>
        {old && (
          <p className="note">
            R måles ikke helt ens: journalen har kun det sidste SL, mens kontoen
            bruger den risiko, der blev registreret med handlen. Er et SL
            strammet undervejs, bliver journalens R for stort for både gevinster
            og tab. Er det flyttet længere væk, bliver R for lille. Handler, hvor
            SL er flyttet til entry eller i plus ({diff.movedImported} i
            journalen), eller som er lukket præcis på entry, er udeladt af R i
            journalen, men tæller med på kontoen. Det gør ofte journalens snit
            for lavt.
          </p>
        )}
        <p className="note">
          Resultater, du selv har skrevet ind, bruges, som de står, og kan mangle
          swap og kommission. Kontoens risiko i % er regnet tilbage fra balancen
          nu og kan være lidt forskudt.
        </p>
        {noResult > 0 && (
          <p className="note">
            {noResult} {noResult === 1 ? "lukket handel" : "lukkede handler"} på{" "}
            {acc.name} mangler et registreret resultat eller en risiko og er ikke
            med i R. Uden resultat tæller en handel som $0.
          </p>
        )}
        {now.n + acc.openCount >= 500 && (
          <p className="note">
            Kun kontoens 500 nyeste handler er med.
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
            <span className="pk-cmp-sr">ingen tal</span>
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
  const count = (v: number) => v.toLocaleString("en-US");
  const est = (
    k: "win" | "pf",
    show: (v: number) => string,
  ): [string | null, string | null] => [
    range(old?.[k], show),
    range(now[k], show),
  ];
  const fall = (v: number) => `${f(-v, 2)}R`;
  // Retningen skrives kun, når det afrundede tal ikke er nul
  const depth = (show: (v: number) => string) => (v: number) => {
    const s = show(Math.abs(v));
    return /[1-9]/.test(s) ? `${s} ${v > 0 ? "dybere" : "mindre"}` : s;
  };
  const share = (v: number) => `${plus(0)(v * 100)} pp`;
  const r2 = (v: number) => f(v, 2);
  const risk = (s: Summary | null) =>
    s?.riskPct
      ? `min ${f(s.riskPct.min, 2)} · maks ${f(s.riskPct.max, 2)}`
      : null;
  return (
    <table
      className="tbl static pk-cmp"
      aria-label={
        old ? "Nøgletal: journal, nu og forskel" : "Nøgletal for kontoen nu"
      }
    >
      <thead>
        <tr>
          <th scope="col">NØGLETAL</th>
          {old && <th scope="col">JOURNAL</th>}
          <th scope="col">NU</th>
          {old && <th scope="col">FORSKEL</th>}
        </tr>
      </thead>
      <tbody>
        {row("HANDLER", [old?.n ?? null, now.n], count, (v) => `${v > 0 ? "+" : ""}${count(v)}`, [
          old && `${old.nWithR} i R`,
          `${now.nWithR} i R`,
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
          "VINDERE",
          [old?.win?.value ?? null, now.win?.value ?? null],
          pct,
          share,
          est("win", (v) => f(v * 100, 0)),
        )}
        {row(
          "PROFIT FACTOR",
          [old?.pf?.value ?? null, now.pf?.value ?? null],
          (v) => f(v, 2),
          plus(2),
          est("pf", (v) => f(v, 2)),
        )}
        {row(
          "MAKS. DRAWDOWN I R",
          dd.R,
          fall,
          depth((v) => `${f(v, 2)}R`),
        )}
        {row("MAKS. DRAWDOWN I $", dd.$, (v) => money(-v), depth(money))}
        {row("NETTO", [old?.netUsd ?? null, now.netUsd], sgnUsd, sgnUsd)}
        {row(
          "HANDLER/MÅNED",
          [old?.tradesPerMonth ?? null, now.tradesPerMonth],
          (v) => f(v, 1),
          plus(1),
        )}
        {row(
          "RISIKO (MEDIAN)",
          [old?.riskPct?.median ?? null, now.riskPct?.median ?? null],
          (v) => `${f(v, 2)}%`,
          (v) => `${plus(2)(v)} pp`,
          [risk(old), risk(now)],
        )}
        {row(
          "TOP-3 ANDEL",
          [old?.top3Share ?? null, now.top3Share],
          pct,
          share,
          [old && "af gevinsten", "af gevinsten"],
        )}
      </tbody>
    </table>
  );
}

// ── Kurver ─────────────────────────────────────────────────────────────────
const H = 220;
const PAD = { r: 10, t: 10, b: 28 };

/** Begge kurver starter i 0 før første handel. x = handel nr., fordi perioderne sjældent er de samme */
function Curves({
  unit,
  old,
  now,
}: {
  unit: Unit;
  old: number[] | null;
  now: number[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  const [at, setAt] = useState<number | null>(null);
  const a = [0, ...(old ?? [])];
  const b = [0, ...now];
  const n = Math.max(a.length, b.length) - 1;
  const show = unit === "R" ? (v: number) => sgnR(v) : sgnUsd;
  const hover = at === null ? null : Math.min(at, n);

  const ys = ticks(Math.min(...a, ...b), Math.max(...a, ...b));
  const lo = ys[0];
  const hi = ys[ys.length - 1];
  const step = ys[1] - ys[0];
  const label = (v: number) =>
    unit === "R" ? `${f(v, step < 0.1 ? 2 : step < 1 ? 1 : 0)}R` : money(v);
  // Plads til den længste aksetekst (9 px fast bredde), ellers mister store beløb fortegn og $
  const left = Math.max(
    46,
    Math.ceil(Math.max(...ys.map((v) => label(v).length)) * 5.5) + 8,
  );
  const X = (i: number) => left + (i / n) * (w - left - PAD.r);
  const Y = (v: number) =>
    PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const xs = ticks(0, n, Math.max(1, Math.min(n, w < 420 ? 4 : 8))).filter(
    (x) => x <= n && Number.isInteger(x),
  );
  const path = (c: number[]) =>
    c
      .map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`)
      .join("");
  const end = (c: number[]) => show(c[c.length - 1]);
  const lines = [
    { name: "JOURNAL", cl: "old", c: a },
    { name: "NU", cl: "now", c: b },
  ].filter((l) => l.c.length > 1);
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((x - left) / (w - left - PAD.r)) * n);
    setAt(Math.max(0, Math.min(n, i)));
  };

  const ends = lines
    .map((l) => `${l.name}: ${end(l.c)} efter ${trades(l.c.length - 1)}`)
    .join(". ");
  const key = (e: React.KeyboardEvent) => {
    const i = hover ?? n;
    const to = {
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      Home: 0,
      End: n,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(n, to)));
  };

  return (
    <>
      {n > 0 && (
        <div className="legend pk-cmp-leg">
          <span>
            {hover === null ? "Til sidst" : `Efter handel ${hover}`}
          </span>
          {lines.map((l) => (
            <span key={l.name}>
              <svg width={22} height={8} aria-hidden>
                <line x1={0} x2={22} y1={4} y2={4} className={l.cl} />
              </svg>
              {l.name}{" "}
              <b>
                {hover === null
                  ? end(l.c)
                  : hover < l.c.length
                    ? show(l.c[hover])
                    : "–"}
              </b>
            </span>
          ))}
        </div>
      )}
      {/* Boksen skal altid være der: useSize måler kun det element, der findes ved første visning */}
      <div
        ref={ref}
        className="pk-cmp-chart"
        style={{ height: n > 0 ? H : undefined }}
        {...(n > 0 && {
          tabIndex: 0,
          role: "slider",
          "aria-label": `Samlet resultat i ${unit}. ${ends}. Handel nr.`,
          "aria-valuemin": 0,
          "aria-valuemax": n,
          "aria-valuenow": hover ?? n,
          "aria-valuetext": `Efter handel ${hover ?? n}: ${lines.map((l) => `${l.name} ${(hover ?? n) < l.c.length ? show(l.c[hover ?? n]) : "ingen tal"}`).join(", ")}`,
          onKeyDown: key,
          onBlur: () => setAt(null),
        })}
      >
        {n < 1 && (
          <div className="empty">
            <div className="dim">
              Ingen handler med brugbar R endnu. Skift til $ for at se kurven i
              dollar.
            </div>
          </div>
        )}
        {n > 0 && w > 60 && (
          <svg
            width={w}
            height={H}
            aria-hidden
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={() => setAt(null)}
          >
            {ys.map((v) => (
              <g key={v}>
                <line
                  x1={left}
                  x2={w - PAD.r}
                  y1={Y(v)}
                  y2={Y(v)}
                  className={cls("grid", Math.abs(v) < step / 2 && "zero")}
                />
                <text x={left - 5} y={Y(v) + 3} textAnchor="end">
                  {label(v)}
                </text>
              </g>
            ))}
            {xs.map((x) => (
              <text key={x} x={X(x)} y={H - 15} textAnchor="middle">
                {x}
              </text>
            ))}
            <text x={w - PAD.r} y={H - 3} textAnchor="end">
              handel nr.
            </text>
            {hover !== null && (
              <line
                x1={X(hover)}
                x2={X(hover)}
                y1={PAD.t}
                y2={H - PAD.b}
                className="cross"
              />
            )}
            {lines.map((l) => (
              <path key={l.name} d={path(l.c)} className={l.cl} />
            ))}
            {lines.map((l) => {
              const i = hover ?? l.c.length - 1;
              return i < l.c.length ? (
                <circle
                  key={l.name}
                  cx={X(i)}
                  cy={Y(l.c[i])}
                  r={4}
                  className={l.cl}
                />
              ) : null;
            })}
          </svg>
        )}
      </div>
    </>
  );
}

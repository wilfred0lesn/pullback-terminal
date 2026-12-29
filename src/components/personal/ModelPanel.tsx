"use client";

// MODEL: brugerens handler over for modellens i samme periode. Alle nøgletal, dommen og opdelingen kommer fra serveren
// (src/lib/personal/model.ts); her tegnes de, og kurverne lægges sammen.

import { useMemo, useRef, useState } from "react";
import { cls } from "@/lib/format";
import { useSize } from "../charts";
import { Panel } from "../panels";
import { Cell, phase, range, trades } from "./Compare";
import { defaultAccount, ticks } from "./edgeStats";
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

const JOURNAL = "journal";
const HOW_TEXT: Record<HowKind, [string, string]> = {
  follow: [
    "FULGTE SIGNALET",
    "samme par og retning, åbnet samme dag eller dagen efter",
  ],
  late: [
    "KOM IND SENERE",
    "samme retning, mens modellen allerede var i handlen",
  ],
  against: ["MOD MODELLEN", "modsat retning af modellens åbne handel"],
  alone: ["UDEN SIGNAL", "modellen havde ingen handel i parret"],
  other: ["ANDET END DE 20 PAR", "modellen handler det ikke"],
};

export function ModelPanel(props: {
  report: PersonalReport | null;
  current: CurrentTrading | null | undefined;
  model: ModelTrading | null | undefined;
  onRetry: () => void;
  retrying: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const { model, report } = props;
  if (!model) {
    return (
      <Panel id="pk-model" title="DIG MOD MODELLEN">
        <div className="empty">
          <div className="dim">
            Modellens handler kunne ikke læses lige nu. Resten af siden virker
            som normalt.
          </div>
          <button
            className="btn sm pk-cmp-btn"
            disabled={props.retrying}
            onClick={props.onRetry}
          >
            {props.retrying ? "HENTER…" : "PRØV IGEN"}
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
      name: "Journalen",
      label: "Importeret journal",
      cmp: model.journal,
      trades: report?.trades ?? [],
    },
  ].filter((s) => s.cmp);
  const first = defaultAccount(accounts)?.id;
  const src =
    sources.find((s) => s.id === picked) ??
    sources.find((s) => s.id === first) ??
    sources[0];

  return (
    <Panel
      id="pk-model"
      title="DIG MOD MODELLEN"
      meta="dine handler mod modellens i samme periode"
    >
      {!src?.cmp ? (
        <div className="empty">
          <div className="dim">
            Du har ingen lukkede handler endnu. Når den første er lukket eller
            en journal er indlæst, sættes de op mod modellens her.
          </div>
        </div>
      ) : (
        <>
          <div className="pk-cmp-bar">
            {sources.length > 1 ? (
              <label>
                <span>HANDLER FRA</span>
                <select
                  className="inp"
                  value={src.id}
                  onChange={(e) => setPicked(e.target.value)}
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
              Åbnet {period(noon(src.cmp.from), noon(src.cmp.to))}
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
    const have = `Du har ${trades(d.nYou)} med brugbar R og modellen ${d.nModel}. Der skal være mindst ${d.minTrades} på hver side.`;
    return you.expR && one.expR
      ? `For få handler til at sige, om du eller modellen er bedst. Snit indtil nu: dig ${sgnR(you.expR.value)}, modellen ${sgnR(one.expR.value)} pr. handel. ${have}`
      : `For få handler til at sammenligne. ${have}`;
  }
  if (!e.ci)
    return "Ingen tydelig forskel. Usikkerheden kan ikke beregnes, så resultaterne kan ikke skilles ad.";
  const ci = `95 %-interval ${sgnR(e.ci[0])} til ${sgnR(e.ci[1])}`;
  const by = `${f(Math.abs(e.value), 2)}R`;
  if (d.withheld)
    return `Kan ikke afgøres. Tallet peger på, at modellen klarede sig bedst (du ${sgnR(e.value)} pr. handel i forhold til den, ${ci}), men ${trades(d.movedYou)} med SL flyttet til entry eller i plus mangler i din R, og det trækker ofte dit snit ned.`;
  if (d.verdict === "better")
    return `Du klarede dig bedre end modellen: i snit ${by} mere pr. handel (${ci}).`;
  if (d.verdict === "worse")
    return `Modellen klarede sig bedre end dig: du fik i snit ${by} mindre pr. handel (${ci}).`;
  return `Ingen tydelig forskel. Du ligger ${sgnR(e.value)} pr. handel fra modellen i snit (${ci}), så det kan være tilfældigt.`;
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
      <div className="pk-cmp-grid">
        <div>
          <Metrics m={m} />
        </div>
        <div>
          <div className="pk-cmp-h">
            <h3>SAMLET RESULTAT I R</h3>
          </div>
          <DayCurves from={m.from} you={lines.you} one={lines.one} />
        </div>
      </div>
      <div className="pk-scroll">
        <table className="tbl static pk-cmp">
          <caption>DINE HANDLER I FORHOLD TIL MODELLEN</caption>
          <thead>
            <tr>
              <th scope="col">FORHOLD</th>
              <th scope="col">ANTAL</th>
              <th scope="col">SNIT</th>
              <th scope="col">NETTO</th>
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
                    unc={h.nWithR < h.n ? `${h.nWithR} i R` : null}
                  />
                  <Cell v={h.avgR === null ? null : sgnR(h.avgR)} />
                  <Cell v={money(h.netUsd, true)} />
                </tr>
              ))}
            <tr>
              <th scope="row">
                SIGNALER, DU IKKE TOG
                <div className="unc pk-mod-n">
                  af modellens {signals} i perioden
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
          <summary>Vis modellens {trades(signals)} i perioden</summary>
          <div
            className="pk-scroll"
            tabIndex={0}
            role="region"
            aria-label="Modellens handler i perioden"
          >
            <table className="tbl static pk-cmp">
              <thead>
                <tr>
                  <th scope="col">ÅBNET</th>
                  <th scope="col">LUKKET</th>
                  <th scope="col">PAR</th>
                  <th scope="col">R</th>
                  <th scope="col">ÉN AD GANGEN</th>
                  <th scope="col">DU TOG DEN</th>
                </tr>
              </thead>
              <tbody>
                {[...m.trades].reverse().map((t) => (
                  <tr key={`${t.symbol}${t.entry}`}>
                    <th scope="row">{t.entry}</th>
                    <td>{t.exit}</td>
                    <td>
                      {t.symbol} {t.side === "buy" ? "KØB" : "SALG"}
                    </td>
                    <Cell v={sgnR(t.r)} />
                    <td>{t.one ? "ja" : "nej"}</td>
                    <td>{t.taken ? "ja" : "nej"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="pk-cmp-notes">
        <p className="note">
          Modellens handler er beregnet på daglige kurser og ikke handlet. Dens
          R er efter spread, swap og slippage. Den har data til og med {asof}.
          {m.open > 0 &&
            ` ${m.open} af dens handler fra perioden er stadig ${m.open === 1 ? "åben" : "åbne"} og tæller ikke med.`}
        </p>
        <p className="note">
          Perioden går fra din første til din sidste åbning, og modellens
          handler er dem, der blev åbnet i samme periode. Dommen og kurven
          bruger modellen med én åben handel ad gangen, hvor den billigste
          vælges, når flere signaler kommer samme dag. Én pr. valuta og kontoens
          risikogrænser er ikke regnet med.
        </p>
        <p className="note">
          Sammenligningen er i R, fordi modellen ikke har en kontostørrelse. Tal
          i [klammer] er 95 %-intervaller. En kort periode siger næsten intet
          om, hvem der er bedst, og tallene må ikke bruges til at ændre
          modellen.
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
    const s = `${f(Math.abs(v), 2)}R`;
    return /[1-9]/.test(s) ? `${s} ${v > 0 ? "dybere" : "mindre"}` : s;
  };
  return (
    <table
      className="tbl static pk-cmp"
      aria-label="Nøgletal: dig, modellen med én handel ad gangen, forskel og alle modellens signaler"
    >
      <thead>
        <tr>
          <th scope="col">NØGLETAL</th>
          <th scope="col">DIG</th>
          <th scope="col">MODEL</th>
          <th scope="col">FORSKEL</th>
          <th scope="col">ALLE SIGNALER</th>
        </tr>
      </thead>
      <tbody>
        {row(
          "HANDLER I R",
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
          "VINDERE",
          (s) => s.win,
          pct,
          (v) => `${signed(v * 100, 0)} pp`,
        )}
        {row(
          "PROFIT FACTOR",
          (s) => s.pf,
          r2,
          (v) => signed(v, 2),
        )}
        {row(
          "SAMLET R",
          some((s) => s.sumR),
          sgnR,
          sgnR,
        )}
        {row(
          "MAKS. DRAWDOWN I R",
          some((s) => s.ddR),
          (v) => `${f(-v, 2)}R`,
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
/** Summen ved udgangen af dag x; 0 før den første lukkede handel */
const valueAt = (p: Point[], x: number) =>
  p.reduce((v, q) => (q.x <= x ? q.v : v), 0);

const H = 220;
const PAD = { l: 46, r: 10, t: 10, b: 24 };

/** Begge kurver efter dato, for her er perioden den samme. Trin, fordi resultatet kun ændrer sig, når en handel lukkes. */
function DayCurves({
  from,
  you,
  one,
}: {
  from: string;
  you: Point[];
  one: Point[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w } = useSize(ref);
  const [at, setAt] = useState<number | null>(null);
  const x0 = dayNo(from);
  const x1 = Math.max(x0 + 1, ...you.map((p) => p.x), ...one.map((p) => p.x));
  const lines = [
    { name: "MODEL", cl: "old", p: one },
    { name: "DIG", cl: "now", p: you },
  ];
  const any = you.length + one.length > 0;
  const vs = [0, ...you, ...one].map((p) => (typeof p === "number" ? p : p.v));
  const ys = ticks(Math.min(...vs), Math.max(...vs));
  const lo = ys[0];
  const hi = ys[ys.length - 1];
  const step = ys[1] - ys[0];
  const X = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * (w - PAD.l - PAD.r);
  const Y = (v: number) =>
    PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const day = at ?? x1;
  const path = (p: Point[]) =>
    `M${X(x0).toFixed(1)},${Y(0).toFixed(1)}` +
    p.map((q) => `H${X(q.x).toFixed(1)}V${Y(q.v).toFixed(1)}`).join("") +
    `H${X(x1).toFixed(1)}`;
  const marks = w < 420 ? 2 : 4;
  const xs = [
    ...new Set(
      Array.from({ length: marks + 1 }, (_, i) =>
        Math.round(x0 + (i / marks) * (x1 - x0)),
      ),
    ),
  ];
  const clamp = (x: number) => Math.max(x0, Math.min(x1, x));
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAt(
      clamp(Math.round(x0 + ((px - PAD.l) / (w - PAD.l - PAD.r)) * (x1 - x0))),
    );
  };
  const key = (e: React.KeyboardEvent) => {
    const to = {
      ArrowLeft: day - 1,
      ArrowDown: day - 1,
      ArrowRight: day + 1,
      ArrowUp: day + 1,
      Home: x0,
      End: x1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(clamp(to));
  };
  const text = lines
    .map((l) => `${l.name} ${sgnR(valueAt(l.p, day))}`)
    .join(", ");

  return (
    <>
      {any && (
        <div className="legend pk-cmp-leg">
          <span>{at === null ? "Til sidst" : dayName(at)}</span>
          {lines.map((l) => (
            <span key={l.name}>
              <svg width={22} height={8} aria-hidden>
                <line x1={0} x2={22} y1={4} y2={4} className={l.cl} />
              </svg>
              {l.name} <b>{sgnR(valueAt(l.p, day))}</b>
            </span>
          ))}
        </div>
      )}
      {/* Boksen skal altid være der: useSize måler kun det element, der findes ved første visning */}
      <div
        ref={ref}
        className="pk-cmp-chart"
        style={{ height: any ? H : undefined }}
        {...(any && {
          tabIndex: 0,
          role: "slider",
          "aria-label": "Samlet resultat i R. Dag",
          "aria-valuemin": x0,
          "aria-valuemax": x1,
          "aria-valuenow": day,
          "aria-valuetext": `${dayName(day)}: ${text}`,
          onKeyDown: key,
          onBlur: () => setAt(null),
        })}
      >
        {!any && (
          <div className="empty">
            <div className="dim">
              Hverken du eller modellen har lukkede handler med R i perioden.
            </div>
          </div>
        )}
        {any && w > 60 && (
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
                  x1={PAD.l}
                  x2={w - PAD.r}
                  y1={Y(v)}
                  y2={Y(v)}
                  className={cls("grid", Math.abs(v) < step / 2 && "zero")}
                />
                <text x={PAD.l - 5} y={Y(v) + 3} textAnchor="end">
                  {f(v, step < 0.1 ? 2 : step < 1 ? 1 : 0)}R
                </text>
              </g>
            ))}
            {xs.map((x, i) => (
              <text
                key={x}
                x={X(x)}
                y={H - 8}
                textAnchor={
                  i === 0 ? "start" : i === xs.length - 1 ? "end" : "middle"
                }
              >
                {dayName(x)}
              </text>
            ))}
            {at !== null && (
              <line
                x1={X(at)}
                x2={X(at)}
                y1={PAD.t}
                y2={H - PAD.b}
                className="cross"
              />
            )}
            {lines.map((l) => (
              <path key={l.name} d={path(l.p)} className={l.cl} />
            ))}
            {lines.map((l) => (
              <circle
                key={l.name}
                cx={X(day)}
                cy={Y(valueAt(l.p, day))}
                r={4}
                className={l.cl}
              />
            ))}
          </svg>
        )}
      </div>
    </>
  );
}

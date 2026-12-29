"use client";

// Marked: øverst afstanden til signal for alle par, det valgte pars samspil, styrke og fakta. Længere nede tabellen, kalenderen og nyhederne.
import { useMemo, useRef } from "react";
import { day, num } from "@/lib/format";
import { NewsPanel, TvPanel } from "../news";
import { Still } from "../overview/Still";
import { CorrPanel } from "../panels";
import { EcoPanel, RankPanel } from "../screens";
import { markRows, PATH_DAYS, relations } from "./data";
import { PairFacts } from "./PairFacts";
import { Strength, Together } from "./Relations";
import { Tolerance } from "./Tolerance";
import type { MarkedProps } from "./types";

const PARTS: [string, string][] = [
  ["sec-scan", "All numbers"],
  ["sec-mkt", "Calendar"],
  ["sec-corr", "Correlation"],
  ["sec-news", "News"],
  ["sec-tv", "TV"],
];

export function MarkedSheet({ snap, views, sel, onSelect, mine, onRun, now, still, strip, scan }: MarkedProps) {
  const root = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => markRows(snap, views), [snap, views]);
  const row = rows.find((r) => r.s.sym === sel) ?? rows[0];
  const rel = useMemo(() => relations(snap.corr, row?.s.sym ?? ""), [snap.corr, row?.s.sym]);
  if (!row) return <div className="empty">No prices yet.</div>;
  const days = row.s.chart.d;
  const from = days[Math.max(0, days.length - PATH_DAYS)];
  const to = days[days.length - 1];
  const sym = row.s.sym;
  const go = (id: string) => {
    const el = root.current?.querySelector<HTMLElement>(`#${id}`);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  };
  return (
    <div ref={root} className="mk">
      <div className="mk-top">
        {strip}
        <header className="mk-h">
          <h2>Distance to a signal</h2>
          <p>
            The nearest to a signal comes first in each group. The path is {day(from, false)} to {day(to, false)}, measured in ATR from the {snap.params.meanLen}-day average.
          </p>
          <nav aria-label="Further down the sheet">
            {PARTS.map(([id, name]) => (
              <button key={id} type="button" onClick={() => go(id)}>
                {name}
              </button>
            ))}
          </nav>
        </header>
        <Tolerance rows={rows} sel={sym} onSelect={onSelect} zIn={snap.params.zIn} from={from} to={to} />
        <div className="mk-low">
          <Together sym={sym} rel={rel} onSelect={onSelect} />
          <Strength rows={snap.strength} s={row.s} />
          <PairFacts r={row} strength={snap.strength} onOpen={() => onSelect(sym, true)} />
        </div>
        <p className="sr">
          A signal needs {num(snap.params.zIn, 1)} ATR from the average in the direction of the trend.
        </p>
      </div>
      <Still
        on={[...still, now, onRun]}
        render={() => (
          <>
            <div className="mk-scan">{scan()}</div>
            <div className="mk-more">
              <div>
                <EcoPanel snap={snap} now={now} mine={mine} onOpen={() => onRun("ECO")} />
                <NewsPanel id="sec-news" mine={mine} />
              </div>
              <div>
                <RankPanel snap={snap} onOpen={() => onRun("WCRS")} />
                <CorrPanel id="sec-corr" snap={snap} onSelect={onSelect} onOpen={() => onRun("CORR")} />
                <TvPanel id="sec-tv" />
              </div>
            </div>
          </>
        )}
      />
    </div>
  );
}

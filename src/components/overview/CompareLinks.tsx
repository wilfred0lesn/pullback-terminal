"use client";

// Alle sammenligninger i appen samlet ét sted, stillet som det spørgsmål, de svarer på.
import Link from "next/link";
import { Panel } from "../panels";

const CARDS: [string, string, { run?: string; href?: string }][] = [
  ["Do I trade better than the model?", "Your trades per pair and month against the model's", { run: "PORT" }],
  ["Same period, you against the model", "Only the days you have traded yourself", { href: "/kant#pk-model" }],
  ["Have I become better?", "The account now against your old trades", { href: "/kant#pk-sammenlign" }],
  ["Does the model still work?", "New trades against the backtest", { run: "FWD" }],
  ["How sure is the chance to pass?", "The chance with different assumptions about the edge", { run: "PASS" }],
  ["Which pairs move together?", "Correlation between all pairs", { run: "CORR" }],
  ["Which currency is strongest?", "All eight currencies against each other", { run: "FXC" }],
  ["Was it just luck?", "Your result against random strategies", { href: "/held" }],
];

export function CompareLinks({ onRun }: { onRun: (code: string) => void }) {
  return (
    <Panel title="More comparisons" className="col-12">
      <div className="cmp-cards">
        {CARDS.map(([q, sub, to]) => {
          const body = (
            <>
              <b>{q}</b>
              <span>{sub}</span>
            </>
          );
          return to.href ? (
            <Link key={q} href={to.href} className="cmp-card">
              {body}
            </Link>
          ) : (
            <button key={q} type="button" className="cmp-card" onClick={() => onRun(to.run!)}>
              {body}
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

"use client";

// Alle sammenligninger i appen samlet ét sted, stillet som det spørgsmål, de svarer på.
import Link from "next/link";
import { Panel } from "../panels";

const CARDS: [string, string, { run?: string; href?: string }][] = [
  ["Handler jeg bedre end modellen?", "Dine handler pr. par og måned mod modellens", { run: "PORT" }],
  ["Samme periode, dig mod modellen", "Kun de dage, du selv har handlet", { href: "/kant#pk-model" }],
  ["Er jeg blevet bedre?", "Kontoen nu mod dine gamle handler", { href: "/kant#pk-sammenlign" }],
  ["Virker modellen stadig?", "Nye handler mod backtesten", { run: "FWD" }],
  ["Hvor sikker er pass-chancen?", "Chancen ved forskellige antagelser om kanten", { run: "PASS" }],
  ["Hvilke par følges ad?", "Korrelation mellem alle par", { run: "CORR" }],
  ["Hvilken valuta er stærkest?", "Alle otte valutaer mod hinanden", { run: "FXC" }],
  ["Var det bare held?", "Dit resultat mod tilfældige strategier", { href: "/held" }],
];

export function CompareLinks({ onRun }: { onRun: (code: string) => void }) {
  return (
    <Panel title="FLERE SAMMENLIGNINGER" className="col-12">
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

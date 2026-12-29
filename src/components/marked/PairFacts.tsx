"use client";

// Fakta om det valgte par. Tallene er de samme som i tabellen længere nede.
import { memo } from "react";
import { cls, px, rMult, signed } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import type { MarkRow } from "./data";
import { stateText } from "./Tolerance";

const way = (t: number) => (t > 0 ? "up" : t < 0 ? "down" : "no trend");

export const PairFacts = memo(function PairFacts({ r, strength, onOpen }: { r: MarkRow; strength: Snapshot["strength"]; onOpen: () => void }) {
  const { s } = r;
  const v = (c: string) => signed(strength.find((x) => x.ccy === c)?.v ?? null, 2);
  const act = r.kind === "close" || r.kind === "signal" || (r.kind === "wait" && r.pips! <= 0);
  return (
    <section className="mk-area mk-facts" aria-label={`Facts about ${s.sym}`}>
      <header>
        <h3 className="mk-big">{s.sym}</h3>
        <span>
          {px(s.live?.c ?? s.close, s.digits)} {signed(s.chgPct, 2)}%
        </span>
        <button type="button" className="btn sm" onClick={onOpen}>
          Show on Terminal
        </button>
      </header>
      <p className={cls(act && "is-act")}>{stateText(r)}</p>
      <dl>
        <dt>Trend today</dt>
        <dd>
          {signed(s.regime, 2)} {way(r.trend)}
        </dd>
        <dt>At the next close</dt>
        <dd>
          {signed(s.score, 2)} {way(r.next)}
        </dd>
        <dt>Strength</dt>
        <dd>
          {s.base} {v(s.base)}, {s.quote} {v(s.quote)}
        </dd>
        <dt>The model&apos;s {s.bt.n} trades</dt>
        <dd>{rMult(s.bt.expR, 3)} on average</dd>
      </dl>
    </section>
  );
});

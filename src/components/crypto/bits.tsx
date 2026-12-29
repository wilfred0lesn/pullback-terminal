"use client";

import { scale } from "@/lib/drawing";
import { Drawing, Line } from "../drawing";
import { Curve } from "../drawing/curve";

/** En kontos forløb i en tabelrække. `lo` og `hi` er ens for alle rækker, så kurverne kan sammenlignes. */
export function Mini({ values, base, lo, hi, label }: { values: number[]; base: number; lo: number; hi: number; label: string }) {
  return (
    <Drawing height={38} label={label}>
      {({ w, h }) => {
        const X = scale(0, Math.max(1, values.length - 1), 1, w - 1);
        const Y = scale(lo, hi, h - 3, 3);
        return (
          <>
            <Line x1={0} x2={w} y1={Y(base)} y2={Y(base)} kind="centre" />
            <Curve values={values.length > 1 ? values : [...values, ...values]} X={X} Y={Y} />
          </>
        );
      }}
    </Drawing>
  );
}

/** Robotternes regler. De står ét klik væk, fordi de sjældent læses to gange. */
export function Rules({ items }: { items: { name: string; tag?: string; rule: string }[] }) {
  return (
    <details className="ct-rules">
      <summary>How the robots trade</summary>
      <dl>
        {items.map((x) => (
          <div key={x.name}>
            <dt>{x.name}</dt>
            <dd>
              {x.tag && <b>{x.tag}. </b>}
              {x.rule}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

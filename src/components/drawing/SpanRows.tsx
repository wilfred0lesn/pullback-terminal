"use client";

// Flere tal med hver sit spænd på én fælles akse, så man kan se, om de dækker hinanden.
import { decimals, niceStep, scale, textWidth, ticks } from "@/lib/drawing";
import { dk } from "@/lib/format";
import { Drawing } from "./Drawing";
import { Line, Text } from "./strokes";
import { Span } from "./bars";

export interface SpanRow {
  name: string;
  value: number;
  ci?: readonly [number, number] | null;
  /** Tallet som tekst */
  text: string;
  /** Den række, dommen handler om */
  main?: boolean;
}

const ROW = 30;

export function SpanRows({ label, rows, zero = 0, zeroText }: { label: string; rows: SpanRow[]; /** Referencen, alle rækker måles fra */ zero?: number; zeroText: string }) {
  const all = rows.flatMap((r) => [r.value, ...(r.ci ?? [])]).concat(zero);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const air = (hi - lo || 1) * 0.06;
  return (
    <Drawing label={label} height={rows.length * ROW + 48}>
      {({ w }) => {
        const nameW = Math.min(w * 0.34, Math.max(...rows.map((r) => textWidth(r.name, 13))) + 14);
        const textW = Math.max(...rows.map((r) => textWidth(r.text, 13))) + 10;
        const X = scale(lo - air, hi + air, nameW, w - textW);
        const step = niceStep(X.hi - X.lo, Math.max(2, Math.round((w - textW - nameW) / 90)));
        const y1 = rows.length * ROW + 6;
        return (
          <>
            <Line x1={X(zero)} x2={X(zero)} y1={2} y2={y1} kind="centre" />
            {rows.map((r, i) => {
              const y = 6 + ROW * i + ROW / 2;
              return (
                <g key={r.name}>
                  <Text x={0} y={y} size={13} tone={r.main ? "ink" : undefined}>
                    {r.name}
                  </Text>
                  {r.ci ? (
                    <Span x0={nameW} x1={w - textW} y={y} h={r.main ? 14 : 10} min={X.lo} max={X.hi} lo={r.ci[0]} hi={r.ci[1]} marks={[{ v: r.value, kind: "value" }]} />
                  ) : (
                    <Line x1={X(r.value)} x2={X(r.value)} y1={y - 9} y2={y + 9} kind="trade" />
                  )}
                  <Text x={w} y={y} size={13} anchor="end" tone="ink">
                    {r.text}
                  </Text>
                </g>
              );
            })}
            <Line x1={nameW} x2={w - textW} y1={y1} y2={y1} />
            {ticks(X.lo, X.hi, step).map((v) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={y1} y2={y1 + 4} />
                <Text x={X(v)} y={y1 + 14} anchor="middle" tone="dim">
                  {dk(v, decimals(step))}
                </Text>
              </g>
            ))}
            <Text x={nameW} y={y1 + 31} tone="dim">
              {zeroText}
            </Text>
          </>
        );
      }}
    </Drawing>
  );
}

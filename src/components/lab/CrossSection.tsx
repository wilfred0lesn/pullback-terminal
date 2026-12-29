"use client";

// Tværsnittet: alle strømme i én måned, hver med sin søjle fra nul. De er ikke et forløb, så de er ikke forbundet.
// Den valgte strøm er hvid, C1 er lysegrå, og en strøm uden tal står med en streg og nævnes i teksten.
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { clamp, decimals, niceStep, scale, textWidth, ticks } from "@/lib/drawing";
import { cls, dk, isNum } from "@/lib/format";
import { Drawing, Line, Text } from "../drawing";
import { signed } from "../personal/format";

const X0 = 40;
const PAD = 6;

export function CrossSection(p: { month: string; streams: { id: string; label: string }[]; values: (number | null)[]; /** Aksen er den samme i alle måneder, så længe tallene kan være på den */ max: number; chosen: number; c1: number; onPick: (j: number) => void }) {
  const { streams, values } = p;
  const [at, setAt] = useState<number | null>(null);
  const n = streams.length;
  const cur = at ?? p.chosen;
  const text = (j: number) => (isNum(values[j]) ? signed(values[j], 2) : "no number");
  const missing = streams.filter((_, j) => !isNum(values[j])).map((s) => s.id);
  const M = Math.max(p.max, ...values.filter(isNum).map(Math.abs)) * 1.08;
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: cur - 1, ArrowDown: cur - 1, ArrowRight: cur + 1, ArrowUp: cur + 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    p.onPick(clamp(to, 0, n - 1));
  };
  const where = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return clamp(Math.floor(((e.clientX - b.left - X0) / (b.width - X0 - PAD)) * n), 0, n - 1);
  };
  return (
    <div className="pf">
      <div className="pf-key">
        {cur >= 0 && (
          <span>
            <i className="lb-cs-k" />
            {streams[cur].id} {streams[cur].label} <b>{text(cur)}</b>
          </span>
        )}
        {p.c1 >= 0 && p.c1 !== cur && (
          <span>
            <i className="lb-cs-k is-c1" />
            {streams[p.c1].id} {streams[p.c1].label} <b>{text(p.c1)}</b>
          </span>
        )}
      </div>
      <div
        className="pf-b"
        tabIndex={0}
        role="slider"
        aria-label={`Sharpe for all streams in ${p.month}`}
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={Math.max(0, cur)}
        aria-valuetext={cur >= 0 ? `${streams[cur].id} ${streams[cur].label}: ${text(cur)}` : "No stream chosen"}
        onKeyDown={key}
        onPointerMove={(e) => setAt(where(e))}
        onPointerLeave={() => setAt(null)}
        onClick={() => at !== null && p.onPick(at)}
      >
        <Drawing height={210} label={`Sharpe for ${n} streams in ${p.month}, one bar each from zero`}>
          {({ w, h }) => {
            const x1 = w - PAD;
            const slot = (x1 - X0) / n;
            const Y = scale(-M, M, h - 24, 8);
            const X = (j: number) => X0 + slot * (j + 0.5);
            const bw = Math.max(3, Math.min(14, Math.round(slot * 0.6)));
            const step = niceStep(2 * M, 5);
            // Den valgte og C1 har altid deres navn. De andre får det, når der er plads.
            const named: number[] = [];
            const fits = (j: number) => named.every((k) => Math.abs(X(k) - X(j)) > textWidth(streams[j].id, 12) / 2 + textWidth(streams[k].id, 12) / 2 + 8);
            for (const j of [cur, p.c1, ...streams.keys()]) if (j >= 0 && !named.includes(j) && fits(j)) named.push(j);
            return (
              <>
                {ticks(-M, M, step).map((v) => (
                  <g key={v}>
                    {v !== 0 && <Line x1={X0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />}
                    <Text x={X0 - 7} y={Y(v)} anchor="end" tone="dim">
                      {dk(v, decimals(step))}
                    </Text>
                  </g>
                ))}
                {values.map((v, j) =>
                  isNum(v) ? (
                    <rect key={streams[j].id} className={cls("lb-cs-b", v < 0 && "neg", j === p.c1 && "is-c1", j === cur && "on")} x={Math.round(X(j) - bw / 2) + 0.5} y={Math.min(Y(0), Y(v))} width={bw} height={Math.max(1, Math.abs(Y(v) - Y(0)))} />
                  ) : (
                    <Text key={streams[j].id} x={X(j)} y={Y(0) - 9} anchor="middle" tone={j === cur ? "ink" : "dim"}>
                      –
                    </Text>
                  ),
                )}
                <Line x1={X0} x2={x1} y1={Y(0)} y2={Y(0)} kind="centre" />
                {named.map((j) => (
                  <Text key={j} x={clamp(X(j), X0, x1 - textWidth(streams[j].id, 12) / 2 + PAD)} y={h - 9} anchor="middle" tone={j === cur ? "ink" : "dim"}>
                    {streams[j].id}
                  </Text>
                ))}
              </>
            );
          }}
        </Drawing>
      </div>
      {missing.length > 0 && <p className="note">No number this month: {missing.join(", ")}</p>}
    </div>
  );
}

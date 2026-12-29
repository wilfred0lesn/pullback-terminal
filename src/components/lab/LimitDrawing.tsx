"use client";

// En kandidat målt mod sine grænser: tallet efter hver observation, målet foroven, stoppet forneden og vejen til næste kig.
// En kig-regel har kun et mål (t). En SPRT har begge: over A tages ændringen, under B droppes den.
import { useId } from "react";
import { Drawing, DimH, DimV, Line, Path, Text } from "@/components/drawing";
import { clamp, linePath, niceStep, scale, textWidth, ticks } from "@/lib/drawing";
import { dk } from "@/lib/format";
import { signed } from "../personal/format";
import { bounds, llrOf, llrPath, obsWord } from "./logic";
import { plain, val } from "./tal";
import type { LabCandidate } from "./types";

const T = 14;
const B = 46;

export function LimitDrawing({ c, height = 226 }: { c: LabCandidate; height?: number }) {
  const clip = useId();
  const { n, looksUsed, nextLookAt } = c.progress;
  const s = c.rule.sprt;
  const b = s ? bounds(s) : null;
  const llr = llrOf(c);
  const what = s ? "log-LR" : "t";
  const value = n > 0 ? (llr ? llr.value : c.est.t) : null;
  const target = b ? b.upper : c.rule.threshold;
  const stop = b ? b.lower : null;
  // Kun med ét punkt pr. observation kan stien tegnes ærligt
  const hist = c.history ?? [];
  const path = s ? llrPath(c) : n > 0 && hist.length === n ? hist.map((h) => h.t) : null;
  const done = c.status !== "skygge";
  const word = obsWord(c, 2);
  const wait = !s && !done && nextLookAt > n ? nextLookAt - n : 0;

  const xMax = s ? Math.max(12, n * 1.15) : Math.max(nextLookAt, n, 1);
  // t svinger voldsomt efter få observationer. Aksen følger grænserne, og resten klippes.
  const wild = Math.max(3.4, target * 1.6);
  const lim = (v: number) => clamp(v, -wild, wild);
  const all = [0, target, ...(stop !== null ? [stop] : [-1]), ...(value !== null ? [value] : []), ...(path ?? []).map(lim)];
  const span = Math.max(...all) - Math.min(...all);
  const lo = Math.min(...all) - span * 0.09;
  const hi = Math.max(...all) + span * 0.16;
  const cut = !!path?.some((v) => v < lo || v > hi);

  const targetText = s ? `Target A ${signed(target, 2)}: adopt the change` : `Limit ${plain(target)}`;
  const stopText = stop !== null ? `Stop B ${signed(stop, 2)}: drop the change` : "";
  const up = value === null ? "" : dk(Math.abs(target - value), 2);
  const say = [
    `${c.id}.`,
    value === null ? `No ${word} yet.` : `${what} is ${signed(value, 2)} after ${n} ${obsWord(c, n)}.`,
    `${targetText}.`,
    stopText && `${stopText}.`,
    wait ? `${wait} ${obsWord(c, wait)} to look ${looksUsed + 1}.` : "",
  ].join(" ");

  return (
    <>
      <Drawing label={say} height={height} className="lb-d">
        {({ w, h }) => {
          const step = niceStep(hi - lo, 4);
          const x0 = 38;
          const gut = value === null ? 8 : stop !== null ? (w > 420 ? 150 : 8) : w > 420 ? 92 : 64;
          const x1 = w - gut;
          const X = scale(0, xMax, x0, x1);
          const Y = scale(lo, hi, h - B, T);
          const yn = value === null ? Y(0) : Y(value);
          const xs = ticks(0, xMax, Math.max(1, niceStep(xMax, Math.max(2, Math.round((x1 - x0) / 80)))));
          // Tallet står til højre for punktet, hvor stien ikke går, når der er plads
          const now = value === null ? "" : `${what} ${llr && !llr.exact ? "about " : ""}${signed(value, 2)}`;
          const room = X(n) + textWidth(now, 13) + 16 < x1;
          const look = `Look ${looksUsed + 1} at ${nextLookAt}`;
          return (
            <>
              {ticks(lo, hi, step).map((v) => (
                <g key={v}>
                  {v !== 0 && <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />}
                  <Text x={x0 - 7} y={Y(v)} anchor="end" tone="dim">
                    {dk(v, step < 1 ? 1 : 0)}
                  </Text>
                </g>
              ))}
              <Line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} kind="centre" />
              <Line x1={x0} x2={x1} y1={h - B} y2={h - B} />
              {xs.map((v) => (
                <g key={v}>
                  <Line x1={X(v)} x2={X(v)} y1={h - B} y2={h - B + 4} />
                  <Text x={X(v)} y={h - B + 14} anchor="middle" tone="dim">
                    {String(v)}
                  </Text>
                </g>
              ))}
              {!s && nextLookAt >= n && !done && (
                <>
                  <Line x1={X(nextLookAt)} x2={X(nextLookAt)} y1={T} y2={h - B} />
                  <Line x1={X(nextLookAt)} x2={X(nextLookAt)} y1={h - B + 23} y2={h - 5} />
                  <Text x={X(nextLookAt) - 7} y={Y(0) + 13} anchor="end" clear>
                    {look}
                  </Text>
                </>
              )}
              {stop !== null && (
                <>
                  <Line x1={x0} x2={x1} y1={Y(stop)} y2={Y(stop)} kind="trade" />
                  <Text x={x0 + 8} y={Y(stop) - 12} tone="ink" clear>
                    {stopText}
                  </Text>
                </>
              )}
              {/* Målet er stiplet, til det er nået */}
              <Line x1={x0} x2={x1} y1={Y(target)} y2={Y(target)} kind={c.status === "godkendt" ? "trade" : "dash"} className="is-ink" />
              <Text x={x1 - 8} y={Y(target) - 11} anchor="end" tone="ink" clear>
                {targetText}
              </Text>
              {path && path.length > 1 && (
                <>
                  <clipPath id={clip}>
                    <rect x={x0} y={T - 6} width={x1 - x0 + 2} height={h - B - T + 6} />
                  </clipPath>
                  <g clipPath={`url(#${clip})`}>
                    <Path d={linePath(path.map((v, i) => [X(i + 1), Y(v)]))} kind="trade" />
                  </g>
                </>
              )}
              {value !== null ? (
                <>
                  <circle className="dw-dot" cx={X(n)} cy={yn} r={4} />
                  <Text x={X(n) + (room ? 9 : -9)} y={yn + (value > target / 2 ? 14 : -13)} anchor={room ? "start" : "end"} size={13} tone="ink" clear>
                    {now}
                  </Text>
                  {gut > 60 && (
                    <>
                      <Line x1={X(n) + 6} x2={w - 14} y1={yn} y2={yn} kind="hair" />
                      <Line x1={x1} x2={x1 + (stop === null ? gut - 14 : 62)} y1={Y(target)} y2={Y(target)} kind="hair" />
                      <DimV x={x1 + (stop === null ? gut / 2 + 2 : 42)} y1={yn} y2={Y(target)} label={[up, value >= target ? "above" : "to target"]} title={`${up} from the number to the limit`} below={Math.abs(yn - Y(target)) < 56} />
                      {stop !== null && (
                        <>
                          <Line x1={x1} x2={w - 24} y1={Y(stop)} y2={Y(stop)} kind="hair" />
                          <DimV x={x1 + 108} y1={yn} y2={Y(stop)} label={[dk(Math.abs(value - stop), 2), "to stop"]} title="From the number to the lower limit" />
                        </>
                      )}
                    </>
                  )}
                </>
              ) : (
                <Text x={x0 + 8} y={Y(0) + 13} clear>
                  {`No ${word} yet`}
                </Text>
              )}
              {wait > 0 && X(nextLookAt) - X(n) > textWidth(`${wait} ${word}`, 13) + 20 ? (
                <DimH y={h - 11} x1={X(n)} x2={X(nextLookAt)} label={`${wait} ${obsWord(c, wait)}`} title="Left to the next look" />
              ) : (
                <Text x={x0} y={h - 10} tone="dim">
                  {`Number of ${word}${s ? ". Can end after any new one" : ""}`}
                </Text>
              )}
            </>
          );
        }}
      </Drawing>
      {cut && <p className="note">The first values of t swing outside the drawing. They rest on few {word}.</p>}
      {!path && n > 0 && <p className="note">Only the number now can be drawn. The history does not have one point per {obsWord(c, 1)}.</p>}
      {b && s && (
        <p className="note">
          SPRT with α = {plain(s.alpha)}, β = {plain(s.beta)}, σ = {plain(Number(s.sigma.toPrecision(4)))}. A accepts μ1 = {val(s.mu1, c.unit)}, B accepts μ0 = {val(s.mu0, c.unit)}.
          {llr?.exact ? "" : " log-LR is calculated here from n and the average (without clipping single outcomes)."}
        </p>
      )}
    </>
  );
}

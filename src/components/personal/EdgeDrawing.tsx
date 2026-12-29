"use client";

// Min kant som tegning: det samlede resultat som trappe, faldet fra toppen skraveret og målt, hver handel som søjle på samme akse,
// og tre tal med deres usikre spænd. Alle tal kommer fra rapporten eller er lagt sammen af de viste handler.

import { useMemo } from "react";
import { DimV, Drawing, Hatch, Line, Path, Span, Text } from "@/components/drawing";
import { clamp, decimals, niceStep, scale, stepPath, textWidth, ticks } from "@/lib/drawing";
import { dk, signed } from "@/lib/format";
import { f, money, pct, sgnR, usd } from "./format";
import type { AnalyzedTrade, ModelStats, PersonalSummary } from "./types";

/** Handlerne i den rækkefølge, de blev lukket. Nummeret er det samme i tegningen og i listen. */
export const inOrder = (t: AnalyzedTrade[]) => [...t].sort((a, b) => Date.parse(a.closeTime) - Date.parse(b.closeTime));
const rOf = (t: AnalyzedTrade) => (t.inR && t.r !== null ? t.r : null);
export const sideWord = (t: { side: "buy" | "sell" }) => (t.side === "buy" ? "Buy" : "Sell");

interface Run {
  /** Samlet R før første handel og efter hver handel */
  eq: number[];
  /** Højeste samlede R indtil nu, begyndende i 0 */
  top: number[];
  /** Største fald fra toppen, og efter hvilken handel det var der */
  fall: number;
  at: number;
}
function runOf(t: AnalyzedTrade[]): Run {
  const eq = [0];
  const top = [0];
  let fall = 0;
  let at = 0;
  t.forEach((x, i) => {
    const v = eq[i] + (rOf(x) ?? 0);
    eq.push(v);
    top.push(Math.max(top[i], v));
    if (top[i + 1] - v > fall) [fall, at] = [top[i + 1] - v, i + 1];
  });
  return { eq, top, fall, at };
}

/** Den vandrette akse: én plads pr. handel, og luft til målet i højre side */
const axis = (w: number, n: number) => {
  const small = w < 640;
  const x0 = 50;
  const x1 = w - (small ? 14 : 122);
  return { small, x0, x1, cw: (x1 - x0) / n };
};
/** Rammer feltet trappen? Så skal teksten stå et andet sted. */
const meets = (stairs: [number, number][], end: number, x0: number, x1: number, y0: number, y1: number) =>
  stairs.some(([x, y], i) => {
    const to = stairs[i + 1]?.[0] ?? end;
    const from = i ? stairs[i - 1][1] : y;
    const flat = x < x1 && to > x0 && y > y0 && y < y1;
    return flat || (x > x0 && x < x1 && Math.max(from, y) > y0 && Math.min(from, y) < y1);
  });
const box = (x: number, y: number, w: number, h: number) => `M${x.toFixed(1)},${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}Z`;

export function EdgeDrawing(p: {
  /** Ældste først */
  trades: AnalyzedTrade[];
  summary: PersonalSummary;
  /** Det valgte par på hele siden: dets handler er lyse */
  pair?: string;
  /** Den fremhævede handel */
  hot: number | null;
  onHot: (i: number | null) => void;
  onPick: (i: number) => void;
}) {
  const { trades: t, summary: s, hot } = p;
  const run = useMemo(() => runOf(t), [t]);
  const n = t.length;
  const end = run.eq[n];
  const say = `Total result in R after each closed trade: ${sgnR(end)} after ${n} trades. Largest fall from the top: ${f(-run.fall, 2)} R.`;
  const at = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const { x0, cw } = axis(b.width, n);
    return clamp(Math.floor((e.clientX - b.left - x0) / cw), 0, n - 1);
  };

  return (
    <Drawing
      label={say}
      className="kx-draw"
      onPointerMove={(e) => p.onHot(at(e))}
      onPointerLeave={() => p.onHot(null)}
      onPointerUp={(e) => p.onPick(at(e))}
    >
      {({ w, h }) => {
        const { small, x0, x1, cw } = axis(w, n);
        const y0 = 44;
        const h1 = Math.round((h - 24) * 0.68);
        const lo0 = Math.min(0, ...run.eq);
        const hi0 = Math.max(1, ...run.top);
        const air = (hi0 - lo0) * 0.06;
        const Y = scale(lo0 - air, hi0 + air, h1, y0);
        const step = niceStep(Y.hi - Y.lo, Math.max(3, Math.round((h1 - y0) / 78)));

        // Skraveret: det, der er givet tilbage fra toppen
        let lost = "";
        let tops = "";
        for (let i = 0; i < n; i++) {
          const a = run.top[i + 1];
          const b = run.eq[i + 1];
          if (a - b < 0.001) continue;
          lost += box(x0 + cw * i, Y(a), cw, Y(b) - Y(a));
          tops += `M${(x0 + cw * i).toFixed(1)},${Math.round(Y(a)) + 0.5}h${cw.toFixed(1)}`;
        }
        const steps: [number, number][] = [[x0, Y(0)], ...run.eq.slice(1).map((v, i): [number, number] => [x0 + cw * i, Y(v)])];
        const stairs = stepPath(steps, x1);

        // Søjlerne: hver handel for sig, med samme plads på aksen som trinnet over dem
        const b0 = h1 + 28;
        const b1 = h - 24;
        const rs = t.map(rOf);
        const max = Math.max(0.5, ...rs.map((r) => Math.abs(r ?? 0)));
        const up = Math.max(0, ...rs.map((r) => r ?? 0));
        const down = Math.max(0, ...rs.map((r) => -(r ?? 0)));
        const share = up + down > 0 ? clamp(up / (up + down), 0.2, 0.8) : 0.5;
        const z = Math.round(b0 + (b1 - b0) * share);
        const k = Math.min((z - b0) / Math.max(up, max * 0.2), (b1 - z) / Math.max(down, max * 0.2));
        const bw = Math.max(1, Math.min(cw * 0.62, 22));
        const bar = (i: number, r: number) => box(x0 + cw * (i + 0.5) - bw / 2, r > 0 ? z - r * k : z, bw, Math.max(1, Math.abs(r) * k));
        const lit = (i: number) => i === hot || t[i].symbol.toUpperCase() === p.pair;
        const paths = { won: "", lostB: "", wonLit: "", lostLit: "" };
        rs.forEach((r, i) => {
          if (r === null) return;
          const d = bar(i, r);
          if (r > 0) paths[lit(i) ? "wonLit" : "won"] += d;
          else paths[lit(i) ? "lostLit" : "lostB"] += d;
        });
        const nStep = Math.max(1, niceStep(n, Math.max(2, (x1 - x0) / 90)));
        const nums = ticks(nStep, n, nStep);
        const fallX = x0 + cw * (run.at - 0.5);
        // Tallet står på mållinjen, når trappen ikke går igennem det. Ellers står det hele samlet, hvor der er frit.
        const fallText = `${f(-run.fall, 2)} R`;
        const [yTop, yLow] = [Y(run.top[run.at]), Y(run.eq[run.at])];
        const half = textWidth(fallText, 13) / 2 + 4;
        const on = yLow - yTop >= 60 && !meets(steps, x1, fallX - half, fallX + half, (yTop + yLow) / 2 - 9, (yTop + yLow) / 2 + 9);
        const fallName = on ? "largest fall" : `largest fall ${fallText}`;
        const fw = textWidth(fallName, 13);
        // Et kort mål har pilene udenpå (18 px), så teksten skal længere ud
        const out = yLow - yTop > 18 ? 12 : 28;
        const spots = [yTop - out, yLow + out].flatMap((y) => [fallX - fw / 2, fallX + 4 - fw, fallX - 4].map((x): [number, number] => [x, y]));
        const spot = spots.find(([x, y]) => x > x0 + 2 && x + fw < x1 && y > y0 - 12 && y < h1 + 8 && !meets(steps, x1, x - 3, x + fw + 3, y - 9, y + 9)) ?? [clamp(fallX - fw / 2, x0 + 2, x1 - fw), yTop - out];
        const h0 = hot !== null ? t[hot] : null;
        const hx = hot !== null ? x0 + cw * (hot + 0.5) : 0;
        const hText = h0 ? `${(hot as number) + 1}  ${h0.symbol} ${sideWord(h0)}  ${rOf(h0) === null ? "no R" : sgnR(rOf(h0) as number)}  ${money(h0.profitUsd, true)}` : "";
        const hw = textWidth(hText, 13) / 2;

        return (
          <>
            <Text x={small ? 14 : x0} y={18} size={13} tone="ink">
              {small ? `Total result in R: ${signed(end, 2)}${s.nWithR === s.n ? "" : `, ${s.nWithR} of ${s.n} trades`}` : "Total result in R after each closed trade"}
            </Text>
            {ticks(Y.lo, Y.hi, step).map((v) => (
              <g key={v}>
                <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind={v === 0 ? "centre" : "hair"} className={v === 0 ? undefined : "dw-grid"} />
                <Text x={x0 - 8} y={Y(v)} anchor="end" tone="dim">
                  {v === 0 ? "0" : signed(v, decimals(step))}
                </Text>
              </g>
            ))}
            {hot !== null && <Line x1={hx} x2={hx} y1={y0} y2={b1} />}
            {lost && <Hatch d={lost} gap={8} soft />}
            {tops && <path className="dw-l kx-top" d={tops} />}
            <Path d={stairs} kind="trade" />

            {run.fall > 0 && (
              <DimV x={fallX} y1={yTop} y2={yLow} label={on ? fallText : []} title="Largest fall from the top" />
            )}
            {run.fall > 0 && (
              <Text x={spot[0]} y={spot[1]} size={on ? 12 : 13} tone={on ? undefined : "ink"} italic={!on}>
                {fallName}
              </Text>
            )}
            {!small && (
              <>
                <Line x1={x1} x2={x1 + 58} y1={Y(0)} y2={Y(0)} kind="edge" />
                <Line x1={x1} x2={x1 + 58} y1={Y(end)} y2={Y(end)} kind="edge" />
                {/* Dollar står kun med, når det er de samme handler, der er talt i R */}
                <DimV x={x1 + 52} y1={Y(0)} y2={Y(end)} label={s.nWithR === s.n ? [sgnR(end), money(s.netUsd, true)] : [sgnR(end), `${s.nWithR} trades`]} below={end < 0} title="Total R from zero to now" />
              </>
            )}

            <Line x1={x0} x2={x1} y1={z} y2={z} />
            <Text x={x0 - 8} y={z} anchor="end" tone="dim">
              R
            </Text>
            <path className="kx-won" d={paths.won} />
            <path className="kx-won is-lit" d={paths.wonLit} />
            {paths.lostB && (cw < 5 ? <path className="kx-won" d={paths.lostB} /> : <Hatch d={paths.lostB} gap={4} />)}
            {paths.lostB && cw >= 5 && <path className="dw-l dw-edge-2" d={paths.lostB} />}
            {paths.lostLit && <Hatch d={paths.lostLit} gap={4} strong outline />}
            <Text x={small ? 14 : x0} y={h - 9} tone="dim">
              trade no.
            </Text>
            {nums.map((v) => {
              const x = x0 + cw * (v - 0.5);
              return x > x0 + 76 ? (
                <Text key={v} x={x} y={h - 9} anchor="middle" tone="dim">
                  {String(v)}
                </Text>
              ) : null;
            })}
            {h0 && (
              <Text x={clamp(hx, x0 + hw, Math.max(x0 + hw, x1 - hw))} y={h1 + 13} size={13} anchor="middle" tone="ink" clear>
                {hText}
              </Text>
            )}
          </>
        );
      }}
    </Drawing>
  );
}

// ── De tre tal med spænd ───────────────────────────────────────────────────
interface Measure {
  name: string;
  /** Tallet, og spændet i ord */
  text: string;
  ciText: string;
  value: number | null;
  ci?: [number, number];
  model: number | null;
  ref: number | null;
  refText: string;
  lo: number;
  hi: number;
  ticks: number[];
  /** Hvor et tal står på aksen (profitfaktoren er logaritmisk) */
  at: (v: number) => number;
  show: (v: number) => string;
}

function measures(s: PersonalSummary, t: AnalyzedTrade[], one: ModelStats | null): Measure[] {
  const rs = t.flatMap((x) => rOf(x) ?? []);
  const won = rs.filter((r) => r > 0);
  const lost = rs.filter((r) => r <= 0);
  const avg = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const gain = won.length ? avg(won) : 0;
  const loss = lost.length ? -avg(lost) : 0;
  // Den andel vundne, hvor gevinst og tab går lige op med de viste handlers snit
  const even = gain > 0 && loss > 0 ? loss / (gain + loss) : null;
  const ci = (e: { ci?: [number, number] } | null, show: (v: number) => string) => (!e ? "" : e.ci ? `(${show(e.ci[0])} to ${show(e.ci[1])})` : "too few trades for a range");
  const id = (v: number) => v;
  const s2 = (v: number) => signed(v, 2);
  const whole = (v: number) => f(v * 100, 0);
  const pf = (v: number) => f(v, v < 10 ? 2 : 1);
  const eLo = Math.min(-1, s.expR?.ci?.[0] ?? 0);
  const eHi = Math.max(1.25, s.expR?.ci?.[1] ?? 0);
  return [
    {
      name: "Average per trade, E[R]",
      text: s.expR ? sgnR(s.expR.value) : "–",
      ciText: ci(s.expR, s2),
      value: s.expR?.value ?? null,
      ci: s.expR?.ci,
      model: one?.expR?.value ?? null,
      ref: 0,
      refText: "0 = breaks even",
      lo: eLo,
      hi: eHi,
      ticks: ticks(eLo, eHi, niceStep(eHi - eLo, 5)),
      at: id,
      show: s2,
    },
    {
      name: "Win rate",
      text: s.win ? pct(s.win.value) : "–",
      ciText: ci(s.win, whole),
      value: s.win?.value ?? null,
      ci: s.win?.ci,
      model: one?.win ?? null,
      ref: even,
      refText: even === null ? "" : `breaks even at ${pct(even)}`,
      lo: 0,
      hi: 1,
      ticks: [0, 0.25, 0.5, 0.75, 1],
      at: id,
      show: whole,
    },
    {
      name: "Profit factor",
      text: s.pf ? f(s.pf.value, 2) : "–",
      ciText: ci(s.pf, pf),
      value: s.pf?.value ?? null,
      ci: s.pf?.ci,
      model: one?.pf ?? null,
      ref: 1,
      refText: "1 = breaks even",
      lo: Math.log(0.25),
      hi: Math.log(16),
      ticks: [0.25, 0.5, 1, 2, 4, 8, 16],
      at: (v) => Math.log(Math.max(v, 1e-3)),
      show: (v) => dk(v, v < 1 ? 2 : 0),
    },
  ];
}

export function EdgeMeasures({ summary, trades, one }: { summary: PersonalSummary; trades: AnalyzedTrade[]; one: ModelStats | null }) {
  const list = useMemo(() => measures(summary, trades, one), [summary, trades, one]);
  return (
    <div className="kx-m">
      {list.map((m) => {
        const model = m.model === null || !one ? "" : `model ${m.name === "Win rate" ? pct(m.model) : m.name === "Profit factor" ? f(m.model, 2) : sgnR(m.model)}, ${one.n} ${one.n === 1 ? "trade" : "trades"}`;
        return (
          <section key={m.name}>
            <h3>{m.name}</h3>
            <p className="kx-v">
              {m.text} <span>{m.ciText}</span>
            </p>
            <Drawing className="kx-span" label={[`${m.name}: ${m.text} ${m.ciText}`, m.refText, model].filter(Boolean).join(". ")}>
              {({ w, h }) => {
                const X = scale(m.lo, m.hi, 26, w - 26);
                const axis = h - 21;
                const at = (v: number) => clamp(m.at(v), m.lo, m.hi);
                return (
                  <>
                    <Line x1={26} x2={w - 26} y1={axis} y2={axis} />
                    {m.ticks.map((v) => (
                      <g key={v}>
                        <Line x1={X(m.at(v))} x2={X(m.at(v))} y1={axis} y2={axis + 4} />
                        <Text x={X(m.at(v))} y={axis + 13} anchor="middle" tone="dim">
                          {v === 0 ? "0" : m.show(v)}
                        </Text>
                      </g>
                    ))}
                    {m.value !== null ? (
                      <Span
                        x0={26}
                        x1={w - 26}
                        y={axis - 21}
                        h={18}
                        min={m.lo}
                        max={m.hi}
                        lo={at(m.ci?.[0] ?? m.value)}
                        hi={at(m.ci?.[1] ?? m.value)}
                        marks={[
                          ...(m.ref !== null ? [{ v: at(m.ref), kind: "reference" as const }] : []),
                          { v: at(m.value), kind: "value" as const },
                          ...(m.model !== null ? [{ v: at(m.model), kind: "model" as const }] : []),
                        ]}
                      />
                    ) : (
                      <Text x={w / 2} y={axis - 21} anchor="middle" tone="dim">
                        Too few trades with a usable R
                      </Text>
                    )}
                  </>
                );
              }}
            </Drawing>
            <p className="kx-f">
              <span>{m.refText}</span>
              {model && (
                <span>
                  <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden>
                    <path className="dw-model" d="M6 .7 11.3 6 6 11.3.7 6Z" />
                  </svg>
                  {model}
                </span>
              )}
            </p>
          </section>
        );
      })}
    </div>
  );
}

// ── Resten af nøgletallene ─────────────────────────────────────────────────
export function EdgeFacts({ s }: { s: PersonalSummary }) {
  const facts: { k: string; v: string; sub?: string; strong?: boolean }[] = [
    { k: "Trades", v: String(s.n), sub: `${s.nWithR} with a usable R` },
    { k: "Net result", v: usd(s.netUsd), sub: "all trades" },
    { k: "Standard error of E[R]", v: s.expR?.se !== undefined ? `± ${f(s.expR.se, 3)}` : "–", sub: s.expR ? `E[R] ${sgnR(s.expR.value, 3)}` : undefined },
    { k: "t", v: s.expR ? f(s.expR.t, 2) : "–", sub: s.expR ? (Math.abs(s.expR.t) >= 2 ? "clearly different from 0" : "not clearly different from 0") : undefined },
    { k: "Trades per month", v: s.tradesPerMonth !== null ? f(s.tradesPerMonth, 1) : "–" },
    { k: "Risk per trade (median)", v: s.riskPct ? `${f(s.riskPct.median, 2)}%` : "–", sub: s.riskPct ? `min ${f(s.riskPct.min, 2)}, max ${f(s.riskPct.max, 2)}` : undefined },
    { k: "The 3 largest gains", v: s.top3Share !== null ? pct(s.top3Share) : "–", sub: "of all gains", strong: s.top3Share !== null && s.top3Share > 0.5 },
  ];
  return (
    <dl className="kx-facts">
      {facts.map((x) => (
        <div key={x.k}>
          <dt>{x.k}</dt>
          <dd>
            {x.strong ? <span className="chip">{x.v}</span> : x.v}
            {x.sub && <small>{x.sub}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

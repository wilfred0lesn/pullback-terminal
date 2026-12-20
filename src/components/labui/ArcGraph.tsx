"use client";

// Eksponering og korrelation som ét instrument.
// Midten: 20 par på en lodret spektrumsøjle (venstre halvdel = basisvaluta, højre = kvotevaluta).
// Højre: buer mellem par med |ρ| over tærsklen. Yderst: ring, hvor hele halvcirklen er dagens tabsgrænse.
// Venstre (kun bred udgave): valutaerne med netto åben risiko, trukket fra de par der bærer den.

import { useMemo, useState } from "react";
import { CURRENCIES } from "@/lib/config";
import { cls, signedUsd, usd } from "@/lib/format";
import { REF_DAY_LOSS_PCT, lossLadder, type LabFeed } from "@/lib/labui/feed";
import { corrLinks, currencyExposure, type CorrLink } from "@/lib/labui/model";
import { CCY_COLOR } from "./bits";

interface Props {
  feed: LabFeed;
  sel: string;
  onSel: (sym: string) => void;
  compact?: boolean;
}

const CY = 280;
const STEP = 23.4;
const R = 254;
const MINS = [0.5, 0.65, 0.8];

export function ArcGraph({ feed, sel, onSel, compact }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [min, setMin] = useState(0.65);
  const focus = hover ?? sel;
  const X = compact ? 74 : 306;
  const W = compact ? 352 : 606;

  const { view, corr } = feed;
  // Sorteret efter basisvaluta, så søjlen læses som sammenhængende farvebånd
  const pairs = useMemo(() => {
    const ix = (c: string) => (CURRENCIES as readonly string[]).indexOf(c);
    return [...view.pairs].sort((a, b) => ix(a.s.base) - ix(b.s.base) || ix(a.s.quote) - ix(b.s.quote));
  }, [view.pairs]);
  const y = useMemo(() => new Map(pairs.map((p, i) => [p.s.sym, CY + (i - (pairs.length - 1) / 2) * STEP])), [pairs]);
  const links = useMemo(() => corrLinks(corr, min), [corr, min]);
  const mine = links.filter((l) => l.a === focus || l.b === focus);
  const near = new Set(mine.flatMap((l) => [l.a, l.b]));
  const expo = useMemo(() => currencyExposure(view.positions), [view.positions]);
  const maxNet = Math.max(1, ...expo.map((e) => Math.abs(e.netUsd)));
  const open = new Set(view.positions.map((p) => p.sym));
  const ladder = lossLadder(view.guard);

  const arc = (l: CorrLink) => {
    const a = y.get(l.a);
    const b = y.get(l.b);
    if (a === undefined || b === undefined) return "";
    const [t, u] = a < b ? [a, b] : [b, a];
    const r = (u - t) / 2;
    return `M${X + 9},${t}A${r},${r} 0 0 1 ${X + 9},${u}`;
  };
  /** Punkt på ringen: andel 0 = øverst, 1 = nederst */
  const at = (f: number, r: number) => {
    const t = -Math.PI / 2 + Math.max(0, Math.min(1, f)) * Math.PI;
    return [X + 9 + r * Math.cos(t), CY + r * Math.sin(t)] as const;
  };
  const ring = (f0: number, f1: number) => {
    const [x0, y0] = at(f0, R);
    const [x1, y1] = at(f1, R);
    return `M${x0},${y0}A${R},${R} 0 0 1 ${x1},${y1}`;
  };
  const tick = (f: number, label: string, kind: string) => {
    const [x0, y0] = at(f, R - 7);
    const [x1, y1] = at(f, R + 7);
    const [tx, ty] = at(f, compact ? R - 12 : R + 11);
    return (
      <g className={cls("ob-tick", kind)}>
        <line x1={x0} y1={y0} x2={x1} y2={y1} />
        <text x={tx} y={ty + 3} textAnchor={compact ? "end" : "start"}>
          {label}
        </text>
      </g>
    );
  };
  const cy = (i: number) => CY + (i - 3.5) * 58;
  const fp = view.pairs.find((p) => p.s.sym === focus);

  return (
    <div className="ob-arc">
      <div className="ob-filter" role="group" aria-label="Mindste korrelation">
        <span>|ρ| ≥</span>
        {MINS.map((m) => (
          <button key={m} aria-pressed={m === min} onClick={() => setMin(m)}>
            {m.toFixed(2)}
          </button>
        ))}
        <span className="n">{links.length} buer</span>
      </div>
      <svg viewBox={`0 0 ${W} 560`} onPointerLeave={() => setHover(null)} aria-label="Korrelation mellem 20 valutapar og valutaeksponering">
        <g className="ob-grad" aria-hidden>
          {Array.from({ length: 51 }, (_, i) => {
            const [x0, y0] = at(i / 50, R + 3);
            const [x1, y1] = at(i / 50, R + (i % 10 ? 6 : 11));
            return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} />;
          })}
          <path d={ring(0, 1)} />
        </g>
        {ladder && (
          <g className="ob-ring">
            <path d={ring(0, ladder.usedUsd / ladder.limitUsd)} className="used" />
            <path d={ring(ladder.usedUsd / ladder.limitUsd, (ladder.usedUsd + ladder.stopUsd) / ladder.limitUsd)} className="stop" />
            <path d={ring((ladder.usedUsd + ladder.stopUsd) / ladder.limitUsd, ladder.share)} className="gap" />
            {ladder.limitPct > REF_DAY_LOSS_PCT && tick(REF_DAY_LOSS_PCT / ladder.limitPct, `${REF_DAY_LOSS_PCT}% REF`, "ref")}
            {tick(1, `${Number(ladder.limitPct.toFixed(2))}%`, "lim")}
          </g>
        )}

        <g className={cls("ob-links", near.size > 0 && "dimmed")}>
          {links.map((l) => {
            const on = l.a === focus || l.b === focus;
            return <path key={l.a + l.b} d={arc(l)} className={cls(on && "on", l.rho < 0 && "neg")} strokeOpacity={on ? 0.95 : 0.2 + (Math.abs(l.rho) - 0.5) * 0.8} />;
          })}
        </g>

        {!compact &&
          pairs.flatMap((p) =>
            [p.s.base, p.s.quote].map((c) => {
              const i = (CURRENCIES as readonly string[]).indexOf(c);
              const y1 = y.get(p.s.sym)!;
              const on = p.s.sym === focus || open.has(p.s.sym);
              return <path key={p.s.sym + c} className={cls("ob-feeder", on && "on")} d={`M152,${cy(i)}C200,${cy(i)} 196,${y1} 244,${y1}`} style={on ? { stroke: CCY_COLOR[c] } : undefined} />;
            }),
          )}
        {!compact &&
          expo.map((e, i) => {
            const w = (Math.abs(e.netUsd) / maxNet) * 46;
            return (
              <g key={e.ccy} className="ob-ccy">
                <line x1="54" x2="54" y1={cy(i) - 12} y2={cy(i) + 12} className="axis" />
                {e.netUsd !== 0 && <rect x={e.netUsd > 0 ? 55 : 53 - w} y={cy(i) - 5} width={w} height="10" className={e.netUsd > 0 ? "long" : "short"} />}
                <text x="54" y={cy(i) + 23} textAnchor="middle" className="val">
                  {e.legs ? signedUsd(e.netUsd, 0) : "0"}
                </text>
                <rect x="144" y={cy(i) - 7} width="4" height="14" fill={CCY_COLOR[e.ccy]} />
                <text x="138" y={cy(i) + 4} textAnchor="end">
                  {e.ccy}
                </text>
              </g>
            );
          })}

        {pairs.map((p) => {
          const py = y.get(p.s.sym)!;
          const s = p.s.sym;
          return (
            <g
              key={s}
              className={cls("ob-node", s === focus && "on", near.size > 0 && !near.has(s) && s !== focus && "far")}
              role="button"
              tabIndex={0}
              aria-label={`Vælg ${s}`}
              aria-pressed={s === sel}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHover(s)}
              onClick={() => (setHover(null), onSel(s))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onSel(s);
              }}
            >
              <rect x={X - 72} y={py - STEP / 2} width="92" height={STEP} className="hit" />
              <text x={X - 12} y={py + 4} textAnchor="end">
                {s}
              </text>
              <rect x={X - 6} y={py - STEP / 2 + 1} width="6" height={STEP - 2} fill={CCY_COLOR[p.s.base]} />
              <rect x={X + 1} y={py - STEP / 2 + 1} width="6" height={STEP - 2} fill={CCY_COLOR[p.s.quote]} />
              {open.has(s) && <path d={`M${X - 68},${py - 4}l4,4l-4,4l-4,-4z`} className="pos" />}
            </g>
          );
        })}
      </svg>

      <div className="ob-readout" aria-live="polite">
        <b>{focus}</b>
        <span>{fp?.why}</span>
        <span className="lst">
          {mine.length ? (
            mine.slice(0, 5).map((l) => (
              <i key={l.a + l.b}>
                {l.a === focus ? l.b : l.a} <em>{l.rho > 0 ? "+" : "−"}{Math.abs(l.rho).toFixed(2)}</em>
              </i>
            ))
          ) : (
            <i>Ingen korrelationer over tærsklen</i>
          )}
        </span>
      </div>
      <p className="ob-key">
        {!compact && "Venstre: netto åben risiko pr. valuta (amber = lang, isblå = kort). "}
        Buer: korrelation, stiplet = negativ. Ring: tab i dag + åbent stop + 1R gap
        {ladder ? ` = ${usd(ladder.totalUsd, 0)} af dagsgrænsen ${usd(ladder.limitUsd, 0)}.` : "; dagsgrænsen er ukendt fra kilden."}
      </p>
    </div>
  );
}

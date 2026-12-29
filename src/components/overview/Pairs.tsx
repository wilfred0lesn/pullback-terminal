"use client";

// Op til fire par i samme diagram, alle fra 0 %. Så ses det, hvem der har flyttet sig mest, og om de følges ad.
import { useMemo, useRef, useState } from "react";
import { pairLines } from "@/lib/compare";
import { cls, dayYear, move, num, signed } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { useStored } from "@/lib/useStored";
import { useSize } from "../charts";
import { Panel } from "../panels";

const INK = ["var(--white)", "var(--short)", "var(--long)", "var(--dim)"];
const DASH = [undefined, undefined, undefined, "5 4"];
const SPANS = [["21", "1 md."], ["63", "3 md."], ["126", "6 md."], ["252", "1 år"]] as const;
const MAX = 4;

export function PairCompare({ snap, start, onSelect }: { snap: Snapshot; /** Forvalgte par: dem med signal eller åben handel */ start: string[]; onSelect: (sym: string) => void }) {
  const [raw, store] = useStored("qs_cmp_pairs", "");
  const [span, setSpan] = useState("63");
  const [at, setAt] = useState<number | null>(null);
  const all = useMemo(() => snap.syms.map((s) => s.sym), [snap.syms]);
  const syms = useMemo(() => {
    const kept = raw.split(",").filter((s) => all.includes(s));
    return (kept.length ? kept : [...new Set([...start, ...all])].slice(0, 3)).slice(0, MAX);
  }, [raw, all, start]);
  const { days, lines } = useMemo(() => pairLines(snap, syms, Number(span)), [snap, syms, span]);
  const box = useRef<HTMLDivElement>(null);
  const { w } = useSize(box);
  const h = 300;
  const right = 64;
  const vals = lines.flatMap((l) => l.v);
  const lo0 = Math.min(0, ...vals);
  const hi0 = Math.max(0, ...vals);
  const pad = Math.max(0.2, (hi0 - lo0) * 0.08);
  const [lo, hi] = [lo0 - pad, hi0 + pad];
  const X = (i: number) => (days.length < 2 ? 0 : (i / (days.length - 1)) * Math.max(1, w - right));
  const Y = (v: number) => 10 + ((hi - v) / (hi - lo)) * (h - 34);
  const i = at == null ? days.length - 1 : Math.min(at, days.length - 1);
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 6) ?? 50;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(Math.round(v * 100) / 100);
  // Navnene for enden af linjerne holdes fra hinanden
  const labels = lines.map((l, k) => ({ k, y: Y(l.last) })).sort((a, b) => a.y - b.y);
  for (let j = 1; j < labels.length; j++) labels[j].y = Math.max(labels[j].y, labels[j - 1].y + 14);
  const over = labels.length ? Math.max(0, labels[labels.length - 1].y - (h - 26)) : 0;

  const toggle = (sym: string) => {
    const next = syms.includes(sym) ? syms.filter((s) => s !== sym) : [...syms, sym].slice(-MAX);
    if (next.length) store(next.join(","));
  };

  return (
    <Panel
      id="cmp-par"
      title="PAR MOD PAR"
      meta="ændring i %, alle fra 0"
      className="col-12"
      right={
        <span className="seg" role="group" aria-label="Periode">
          {SPANS.map(([v, text]) => (
            <button key={v} type="button" className={cls(span === v && "on")} aria-pressed={span === v} onClick={() => setSpan(v)}>
              {text}
            </button>
          ))}
        </span>
      }
    >
      <div className="cmp-chips" role="group" aria-label="Vælg op til fire par">
        {all.map((s) => {
          const k = syms.indexOf(s);
          return (
            <button key={s} type="button" className={cls("cmp-chip", k >= 0 && "on")} aria-pressed={k >= 0} onClick={() => toggle(s)}>
              {k >= 0 && <i style={{ background: INK[k] }} />}
              {s}
            </button>
          );
        })}
      </div>
      <div className="cmp-pairs">
        <div
          ref={box}
          className="cmp-chart"
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAt(Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - r.left) / Math.max(1, w - right)) * (days.length - 1)))));
          }}
          onPointerLeave={() => setAt(null)}
        >
          {w > 0 && lines.length > 0 && (
            <svg width={w} height={h} role="img" aria-label={`Ændring over ${days.length - 1} dage: ${lines.map((l) => `${l.s.sym} ${signed(l.last, 2)} procent`).join(", ")}`}>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={0} x2={w - right} y1={Y(t)} y2={Y(t)} stroke={t === 0 ? "var(--line-2)" : "var(--line)"} />
                  <text x={0} y={Y(t) - 3} className="cmp-tick">
                    {signed(t, step === 0.25 ? 2 : step < 1 ? 1 : 0)}%
                  </text>
                </g>
              ))}
              <g key={`${syms.join()}-${span}`} className="cmp-draw">
                {lines.map((l, k) => (
                  <path key={l.s.sym} d={l.v.map((v, j) => `${j ? "L" : "M"}${X(j).toFixed(1)},${Y(v).toFixed(1)}`).join("")} fill="none" stroke={INK[k]} strokeWidth={1.6} strokeDasharray={DASH[k]} strokeLinejoin="round" />
                ))}
              </g>
              {labels.map(({ k, y }) => (
                <text key={k} x={w - right + 6} y={y - over + 4} fill={INK[k]} className="cmp-name">
                  {lines[k].s.sym}
                </text>
              ))}
              {at != null && (
                <g>
                  <line x1={X(i)} x2={X(i)} y1={6} y2={h - 22} stroke="var(--dim)" strokeDasharray="1 3" />
                  {lines.map((l, k) => (
                    <circle key={k} cx={X(i)} cy={Y(l.v[i])} r={3} fill={INK[k]} />
                  ))}
                </g>
              )}
              <text x={at == null ? 0 : Math.max(0, Math.min(w - right - 80, X(i) - 40))} y={h - 6} className="cmp-tick">
                {at == null ? `${dayYear(days[0])} til ${dayYear(days[days.length - 1])}` : dayYear(days[i])}
              </text>
            </svg>
          )}
        </div>
        <div className="cmp-scroll">
          <table className="cmp-table tight">
            <thead>
              <tr>
                <th scope="col">Par</th>
                <th scope="col">{at == null ? "Ændring" : "På dagen"}</th>
                <th scope="col" title="Største fald fra en top i perioden">
                  Største fald
                </th>
                <th scope="col" title="Gennemsnitligt dagligt udsving i pips">
                  Udsving
                </th>
                <th scope="col">Trend</th>
                <th scope="col" title="Afstand til 10-dages gennemsnittet i ATR">
                  z
                </th>
                <th scope="col" title={`60 dages korrelation med ${syms[0]}`}>
                  Følger {syms[0]}
                </th>
                <th scope="col">Model</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, k) => (
                <tr key={l.s.sym}>
                  <th scope="row">
                    <button type="button" onClick={() => onSelect(l.s.sym)} title="Vis i chartet">
                      <i style={{ background: INK[k] }} />
                      {l.s.sym}
                    </button>
                  </th>
                  <td className={move(l.v[i])}>{signed(l.v[i], 2)}%</td>
                  <td>{num(l.dip, 2)}%</td>
                  <td>{num(l.s.atr / l.s.pip, 0)}</td>
                  <td>{signed(l.s.regime, 2)}</td>
                  <td>{signed(l.s.z, 2)}</td>
                  <td>{k === 0 ? <span className="faint">–</span> : signed(l.corr, 2)}</td>
                  <td>{l.s.pos > 0 ? "LONG" : l.s.pos < 0 ? "SHORT" : <span className="faint">flad</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">Vælg op til fire par. Tæt på +1,00 bevæger to par sig ens, så to handler på dem er næsten den samme risiko. Tæt på −1,00 går de modsat.</p>
        </div>
      </div>
    </Panel>
  );
}

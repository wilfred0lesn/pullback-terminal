"use client";

// Op til fire par i samme diagram, alle fra 0 %. Så ses det, hvem der har flyttet sig mest, og om de følges ad.
import { useMemo, useState } from "react";
import { pairLines } from "@/lib/compare";
import { cls, move, num, signed } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { useStored } from "@/lib/useStored";
import { Profile } from "../drawing/Profile";
import { Panel } from "../panels";

const SPANS = [["21", "1 mo."], ["63", "3 mo."], ["126", "6 mo."], ["252", "1 year"]] as const;
const MAX = 4;

export function PairCompare({ snap, start, onSelect }: { snap: Snapshot; /** Forvalgte par: dem med signal eller åben handel */ start: string[]; onSelect: (sym: string) => void }) {
  const [raw, store] = useStored("qs_cmp_pairs", "");
  const [span, setSpan] = useState("63");
  const all = useMemo(() => snap.syms.map((s) => s.sym), [snap.syms]);
  const syms = useMemo(() => {
    const kept = raw.split(",").filter((s) => all.includes(s));
    return (kept.length ? kept : [...new Set([...start, ...all])].slice(0, 3)).slice(0, MAX);
  }, [raw, all, start]);
  const { days, lines } = useMemo(() => pairLines(snap, syms, Number(span)), [snap, syms, span]);
  const toggle = (sym: string) => {
    const next = syms.includes(sym) ? syms.filter((s) => s !== sym) : [...syms, sym].slice(-MAX);
    if (next.length) store(next.join(","));
  };

  return (
    <Panel
      id="cmp-par"
      title="Pair against pair"
      meta="change in %, all from 0"
      className="col-12"
      right={
        <span className="seg" role="group" aria-label="Period">
          {SPANS.map(([v, text]) => (
            <button key={v} type="button" className={cls(span === v && "on")} aria-pressed={span === v} onClick={() => setSpan(v)}>
              {text}
            </button>
          ))}
        </span>
      }
    >
      <div className="cmp-chips" role="group" aria-label="Choose up to four pairs">
        {all.map((s) => {
          const k = syms.indexOf(s);
          return (
            <button key={s} type="button" className={cls("cmp-chip", k >= 0 && "on")} aria-pressed={k >= 0} onClick={() => toggle(s)}>
              {s}
            </button>
          );
        })}
      </div>
      <div className="cmp-pairs">
        {days.length > 1 ? (
          <Profile
            key={`${syms.join()}-${span}`}
            label={`Change over ${days.length - 1} days: ${lines.map((l) => `${l.s.sym} ${signed(l.last, 2)} percent`).join(", ")}`}
            x={days}
            series={lines.map((l, k) => ({ name: l.s.sym, v: l.v, main: k === 0 }))}
            refs={[{ y: 0, label: "", kind: "zero" }]}
            fmt={(v) => `${signed(v, 2)}%`}
            axis={(v, d) => (v ? signed(v, d) : "0")}
            height={300}
          />
        ) : (
          <div className="empty">No days in common to compare.</div>
        )}
        <div className="cmp-scroll">
          <table className="tbl static">
            <thead>
              <tr>
                <th scope="col">Pair</th>
                <th scope="col">Change</th>
                <th scope="col" title="Largest fall from a top in the period">
                  Largest fall
                </th>
                <th scope="col" title="Average daily range in pips">
                  Range
                </th>
                <th scope="col">Trend</th>
                <th scope="col" title="Distance to the 10-day average in ATR">
                  From the average
                </th>
                <th scope="col" title={`60-day correlation with ${syms[0]}`}>
                  Follows {syms[0]}
                </th>
                <th scope="col">Model</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, k) => (
                <tr key={l.s.sym}>
                  <th scope="row">
                    <button type="button" onClick={() => onSelect(l.s.sym)} title="Show on Terminal">
                      {l.s.sym}
                    </button>
                  </th>
                  <td className={move(l.last)}>{signed(l.last, 2)}%</td>
                  <td>{num(l.dip, 2)}%</td>
                  <td>{num(l.s.atr / l.s.pip, 0)}</td>
                  <td>{signed(l.s.regime, 2)}</td>
                  <td>{signed(l.s.z, 2)}</td>
                  <td>{k === 0 ? <span className="faint">–</span> : signed(l.corr, 2)}</td>
                  <td>{l.s.pos > 0 ? "buy" : l.s.pos < 0 ? "sell" : <span className="faint">out</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">Choose up to four pairs. Close to +1.00 two pairs move alike, so two trades in them are almost the same risk. Close to −1.00 they move opposite ways.</p>
        </div>
      </div>
    </Panel>
  );
}

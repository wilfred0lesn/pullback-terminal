"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { decimals, niceStep, scale, ticks } from "@/lib/drawing";
import { cls, day, dayYear, num, pct, rMult, signed } from "@/lib/format";
import { GRAVES } from "@/lib/graveyard";
import { check, dailyR, describe, search, WARM, type Found, type Px } from "@/lib/luck";
import { DimH, DimV, Drawing, Line, Text } from "../drawing";
import { parseMoney, parseNumber } from "../calc/parse";
import { Curve } from "../drawing/curve";
import { Sheet } from "../sheet";
import { Area, Pick, still } from "./bits";

const sg = (x: number, d = 1) => rMult(x, d);

function cumulative(x: Float64Array): number[] {
  const out = [0];
  for (const v of x) out.push(out[out.length - 1] + v);
  return out;
}

/** Den bedste strategi. Tiden efter testen er skjult, til man beder om den. */
function Result({ x, cut, open, days }: { x: Float64Array; cut: number; open: boolean; days: string[] }) {
  const cum = useMemo(() => cumulative(x), [x]);
  const n = cum.length - 1;
  const [a, b] = [cum[cut], cum[n] - cum[cut]];
  // Samme skala før og efter, så afsløringen ikke flytter det, man allerede har set
  const [lo, hi] = [Math.min(...cum), Math.max(...cum)];
  return (
    <Drawing className="hm-path" label={`The best strategy: ${sg(a)} in the test period${open ? `, ${sg(b)} afterwards` : ". The rest is hidden"}`}>
      {({ w, h }) => {
        const [x0, x1, y0, y1] = [44, w - 74, 46, h - 14];
        const X = scale(0, n, x0, x1);
        const Y = scale(lo, hi, y1, y0);
        const step = niceStep(hi - lo, Math.max(3, (y1 - y0) / 56));
        const c = X(cut);
        return (
          <>
            {ticks(lo, hi, step).map((v) => (
              <g key={v}>
                {v === 0 ? <Line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} kind="centre" /> : <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />}
                <Text x={x0 - 8} y={Y(v)} anchor="end" tone="dim">{v === 0 ? "0" : signed(v, decimals(step))}</Text>
              </g>
            ))}
            <DimH y={18} x1={x0} x2={c} label={w > 620 ? `Test period, ${day(days[WARM], false)} to ${dayYear(days[WARM + cut - 1])}` : "Test period"} size={12} />
            <DimH y={18} x1={c} x2={x1} label={w > 620 ? `Afterwards, to ${dayYear(days[days.length - 1])}` : "Afterwards"} size={12} />
            <Line x1={c} x2={c} y1={10} y2={y1} />
            <Curve values={open ? cum : cum.slice(0, cut + 1)} X={X} Y={Y} />
            {!open && <Text x={(c + x1) / 2} y={(y0 + y1) / 2} anchor="middle" size={13} tone="dim">Hidden</Text>}
            <DimV x={c - 26} y1={Y(0)} y2={Y(a)} label={sg(a)} />
            {open && (
              <>
                <Line x1={c} x2={x1 + 44} y1={Y(a)} y2={Y(a)} kind="hair" />
                <DimV x={x1 + 36} y1={Y(a)} y2={Y(cum[n])} label={sg(b)} />
              </>
            )}
          </>
        );
      }}
    </Drawing>
  );
}

function Machine({ px, days }: { px: Px[]; days: string[] }) {
  const wd = useMemo(() => days.map((d) => new Date(`${d}T00:00:00Z`).getUTCDay() - 1), [days]);
  const cut = Math.floor((days.length - WARM) / 2);
  const [target, setTarget] = useState(1000);
  const [found, setFound] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const go = () => {
    const seed = Math.floor(Math.random() * 1e6) + 1;
    const all: Found[] = [];
    setOpen(false);
    setBusy(true);
    const frames = still() ? 1 : Math.min(45, target);
    const step = (k: number) => {
      // Starter langsomt, så man ser de første vindere skifte
      const to = k === frames ? target : Math.max(k, Math.round(target * (k / frames) ** 3));
      if (to > all.length) all.push(...search(px, wd, seed, all.length, to, cut));
      setFound([...all]);
      if (k < frames) timer.current = window.setTimeout(() => step(k + 1), 55);
      else setBusy(false);
    };
    step(1);
  };
  const top = useMemo(() => [...found].sort((a, b) => b.t - a.t).slice(0, 10), [found]);
  const best = top[0];
  const x = useMemo(() => (best ? dailyR(best.s, px[best.s.p], wd) : null), [best, px, wd]);
  const avg = (k: "before" | "after") => top.reduce((s, f) => s + f[k], 0) / Math.max(1, top.length);

  return (
    <>
      <div className="valg">
        <Pick label="Random strategies" value={target} options={[[10, "10"], [100, "100"], [1000, "1,000"], [5000, "5,000"]]} onChange={(v) => { setTarget(v); setFound([]); setOpen(false); }} />
        <div className="tools">
          <button type="button" className={cls("btn", !best && "pri")} disabled={busy} onClick={go}>
            {busy ? `Trying ${num(found.length, 0)}` : best ? "Try again" : "Start"}
          </button>
          {best && !busy && !open && (
            <button type="button" className="btn pri" onClick={() => setOpen(true)}>
              Show what happened afterwards
            </button>
          )}
        </div>
      </div>
      <div className="grid">
        <Area title={best ? `The best of ${num(found.length, 0)}` : "How good can pure chance look?"} className="col-8">
          {best && x ? (
            <>
              <p className="tm-say" aria-live={busy ? "off" : "polite"}>{describe(best.s, px[best.s.p].sym)}.</p>
              <Result x={x} cut={cut} open={open} days={days} />
              {open && (
                <div className="dom" role="status">
                  <b>{best.after < best.before / 2 ? "It was luck" : "It held up this time"}</b>
                  <p>
                    {best.after < best.before / 2
                      ? `The rules were drawn at random. Still, the best one looked like a winner with ${sg(best.before)}, because the machine looked at ${num(found.length, 0)} and showed you only one.`
                      : "That also happens by luck. The rules are still drawn at random. Try a few more times, and notice how often the best one falls apart."}{" "}
                    Always ask: How many were tried before I was shown this one?
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className="tm-say">The machine draws trading rules at random, tries them on the past year&apos;s real prices with costs, and shows you only the best one. It looks like a winner. Then see what happened afterwards.</p>
          )}
        </Area>
        <Area title="The ten best in the test" className="col-4" flush>
          {top.length ? (
            <table className="tbl static">
              <thead>
                <tr><th>No.</th><th className="l">Pair</th><th>Test</th><th>Afterwards</th></tr>
              </thead>
              <tbody>
                {top.map((f, i) => (
                  <tr key={f.s.id} title={describe(f.s, px[f.s.p].sym)}>
                    <td>{i + 1}</td>
                    <td className="l">{px[f.s.p].sym}</td>
                    <td className="white">{sg(f.before)}</td>
                    <td className={open ? (f.after > 0 ? "white" : "dn") : "dim"}>{open ? sg(f.after) : "hidden"}</td>
                  </tr>
                ))}
                <tr className="tot">
                  <td /><td className="l">Average</td>
                  <td>{sg(avg("before"))}</td>
                  <td>{open ? sg(avg("after")) : "hidden"}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="empty">Press Start, and they appear here.</p>
          )}
        </Area>
      </div>
    </>
  );
}

const PRESET: [string, number, number, number, number, number][] = [
  ["YouTube strategy", 65, 1, 1, 50, 100],
  ["High hit rate", 90, 0.2, 1.5, 100, 1],
  ["Long test", 45, 1.6, 1, 1000, 20],
];
const VERDICT = {
  loss: ["Loses money", "The average is zero or negative. The hit rate can look good, but the losses are too large compared with the gains."],
  luck: ["Could easily be luck", "A result this good often shows up by itself when this many versions are tried."],
  weak: ["Promising, not proven", "Luck is a less likely explanation, but not ruled out. It must be tested on new prices."],
  strong: ["Hard to explain by luck", "The numbers are strong if they are correct, costs are deducted and the number of tries is honest. Test on new prices anyway."],
} as const;

function Field({ label, value, unit, onChange }: { label: string; value: string; unit?: string; onChange: (v: string) => void }) {
  return (
    <label>
      {label}{unit && ` (${unit})`}
      <input className="inp" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Checker() {
  const [v, setV] = useState(["65", "1", "1", "50", "100"]);
  const set = (i: number) => (x: string) => setV(v.map((o, j) => (j === i ? x : o)));
  const [win, gain, loss, n, tries] = v.map((x, i) => (i < 3 ? parseNumber(x) : parseMoney(x)));
  const ok = v.every((x) => x.trim() !== "") && win > 0 && win < 100 && gain > 0 && loss > 0 && n >= 2 && n <= 1e6 && tries >= 1 && tries <= 1e6;
  const c = ok ? check(win / 100, gain, loss, n, tries) : null;
  const pc = (p: number) => (p < 0.001 ? "below 0.1%" : p > 0.99 ? "above 99%" : pct(100 * p, p < 0.1 ? 1 : 0));
  return (
    <Area title="Is it luck? Check a strategy" className="col-12">
      <div className="hm-check">
        <div>
          <div className="tools" role="group" aria-label="Examples">
            {PRESET.map(([name, ...p]) => (
              <button key={name} type="button" className="btn sm" onClick={() => setV(p.map((q) => String(q)))}>{name}</button>
            ))}
          </div>
          <div className="hm-form">
            <Field label="Wins" value={v[0]} unit="%" onChange={set(0)} />
            <Field label="Gain" value={v[1]} unit="R" onChange={set(1)} />
            <Field label="Loss" value={v[2]} unit="R" onChange={set(2)} />
            <Field label="Trades" value={v[3]} onChange={set(3)} />
            <Field label="Versions tried" value={v[4]} onChange={set(4)} />
          </div>
          <p className="note">1 R is what you risk on a trade. Calculated as independent trades with a fixed gain and a fixed loss. Real trades swing more, so the verdict is rather too mild than too strict.</p>
        </div>
        {c ? (
          <div>
            <div className="dom" aria-live="polite">
              <b>{VERDICT[c.verdict][0]}</b>
              <p>{VERDICT[c.verdict][1]} The chance of this by pure luck is <strong>{pc(c.pN)}</strong> {tries > 1 ? `(best of ${num(tries, 0)} independent tries)` : "(one try)"}.</p>
            </div>
            <CheckDrawing mean={c.mean} luck={c.luck} n={n} need={c.need} />
          </div>
        ) : (
          <p className="empty">Fill in every field. Wins must be between 0 and 100%, and there must be at least two trades.</p>
        )}
      </div>
    </Area>
  );
}

/** To mål: strategiens gennemsnit mod det, held alene giver, og dine handler mod dem, et bevis kræver */
function CheckDrawing({ mean, luck, n, need }: { mean: number; luck: number; n: number; need: number | null }) {
  const top = Math.max(luck, mean, 0.01);
  const low = Math.min(0, mean, luck);
  return (
    <Drawing height={186} label={`Average per trade ${sg(mean, 2)}. Luck alone typically gives ${sg(luck, 2)} for the best one. ${need === null ? "It cannot be proven." : `Proof needs ${num(need, 0)} trades, you have ${num(n, 0)}.`}`}>
      {({ w }) => {
        const [x0, x1] = [14, w - 14];
        const pad = (top - low) * 0.12;
        const X = scale(low - pad, top + pad, x0, x1);
        const step = niceStep(top - low, Math.max(3, w / 130));
        const all = Math.max(n, need ?? n);
        const N = scale(0, all, x0, x1);
        const [a, b] = [X(Math.min(0, luck)), X(Math.max(0, luck))];
        const over = X(mean) > w * 0.6;
        return (
          <>
            <Text x={x0} y={10} tone="dim">Average per trade</Text>
            <rect className="dw-band" x={a} y={26} width={Math.max(1, b - a)} height={26} />
            <Line x1={X(0)} x2={X(0)} y1={20} y2={60} kind="centre" />
            <Line x1={X(mean)} x2={X(mean)} y1={20} y2={60} kind="trade" />
            <Text x={X(mean) + (over ? -8 : 8)} y={39} anchor={over ? "end" : "start"} size={16} tone="ink" clear>{sg(mean, 2)}</Text>
            <Line x1={x0} x2={x1} y1={60} y2={60} />
            {ticks(low - pad, top + pad, step).map((v) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={60} y2={65} />
                <Text x={Math.max(x0 + 16, Math.min(x1 - 16, X(v)))} y={75} anchor="middle" tone="dim">{v === 0 ? "0" : signed(v, decimals(step))}</Text>
              </g>
            ))}
            <Text x={x1} y={10} anchor="end">{w < 460 ? `Grey area: luck, ${sg(luck, 2)}` : `Grey area: luck alone typically gives ${sg(luck, 2)}`}</Text>
            <Line x1={x0} x2={x1} y1={98} y2={98} kind="hair" />
            <Text x={x0} y={114} tone="dim">Trades</Text>
            <rect className="dw-gain" x={x0} y={128} width={Math.max(2, N(n) - x0)} height={12} />
            {need !== null && <Line x1={N(need)} x2={N(need)} y1={122} y2={176} kind="dash" className="is-ink" />}
            <Text x={x1} y={114} anchor="end">{need === null ? "Cannot be proven" : n >= need ? "Enough trades for proof" : `You have ${num(n, 0)}`}</Text>
            {need !== null && <DimH y={164} x1={x0} x2={N(need)} label={`${num(need, 0)} trades for proof`} />}
          </>
        );
      }}
    </Drawing>
  );
}

export default function LuckTerminal({ px, days }: { px: Px[]; days: string[] }) {
  const ready = px.length > 0 && days.length >= WARM + 60;
  return (
    <Sheet page="held" title="Luck Machine" sub="How good can pure chance look?">
      {ready ? <Machine px={px} days={days} /> : <p className="empty">There are not enough prices yet. The check below works anyway.</p>}
      <div className="grid">
        <Checker />
        <Area title={`The graveyard: ${GRAVES.length} tests we have dropped`} aside="1 bp is 0.01%. Rules locked before results were seen." className="col-12" flush>
          <table className="tbl static hm-graves">
            <thead>
              <tr><th>Date</th><th className="l">Test</th><th className="l">Idea</th><th className="l">Result</th><th className="l">Why</th></tr>
            </thead>
            <tbody>
              {GRAVES.map((g) => (
                <tr key={g.name}>
                  <td><time dateTime={g.d}>{dayYear(g.d)}</time></td>
                  <td className="l white">{g.name}</td>
                  <td className="l">{g.idea}</td>
                  <td className="l white">{g.res}</td>
                  <td className="l">{g.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Area>
      </div>
    </Sheet>
  );
}

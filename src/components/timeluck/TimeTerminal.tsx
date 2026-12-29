"use client";

import { useEffect, useMemo, useState } from "react";
import { PHASES, type AccountSettings } from "@/lib/config";
import { niceStep, scale, ticks } from "@/lib/drawing";
import { cls, dayYear, signed, signedUsd, usd } from "@/lib/format";
import { meanR, replay, replayChallenge, startMonths, tally, type End, type Feed, type Run, type Tally } from "@/lib/timemachine";
import { DimV, Drawing, Hatch, Line, Text } from "../drawing";
import { Curve } from "../drawing/curve";
import { Sheet } from "../sheet";
import { Area, Pick, still } from "./bits";

interface Props {
  feed: Feed | null;
  accounts: { id: string; name: string; settings: AccountSettings }[];
  /** Modellens kant uden for træningsdata */
  edge: number;
}
/** Målene i en ny challenge: første fase og verification, i procent */
const goalOf = (id: string) => PHASES.find((p) => p.id === id)!.targetPct;
const T1 = goalOf("Challenge");
const T2 = goalOf("Verification");
const MARK: Record<End, string> = { pass: "✓", dead: "×", open: "–", cut: "·" };
const WORD: Record<End, string> = { pass: "passed", dead: "failed", open: "was still running", cut: "is not finished, because the data ends" };
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (d: string) => `${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const share = (t: Tally, k: "pass" | "dead" | "open") => (t.n ? `${Math.round((100 * t[k]) / t.n)}%` : "–");
const took = (d: number | null) => (d === null ? undefined : d < 60 ? `typically ${d} days` : `typically ${Math.round(d / 30.4)} months`);

/** Forløbet som tegning: saldoen i trapper, gulvet som en tyk streg, målet stiplet og faldet fra toppen skraveret */
function PathChart({ run, shown, from, pass, pass2, floor }: { run: Run; shown: number; from: number; pass: number; pass2: number; floor: number }) {
  const t0 = Date.parse(run.start);
  const t1 = Math.max(Date.parse(run.endDate), t0 + 30 * 864e5);
  const pts = run.steps.slice(0, shown);
  const p2 = run.phase2At;
  const inTwo = p2 !== undefined && shown > p2;
  // Ny fase: saldoen begynder forfra, så de to faser er hver sin kurve
  const legs = p2 ? [pts.slice(0, p2), pts.slice(p2)] : [pts];
  const last = pts.at(-1)?.bal ?? from;
  return (
    <Drawing className="tm-path" label={`The balance from ${dayYear(run.start)} to ${dayYear(run.endDate)}. The account ${WORD[run.end]}. Floor ${usd(floor, 0)}${Number.isFinite(pass) ? `, target ${usd(pass, 0)}` : ""}. Balance now ${usd(last, 0)}, ${signedUsd(last - from, 0)}.`}>
      {({ w, h }) => {
        const wide = w >= 560;
        const [x0, x1, y0, y1] = [14, w - (wide ? 164 : 84), 14, h - 26];
        const bals = [from, floor, ...run.steps.map((s) => s.bal), ...(Number.isFinite(pass) ? [pass] : []), ...(p2 ? [pass2] : [])];
        const [lo, hi] = [Math.min(...bals), Math.max(...bals)];
        const pad = (hi - lo) * 0.08 || 1;
        // Lidt ekstra luft i toppen, så målet på gevinsten kan stå over kurven
        const Y = scale(lo - pad, hi + pad, y1, y0 + 22);
        const X = scale(t0, t1, x0, x1);
        const step = niceStep(hi - lo, Math.max(3, (y1 - y0) / 52));
        const goal = inTwo ? pass2 : pass;
        const marks = [{ v: floor, text: `Floor ${usd(floor, 0)}` }, ...(Number.isFinite(goal) ? [{ v: goal, text: `Target ${usd(goal, 0)}` }] : [])];
        const x2 = p2 ? X(Date.parse(run.steps[p2 - 1].d)) : null;
        const end = pts.length ? X(Date.parse(pts[pts.length - 1].d)) : x0;
        // Tidsaksen: så mange hele måneder, der er plads til
        const all = (t1 - t0) / (30.44 * 864e5);
        const every = [1, 2, 3, 6, 12, 24].find((n) => (n * (x1 - x0)) / all > 62) ?? 24;
        const d0 = new Date(t0);
        const at = Array.from({ length: Math.floor(all / every) + 1 }, (_, i) => new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + i * every, 1)));
        return (
          <>
            {ticks(lo - pad, hi + pad, step).map((v) => (
              <g key={v}>
                <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />
                <Line x1={x1} x2={x1 + 5} y1={Y(v)} y2={Y(v)} />
                {!marks.some((m) => Math.abs(Y(m.v) - Y(v)) < 16) && <Text x={x1 + 10} y={Y(v)} tone="dim">{usd(v, 0)}</Text>}
              </g>
            ))}
            <Line x1={x1} x2={x1} y1={y0} y2={y1} />
            <Line x1={x0} x2={x1} y1={y1} y2={y1} />
            {at.map((d) => (
              <g key={d.getTime()}>
                <Line x1={X(d.getTime())} x2={X(d.getTime())} y1={y1} y2={y1 + 5} />
                {X(d.getTime()) < x1 - 56 && <Text x={X(d.getTime()) + 3} y={y1 + 14} tone="dim">{`${MONTH[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`}</Text>}
              </g>
            ))}
            {Number.isFinite(pass) && <Line x1={x0} x2={x2 ?? x1} y1={Y(pass)} y2={Y(pass)} kind="dash" className="is-ink" />}
            {x2 !== null && (
              <>
                <Line x1={x2} x2={x2} y1={y0} y2={y1} />
                <Line x1={x2} x2={x1} y1={Y(pass2)} y2={Y(pass2)} kind="dash" className="is-ink" />
                <Text x={x2 + 6} y={y0 + 6} clear>Phase 2</Text>
              </>
            )}
            <Line x1={x0} x2={x1} y1={Y(floor)} y2={Y(floor)} kind="trade" />
            {marks.map((m) => <Text key={m.text} x={x1 + 10} y={Y(m.v)} tone="ink">{wide ? m.text : usd(m.v, 0)}</Text>)}
            {legs.map((l, k) => {
              const start = k ? (x2 as number) : x0;
              const xs = [start, ...l.map((s) => X(Date.parse(s.d)))];
              const vs = [from, ...l.map((s) => s.bal)];
              if (k && !l.length) return null;
              return <Curve key={k} steps values={vs} X={(i) => xs[i]} Y={Y} end={k === legs.length - 1 && run.end !== "pass" && run.end !== "dead" && shown === run.steps.length ? x1 : undefined} />;
            })}
            {pts.length > 0 && <DimV x={Math.min(end + 28, x1 - 34)} y1={Y(from)} y2={Y(last)} label={signedUsd(last - from, 0)} />}
          </>
        );
      }}
    </Drawing>
  );
}

function Replay({ run, feed, from, pass, pass2, floor }: { run: Run; feed: Feed; from: number; pass: number; pass2: number; floor: number }) {
  const [shown, setShown] = useState(run.steps.length);
  const [play, setPlay] = useState(false);
  const n = run.steps.length;
  useEffect(() => {
    if (!play) return;
    const id = window.setTimeout(() => {
      setShown((x) => Math.min(n, x + 1));
      if (shown + 1 >= n) setPlay(false);
    }, Math.max(40, Math.min(350, 6000 / n)));
    return () => window.clearTimeout(id);
  }, [play, shown, n]);
  const last = shown ? run.steps[shown - 1] : null;
  const worst = run.steps.length ? run.steps.reduce((a, s) => (s.usd < a.usd ? s : a)) : null;
  const t = worst && feed.model.trades[worst.i];
  return (
    <Area title={`Started in ${monthName(run.start)}`} className="col-7 tm-replay" label="Replay">
      <p className="tm-say">
        The account {WORD[run.end]}
        {run.end === "pass" || run.end === "dead" ? ` on ${dayYear(run.endDate)}` : ""} after {n} {n === 1 ? "trade" : "trades"}.
      </p>
      <p className="note">
        {worst && worst.usd < 0 && t && `Largest loss: ${feed.model.syms[t[0]]} ${t[1] > 0 ? "buy" : "sell"}, ${signedUsd(worst.usd, 0)}, closed ${dayYear(worst.d)}. `}
        {run.phase2At !== undefined && `The first phase was passed after ${run.phase2At} trades. Then the balance started over. `}
        {run.end === "dead" && "Failed means here that the buffer no longer covered the smallest trade, or that the floor was hit."}
      </p>
      <PathChart run={run} shown={shown} from={from} pass={pass} pass2={pass2} floor={floor} />
      <div className="tm-ctl">
        <button
          type="button"
          className="btn"
          disabled={!n}
          onClick={() => {
            if (play) return setPlay(false);
            if (still()) return setShown(n);
            setShown(0);
            setPlay(true);
          }}
        >
          {play ? "Stop" : "Play"}
        </button>
        <input className="scrub" type="range" min={0} max={n} value={shown} aria-label="Trade number" onChange={(e) => { setPlay(false); setShown(Number(e.target.value)); }} />
        <span className="tm-now">
          {last ? dayYear(last.d) : dayYear(run.start)} <b>{usd(last?.bal ?? from, 0)}</b>
        </span>
      </div>
    </Area>
  );
}

/** Udfaldene som én bjælke: fyldt = bestod, tom = stadig i gang, skraveret = døde */
function Outcomes({ t }: { t: Tally }) {
  return (
    <Drawing height={22} label={t.n ? `${share(t, "pass")} passed, ${share(t, "open")} still running, ${share(t, "dead")} failed` : "No complete periods"}>
      {({ w, h }) => {
        const X = scale(0, Math.max(1, t.n), 0, w - 1);
        const [a, b] = [X(t.pass), X(t.pass + t.open)];
        return (
          <>
            <rect className="dw-l dw-edge-2" x={0.5} y={2.5} width={w - 1} height={h - 5} />
            {t.pass > 0 && <rect className="dw-gain" x={0} y={2} width={a} height={h - 4} />}
            {t.dead > 0 && <Hatch x={b} y={2} w={w - b} h={h - 4} gap={4} strong outline />}
          </>
        );
      }}
    </Drawing>
  );
}

function Outcome({ k, sub, t, on, onPick }: { k: string; sub: string; t: Tally; on: boolean; onPick: () => void }) {
  const cell = (id: "pass" | "dead" | "open", extra?: string) => (
    <td data-k={{ pass: "Passed", dead: "Failed", open: "Still running" }[id]}>
      <b>{share(t, id)}</b> <small>{t[id]} of {t.n}{extra ? `, ${extra}` : ""}</small>
    </td>
  );
  return (
    <tr className={cls(on && "on")} onClick={onPick}>
      <td>
        <b>{k}</b> <small>{sub}</small>
      </td>
      <td className="tm-bar">
        <Outcomes t={t} />
      </td>
      {cell("pass", took(t.medDays.pass))}
      {cell("dead", took(t.medDays.dead))}
      {cell("open")}
    </tr>
  );
}

export default function TimeTerminal({ feed, accounts, edge }: Props) {
  const [id, setId] = useState(accounts[0]?.id ?? "");
  const [who, setWho] = useState<"now" | "new">("now");
  const [months, setMonths] = useState(24);
  const [honest, setHonest] = useState<"oos" | "raw">("oos");
  const [pick, setPick] = useState<string | null>(null);
  const acc = accounts.find((a) => a.id === id) ?? accounts[0];
  const mean = useMemo(() => (feed ? meanR(feed) : 0), [feed]);
  const view = useMemo(() => {
    if (!feed || !acc) return null;
    const starts = startMonths(feed);
    const shift = honest === "oos" ? edge - mean : 0;
    const a = acc.settings;
    const pack = (runs: Run[], bal: number) => ({ runs, t: tally(runs, months, feed.last), bal });
    return {
      now: pack(starts.map((d) => replay(feed, a, a.balance, d, months, shift)), a.balance),
      new: pack(starts.map((d) => replayChallenge(feed, a, T1, T2, d, months, shift)), a.acctSize),
    };
  }, [feed, acc, months, honest, edge, mean]);

  if (!feed || !acc || !view)
    return (
      <Sheet page="tid" title="Time Machine" sub="What if you had started in another month?">
        <p className="empty">No trades to replay yet. The page works when the terminal has loaded prices and calculated the model&apos;s trades.</p>
      </Sheet>
    );
  const s = acc.settings;
  const cur = view[who];
  const run = cur.runs.find((r) => r.start === pick) ?? cur.runs.find((r) => r.start >= "2020-01-01") ?? cur.runs[0];
  const years = [...new Set(cur.runs.map((r) => r.start.slice(0, 4)))];
  const by = new Map(cur.runs.map((r) => [r.start.slice(0, 7), r]));
  const floor = s.acctSize * (1 - s.maxLossPct / 100);
  const target = who === "new" ? T1 : s.targetPct;
  const pass = target > 0 ? s.acctSize * (1 + target / 100) : Infinity;
  const t = cur.t;

  return (
    <Sheet page="tid" title="Time Machine" sub="What if you had started in another month? The model's real trades, with your risk rules.">
      <div className="valg">
        {accounts.length > 1 && <Pick label="Rules from" value={acc.id} options={accounts.map((a) => [a.id, a.name])} onChange={setId} />}
        <Pick label="Start with" value={who} options={[["now", `Your balance ${usd(s.balance, 0)}`], ["new", `New challenge ${usd(s.acctSize, 0)}`]]} onChange={setWho} />
        <Pick label="Time" value={months} options={[[12, "1 year"], [24, "2 years"], [60, "5 years"]]} onChange={setMonths} />
        <Pick label="Edge per trade" value={honest} options={[["oos", `Cautious ${signed(edge)} R`], ["raw", `Backtest ${signed(mean)} R`]]} onChange={setHonest} />
      </div>

      <div className="grid">
        <section className="panel col-12" aria-label="Outcome">
          <table className="tbl tm-out">
            <thead>
              <tr>
                <th>Start with</th>
                <th className="l">Share of starting months</th>
                <th>Passed</th>
                <th>Failed</th>
                <th>Still running</th>
              </tr>
            </thead>
            <tbody>
              <Outcome k="Your balance" sub={s.targetPct > 0 ? usd(s.balance, 0) : `${usd(s.balance, 0)}, no target`} t={view.now.t} on={who === "now"} onPick={() => setWho("now")} />
              <Outcome k="New challenge" sub={`first +${T1}%, then +${T2}%`} t={view.new.t} on={who === "new"} onPick={() => setWho("new")} />
            </tbody>
          </table>
          <p className="note tm-warn">
            Do not read the shares as your chance. Nearby months share almost all trades, so {t.n} starting months are only about {t.separate} separate periods.
          </p>
        </section>

        <Area title="Choose a starting month" className="col-5">
          <table className="tm-map" aria-label="Outcome per starting month">
            <thead>
              <tr>
                <th scope="col">Start</th>
                {MONTH.map((m) => (
                  <th key={m} scope="col" aria-label={m}>
                    {m.slice(0, 3)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <tr key={y}>
                  <th scope="row">{y}</th>
                  {MONTH.map((_, i) => {
                    const r = by.get(`${y}-${String(i + 1).padStart(2, "0")}`);
                    return (
                      <td key={i}>
                        {r && (
                          <button type="button" className={cls(r.end, r === run && "on")} aria-pressed={r === run} aria-label={`${monthName(r.start)}: ${WORD[r.end]}`} title={`${monthName(r.start)}: ${WORD[r.end]}`} onClick={() => setPick(r.start)}>
                            <span>{MARK[r.end]}</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="tm-key">
            <li className="pass"><i>✓</i> passed</li>
            <li className="dead"><i><span>×</span></i> failed</li>
            <li className="open"><i>–</i> still running</li>
            <li className="cut"><i>·</i> the data ends first</li>
          </ul>
          <p className="note">Each field is an account that opens on the first of the month and takes the model&apos;s trades in the order they came, one at a time.</p>
        </Area>

        <Replay key={`${run.start}-${who}-${months}-${honest}-${acc.id}`} run={run} feed={feed} from={cur.bal} pass={pass} pass2={s.acctSize * (1 + T2 / 100)} floor={floor} />
      </div>
      <p className="note foot">
        The model&apos;s rules were chosen with knowledge of some of the years, and there were fewer currency pairs before 2020. That is why the cautious edge is selected from the start: every trade is moved by the same amount, so the average matches what the model has done on prices it was not built on. A stop costs the same in dollars as today, and FTMO&apos;s daily loss limit, the fee and changes in swap are not included.
      </p>
    </Sheet>
  );
}

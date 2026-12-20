"use client";

import { useEffect, useMemo, useState } from "react";
import { PHASES, type AccountSettings } from "@/lib/config";
import { cls, dayYear, num, signedUsd, usd } from "@/lib/format";
import { meanR, replay, replayChallenge, startMonths, tally, type End, type Feed, type Run, type Tally } from "@/lib/timemachine";
import { Cell, Pick, Shell, still, useSize } from "./bits";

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
const WORD: Record<End, string> = { pass: "bestod", dead: "døde", open: "var stadig i gang", cut: "er ikke færdig, fordi data slutter" };
const MON = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const monthName = (d: string) => `${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const share = (t: Tally, k: "pass" | "dead" | "open") => (t.n ? `${Math.round((100 * t[k]) / t.n)} %` : "–");
const took = (d: number | null) => (d === null ? "ingen" : d < 60 ? `typisk ${d} dage` : `typisk ${Math.round(d / 30.4)} måneder`);

function PathChart({ run, shown, from, pass, pass2, floor }: { run: Run; shown: number; from: number; pass: number; pass2: number; floor: number }) {
  const [ref, w, h] = useSize();
  const t0 = Date.parse(run.start);
  const t1 = Math.max(Date.parse(run.endDate), t0 + 30 * 864e5);
  const bals = [from, ...run.steps.map((s) => s.bal)];
  const lo = Math.min(floor, ...bals);
  const hi = Math.max(Number.isFinite(pass) ? pass : 0, ...bals);
  const pad = (hi - lo) * 0.1 || 1;
  const X = (d: number) => 8 + ((d - t0) / (t1 - t0)) * (w - 16);
  const Y = (v: number) => 8 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (h - 16);
  const pts = run.steps.slice(0, shown);
  const p2 = run.phase2At;
  const x2 = p2 ? X(Date.parse(run.steps[p2 - 1].d)) : null;
  let d = `M${X(t0)},${Y(from)}`;
  pts.forEach((s, k) => {
    if (k === p2) d += `M${x2},${Y(from)}`;
    d += `H${X(Date.parse(s.d)).toFixed(1)}V${Y(s.bal).toFixed(1)}`;
  });
  return (
    <div className="bl-chart tl-path" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Balancen fra ${dayYear(run.start)} til ${dayYear(run.endDate)}. Kontoen ${WORD[run.end]}.`}>
          {Number.isFinite(pass) && (
            <>
              <line className="goal" x1={0} x2={x2 ?? w} y1={Y(pass)} y2={Y(pass)} />
              <text x={6} y={Y(pass) + 14}>MÅL {usd(pass, 0)}</text>
            </>
          )}
          <line className="stop" x1={0} x2={w} y1={Y(floor)} y2={Y(floor)} />
          <text x={6} y={Y(floor) + 14}>GULV {usd(floor, 0)}</text>
          {x2 !== null && (
            <>
              <line className="now" x1={x2} x2={x2} y1={0} y2={h} />
              <line className="goal" x1={x2} x2={w} y1={Y(pass2)} y2={Y(pass2)} />
              <text x={w - 6} y={Y(pass2) - 6} textAnchor="end">FASE 2 · MÅL {usd(pass2, 0)}</text>
            </>
          )}
          <path className="bal" d={d} />
          {pts.map((s) => (
            <circle key={s.i} className={s.usd >= 0 ? "won" : "lost"} cx={X(Date.parse(s.d))} cy={Y(s.bal)} r={pts.length > 60 ? 1.8 : 3} />
          ))}
        </svg>
      )}
    </div>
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
    <section className="tl-replay" aria-label="Afspilning">
      <div className="tl-say">
        <h2>STARTET I {monthName(run.start).toUpperCase()}</h2>
        <p className="big">
          Kontoen <b className={run.end}>{WORD[run.end]}</b>
          {run.end === "pass" || run.end === "dead" ? ` ${dayYear(run.endDate)}` : ""} efter {n} {n === 1 ? "handel" : "handler"}.
        </p>
        {worst && worst.usd < 0 && t && (
          <p>
            Dyreste handel: {feed.model.syms[t[0]]} {t[1] > 0 ? "køb" : "salg"}, {signedUsd(worst.usd, 0)}, lukket {dayYear(worst.d)}.
          </p>
        )}
        {run.phase2At !== undefined && <p>Første fase blev bestået efter {run.phase2At} handler. Derefter begyndte saldoen forfra.</p>}
        {run.end === "dead" && <p>Død betyder her, at bufferen ikke længere rakte til den mindste handel, eller at gulvet blev ramt.</p>}
      </div>
      <PathChart run={run} shown={shown} from={from} pass={pass} pass2={pass2} floor={floor} />
      <div className="tl-ctl">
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
          {play ? "STOP" : "AFSPIL"}
        </button>
        <input className="bl-scrub" type="range" min={0} max={n} value={shown} aria-label="Handel nummer" onChange={(e) => { setPlay(false); setShown(Number(e.target.value)); }} />
        <span className="tl-now">
          {last ? dayYear(last.d) : dayYear(run.start)} · <b>{usd(last?.bal ?? from, 0)}</b>
        </span>
      </div>
    </section>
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
      <Shell name="TIDSMASKINEN" sub="RIGTIGE HANDLER, ANDEN START" active="tid">
        <section className="bl-head"><h1>Ingen handler at afspille endnu</h1><p>Siden virker, når terminalen har hentet kurser og beregnet modellens handler.</p></section>
      </Shell>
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
    <Shell name="TIDSMASKINEN" sub="RIGTIGE HANDLER, ANDEN START" active="tid">
      <section className="bl-head">
        <h1>Hvad hvis du var startet en anden måned?</h1>
        <p>Hvert felt er en konto, der åbner den første i måneden og tager modellens handler i den rækkefølge, de kom, én ad gangen og med dine regler for risiko. Vælg en måned for at se forløbet.</p>
      </section>

      <div className="tl-picks">
        {accounts.length > 1 && <Pick label="REGLER FRA" value={acc.id} options={accounts.map((a) => [a.id, a.name.toUpperCase()])} onChange={setId} />}
        <Pick label="START MED" value={who} options={[["now", `DIN BALANCE ${usd(s.balance, 0)}`], ["new", `NY CHALLENGE ${usd(s.acctSize, 0)}`]]} onChange={setWho} />
        <Pick label="TID" value={months} options={[[12, "1 ÅR"], [24, "2 ÅR"], [60, "5 ÅR"]]} onChange={setMonths} />
        <Pick label="KANT PR. HANDEL" value={honest} options={[["oos", `FORSIGTIG ${edge >= 0 ? "+" : ""}${num(edge)}R`], ["raw", `BACKTEST ${mean >= 0 ? "+" : ""}${num(mean)}R`]]} onChange={setHonest} />
      </div>

      <div className="bl-cells">
        <Cell k="BESTOD" v={share(t, "pass")} s={`${t.pass} af ${t.n} · ${took(t.medDays.pass)}`} c="tl-pass" />
        <Cell k="DØDE" v={share(t, "dead")} s={`${t.dead} af ${t.n} · ${took(t.medDays.dead)}`} c="tl-dead" />
        <Cell k="STADIG I GANG" v={share(t, "open")} s={`${t.open} af ${t.n}`} />
        <Cell k={who === "now" ? "NY CHALLENGE BESTOD" : "DIN BALANCE BESTOD"} v={share(view[who === "now" ? "new" : "now"].t, "pass")} s={who === "now" ? `først +${T1} %, så +${T2} %` : "samme måneder og regler"} />
      </div>

      <div className="tl-mapbox">
        <table className="tl-map" aria-label="Udfald pr. startmåned">
          <thead>
            <tr><th scope="col">START</th>{MON.map((m, i) => <th key={i} scope="col">{m}</th>)}</tr>
          </thead>
          <tbody>
            {years.map((y) => (
              <tr key={y}>
                <th scope="row">{y}</th>
                {MON.map((_, i) => {
                  const r = by.get(`${y}-${String(i + 1).padStart(2, "0")}`);
                  return (
                    <td key={i}>
                      {r && (
                        <button type="button" className={cls(r.end, r === run && "on")} aria-pressed={r === run} aria-label={`${monthName(r.start)}: ${WORD[r.end]}`} title={`${monthName(r.start)}: ${WORD[r.end]}`} onClick={() => setPick(r.start)}>
                          {MARK[r.end]}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="tl-key">
          <span className="pass">✓ bestod</span>
          <span className="dead">× døde</span>
          <span className="open">– stadig i gang</span>
          <span className="cut">· data slutter før tiden</span>
        </p>
      </div>

      <Replay key={`${run.start}-${who}-${months}-${honest}-${acc.id}`} run={run} feed={feed} from={cur.bal} pass={pass} pass2={s.acctSize * (1 + T2 / 100)} floor={floor} />

      <p className="bl-note">
        Læs ikke procenten som din chance. Nabomåneder deler næsten alle handler, så {t.n} startmåneder svarer kun til cirka {t.separate} helt adskilte perioder. Modellens regler er valgt med kendskab til en del af årene, og antallet af valutapar var mindre før 2020. Derfor er den forsigtige kant valgt fra start: hver handel er flyttet lige meget, så gennemsnittet passer med det, modellen har klaret på kurser, den ikke er bygget på. Et stop koster det samme i dollars som i dag, og FTMO&apos;s daglige tabsgrænse, gebyret og swap-ændringer er ikke regnet med.
      </p>
    </Shell>
  );
}

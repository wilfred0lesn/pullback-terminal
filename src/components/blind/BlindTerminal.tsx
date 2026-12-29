"use client";

import { dialogOpen } from "@/lib/dialog";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BLIND_KEY, buildDeck, MIN_GROUP, MIN_SETUPS, MIN_VETOS, parseAnswers, parseRound, ROUND_KEY, roundSize, score, settle, toAnswers,
  type Answer, type Card, type Round, type Score, type Setup, type Verdict,
} from "@/lib/blind";
import { decimals, niceStep, scale, ticks } from "@/lib/drawing";
import { cls, day, num, signed } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { useStored } from "@/lib/useStored";
import { Drawing, Line, Side, Span, Text } from "../drawing";
import { scrollSheetTop, Sheet } from "../sheet";
import { Area, Tal } from "../timeluck/bits";
import { BlindChart } from "./BlindChart";
import { Reveal } from "./Reveal";
import { r2, rTone } from "./rtext";

interface Props {
  setups: Setup[];
  model: Snapshot["model"];
  lastDay: string | null;
  /** Modellens låste kant uden for træningsdata (OOS_EDGE), samme kilde som forsidens bånd */
  edge: { mean: number; lo: number; hi: number; n: number };
  /** Ingen database: kurserne er ikke fra driften */
  test: boolean;
}

const VERDICT: Record<Verdict, { tag: string; text: string; rule: string }> = {
  early: {
    tag: "Too little data",
    text: `A verdict needs at least ${MIN_SETUPS} signals.`,
    rule: "Take another round before you use the numbers for anything.",
  },
  same: {
    tag: "No choice made",
    text: "You gave the same answer on every card. Then your no cannot be measured.",
    rule: "Skip only when you would do it on the account.",
  },
  guess: {
    tag: "Could be guessing",
    text: "Your two answers to the same chart do not clearly agree.",
    rule: "If you cannot write down the reason for a no, it is only judged by eye.",
  },
  steady: {
    tag: "Consistent, not proven",
    text: "You see the same thing in the chart, also upside down. But it is not shown that your skips save money.",
    rule: `That needs at least ${MIN_VETOS} skips and an interval entirely on one side of zero.`,
  },
  saved: {
    tag: "Your skips hit losers",
    text: "The signals you skipped lost on average, and the whole interval is below zero.",
    rule: "This is measured on old prices and can be luck. It is not a reason to go against the model.",
  },
  cost: {
    tag: "Your skips hit winners",
    text: "The signals you skipped won on average, and the whole interval is above zero.",
    rule: "How the chart looks has been a poor reason to skip.",
  },
};

/** Et gennemsnit med sit spænd på en fælles akse. Et gennemsnit af få signaler vises ikke. */
function Spans({ rows }: { rows: { name: string; n: number; mean: number; ci: [number, number] | null; model?: boolean }[] }) {
  const shown = rows.filter((r) => r.model || r.n >= MIN_GROUP);
  const all = shown.flatMap((r) => [r.mean, ...(r.ci ?? [])]);
  const reach = Math.max(0.25, ...all.map(Math.abs)) * 1.08;
  const step = niceStep(2 * reach, 5);
  const say = (r: (typeof rows)[number]) => (!r.model && r.n < MIN_GROUP ? `shown at ${MIN_GROUP} settled` : r.ci ? `${r2(r.ci[0])} to ${r2(r.ci[1])}` : "too few periods for an interval");
  const H = 40;
  return (
    <Drawing height={rows.length * H + 34} label={rows.map((r) => `${r.name}, ${r.n}: ${shown.includes(r) ? r2(r.mean) : "–"}, ${say(r)}`).join(". ")}>
      {({ w }) => {
        const narrow = w < 640;
        const [x0, x1] = [narrow ? 92 : 190, w - (narrow ? 8 : 270)];
        const X = scale(-reach, reach, x0, x1);
        const bottom = rows.length * H + 6;
        return (
          <>
            {ticks(-reach, reach, step).map((v) => (
              <g key={v}>
                <Line x1={X(v)} x2={X(v)} y1={0} y2={bottom} kind={v === 0 ? "centre" : "hair"} className={v === 0 ? undefined : "dw-grid"} />
                <Text x={X(v)} y={bottom + 14} anchor="middle" tone="dim">{v === 0 ? "0" : signed(v, Math.max(1, decimals(step)))}</Text>
              </g>
            ))}
            {rows.map((r, i) => {
              const y = i * H + 22;
              const on = shown.includes(r);
              return (
                <g key={r.name}>
                  <Text x={0} y={narrow ? y - 8 : y} tone="ink">{r.name}</Text>
                  <Text x={narrow ? 0 : 184} y={narrow ? y + 8 : y} anchor={narrow ? "start" : "end"} tone="dim">{String(r.n)}</Text>
                  {on && r.ci && <Span x0={x0} x1={x1} y={y} h={16} min={-reach} max={reach} lo={r.ci[0]} hi={r.ci[1]} marks={[{ v: r.mean, kind: "value" }]} />}
                  {on && !r.ci && <Line x1={X(r.mean)} x2={X(r.mean)} y1={y - 12} y2={y + 12} kind="trade" />}
                  {!narrow && <Text x={x1 + 22} y={y} size={16} tone="ink">{on ? r2(r.mean) : "–"}</Text>}
                  {!narrow && <Text x={x1 + 92} y={y} tone="dim">{say(r)}</Text>}
                </g>
              );
            })}
            <Line x1={x0} x2={x1} y1={bottom} y2={bottom} />
          </>
        );
      }}
    </Drawing>
  );
}

function Dom({ sc, edge }: { sc: Score; edge: Props["edge"] }) {
  const v = VERDICT[sc.verdict];
  const rows = [
    { name: "Your no", n: sc.no.n, mean: sc.no.mean, ci: sc.no.ci },
    { name: "Your yes", n: sc.yes.n, mean: sc.yes.mean, ci: sc.yes.ci },
    { name: "The model", n: edge.n, mean: edge.mean, ci: [edge.lo, edge.hi] as [number, number], model: true },
  ];
  return (
    <div className="grid">
      <Area title="What is your no worth?" aside={`${sc.n} signals in total`} className="col-5">
        <div className="dom">
          <b>{v.tag}</b>
          <p>{v.text}</p>
          <p>{v.rule}</p>
        </div>
        <div className="tal-row">
          <Tal k="Contradicted yourself" v={`${sc.clash} of ${sc.n}`} s={`by guessing about ${num(sc.clashByChance, 1)}`} />
          <Tal k="Taken as buy and as sell" v={`${sc.buyYes} and ${sc.sellYes}`} s={sc.lean ? `same charts: you prefer to ${sc.buyYes > sc.sellYes ? "buy" : "sell"}` : sc.buyYes === sc.sellYes ? "no difference" : "the difference can be chance"} />
        </div>
      </Area>
      <Area title="Average per trade in R" aside="the grey bar is the uncertain range" className="col-7">
        <Spans rows={rows} />
        {/* På en smal skærm er der ikke plads til spændet i tegningen */}
        <ul className="bt-spans">
          {rows.map((r) => {
            const few = !("model" in r) && r.n < MIN_GROUP;
            return (
              <li key={r.name}>
                {r.name}: <b>{few ? "–" : r2(r.mean)}</b> {few ? `shown at ${MIN_GROUP} settled` : r.ci ? `(${r2(r.ci[0])} to ${r2(r.ci[1])})` : "too few periods for an interval"}
              </li>
            );
          })}
        </ul>
        <p className="note">
          Your no and your yes are the model&apos;s average per signal after costs, only for charts shown the right way up. The interval is about 95%, and trades that were open at the same time count as one. {sc.live > 0 && `${sc.live} ${sc.live === 1 ? "answer was" : "answers were"} given before the outcome existed; settled so far: ${sc.liveClosed}. `}
          Being consistent is not the same as being right. The model&apos;s own edge is not proven either: {r2(edge.mean)} per trade, interval {r2(edge.lo)} to {r2(edge.hi)} (locked measurement, {edge.n} trades outside the training data).
        </p>
      </Area>
    </div>
  );
}

function Play({ deck, i, setups, onAnswer }: { deck: Card[]; i: number; setups: Map<string, Setup>; onAnswer: (yes: boolean) => void }) {
  const last = useRef(0);
  useEffect(() => {
    // Et dobbeltklik på START må heller ikke besvare det første kort
    last.current = performance.now();
  }, []);
  const answer = useCallback(
    (yes: boolean, at: number) => {
      // Et dobbelttryk må ikke besvare et kort, man ikke har set
      if (at - last.current < 350) return;
      last.current = at;
      onAnswer(yes);
    },
    [onAnswer],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || dialogOpen()) return;
      // Pilene flytter markøren, når man skriver, fx i kommandolinjen
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") answer(false, e.timeStamp);
      else if (e.key === "ArrowRight") answer(true, e.timeStamp);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answer]);

  const card = deck[i];
  const q = setups.get(card.id)!.q;
  const side = card.mirror ? -q.side : q.side;
  return (
    <section className="bt-play">
      <div className="bt-ask">
        <b>
          <Side side={side} size={14} label={false} /> The model says {side > 0 ? "buy" : "sell"}
        </b>
        <span>{side > 0 ? "Up trend. The price has fallen below its average." : "Down trend. The price has risen above its average."}</span>
        <span className="bt-no" aria-live="polite">
          Card {i + 1} of {deck.length}
        </span>
      </div>
      <progress className="bt-prog" max={deck.length} value={i + 1} aria-hidden />
      <BlindChart key={i} q={q} f={card.mirror ? -1 : 1} />
      <div className="bt-ans">
        <button type="button" onClick={(e) => answer(false, e.timeStamp)}>
          <kbd>←</kbd> Skip
        </button>
        <button type="button" onClick={(e) => answer(true, e.timeStamp)}>
          Take the trade <kbd>→</kbd>
        </button>
      </div>
    </section>
  );
}

function Report({ deck, round, setups }: { deck: Card[]; round: Answer[]; setups: Map<string, Setup> }) {
  const clash = round.filter((a) => a.real !== a.mirror);
  const live = round.find((a) => a.live);
  const [sel, setSel] = useState((clash.find((a) => !a.live) ?? round.find((a) => !a.live) ?? round[0]).id);
  const cur = round.find((a) => a.id === sel)!;
  const top = useRef<HTMLHeadingElement>(null);
  const rev = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollSheetTop();
    top.current?.focus({ preventScroll: true });
  }, []);
  const at = live ? deck.flatMap((c, i) => (c.id === live.id ? [i + 1] : [])) : [];
  const pick = (id: string) => {
    setSel(id);
    rev.current?.scrollIntoView({ block: "nearest" });
  };
  return (
    <>
      <section className="bt-head">
        <h2 ref={top} tabIndex={-1}>
          You did not see {deck.length} cards. You saw {round.length}.
        </h2>
        <p>
          Each signal came twice, one of them upside down. Same chart and same stop.{" "}
          <strong>{clash.length ? `You contradicted yourself on ${clash.length} of ${round.length}.` : `You gave the same answer both times on all ${round.length}.`}</strong>
        </p>
      </section>
      {live && (
        <section className="bt-live">
          <h2>
            Cards {at[0]} and {at[1]} were not history
          </h2>
          <p>
            This is the signal from {day(live.id.slice(7))}:{" "}
            <b>
              {live.side > 0 ? "Buy" : "Sell"} {live.id.slice(0, 6)}
            </b>
            . Without the name you answered <b>{live.real ? "Take the trade" : "Skip"}</b>, and upside down <b>{live.mirror ? "Take the trade" : "Skip"}</b>.
          </p>
          <p className="dim">
            {live.r === null ? "Nobody knows the outcome yet. The answer gets its result when the model has closed the trade." : `The model has closed the trade: ${r2(live.r)}.`} This is a measurement, not advice. The signal stands unchanged, whatever you answered.
          </p>
          <Link className="btn pri" href="/">
            See the signal
          </Link>
        </section>
      )}
      <div className="grid">
        <div ref={rev} className="col-8 bt-revbox">
          <Reveal key={sel} s={setups.get(sel)!} a={cur} />
        </div>
        <Area title="Signals in this round" className="col-4" flush>
          <ul className="bt-list">
            {round.map((a) => (
              <li key={a.id}>
                <button type="button" className={cls(a.id === sel && "on")} aria-pressed={a.id === sel} onClick={() => pick(a.id)}>
                  <Side side={a.side} />
                  <b>{a.id.slice(0, 6)}</b>
                  <span>{a.real === a.mirror ? `${a.real ? "Take" : "Skip"} both times` : "Contradicted"}</span>
                  <span className={cls("r", a.r === null ? "dim" : rTone(a.r))}>{a.r === null ? "open" : r2(a.r)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Area>
      </div>
    </>
  );
}

/** /blind: modellens signaler uden navn og dato. Måler om brugerens nej er andet end gæt. */
export default function BlindTerminal({ setups, model, lastDay, edge, test }: Props) {
  const [raw, setRaw] = useStored(BLIND_KEY, "");
  const answers = useMemo(() => settle(parseAnswers(raw), { model }), [raw, model]);
  const byId = useMemo(() => new Map(setups.map((s) => [s.id, s])), [setups]);
  // Runden ligger både her og i browserens lager: her, så den også virker i et privat vindue, og dér, så den overlever genindlæsning
  const [saved, setSaved] = useStored(ROUND_KEY, "");
  const [mem, setMem] = useState<Round | null>(null);
  const cur = useMemo(() => mem ?? parseRound(saved, setups), [mem, saved, setups]);
  const [wipe, setWipe] = useState(false);
  const seen = useMemo(() => new Set(answers.map((a) => a.id)), [answers]);
  const left = setups.filter((s) => !seen.has(s.id)).length;
  const next = roundSize(setups, seen);
  const sc = useMemo(() => score(answers), [answers]);

  const keep = useCallback(
    (r: Round | null) => {
      setMem(r);
      setSaved(r ? JSON.stringify(r) : "");
    },
    [setSaved],
  );
  const start = () => {
    const t = Date.now();
    setWipe(false);
    keep({ t, deck: buildDeck(setups, seen, t), taken: [] });
    scrollSheetTop();
  };
  const onAnswer = useCallback(
    (yes: boolean) => {
      if (!cur || cur.taken.length >= cur.deck.length) return;
      const r = { ...cur, taken: [...cur.taken, yes] };
      if (r.taken.length === r.deck.length) setRaw(JSON.stringify([...answers, ...toAnswers(r, setups)]));
      keep(r);
    },
    [cur, setups, answers, setRaw, keep],
  );
  const playing = !!cur && cur.taken.length < cur.deck.length;
  const round = useMemo(() => {
    if (!cur || playing) return null;
    const mine = answers.filter((a) => a.t === cur.t);
    return mine.length * 2 === cur.deck.length ? mine : toAnswers(cur, setups);
  }, [cur, playing, answers, setups]);

  const actions = (
    <div className="tools bt-act">
      {next > 0 ? (
        <button type="button" className="btn pri" onClick={start}>
          {answers.length ? "New round" : "Start"}
        </button>
      ) : (
        <p>{setups.length < 3 ? "There are not enough signals in the data for a round." : "You have answered almost every signal in the data. New ones come when the model gives them."}</p>
      )}
      {answers.length > 0 && !wipe && (
        <button type="button" className="btn" onClick={() => setWipe(true)}>
          Delete answers
        </button>
      )}
      {wipe && (
        <>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              setRaw("[]");
              keep(null);
              setWipe(false);
            }}
          >
            Yes, delete all {answers.length}
          </button>
          <button type="button" className="btn" onClick={() => setWipe(false)}>
            Cancel
          </button>
        </>
      )}
    </div>
  );

  return (
    <Sheet page="blind" title="Blind Test" sub="The model's signals without name and date" tag={test ? "Test data" : undefined} keys={!playing}>
      {test && <p className="note bt-test">The prices are not from the live system and may be invented.</p>}
      {playing && <Play deck={cur.deck} i={cur.taken.length} setups={byId} onAnswer={onAnswer} />}
      {cur && round && <Report key={cur.t} deck={cur.deck} round={round} setups={byId} />}
      {!playing && !round && (
        <section className="bt-intro">
          <h2>Is your no worth anything?</h2>
          <p>You get the model&apos;s signals without name, date and price. You see only what the model could see that day. Answer as you would on the account: take the trade, or skip it.</p>
          {next > 0 && <p>A round is {2 * next} cards. The rest is explained afterwards.</p>}
          <p>This is an exercise. Today&apos;s signals are on the Terminal sheet as always.</p>
        </section>
      )}
      {!playing && actions}
      {!playing && answers.length > 0 && <Dom sc={sc} edge={edge} />}
      {!playing && (
        <p className="note foot">
          {left} of {setups.length} signals have not been shown yet{lastDay && `, data up to and including ${day(lastDay)}`}. The answers are saved only in this browser.
        </p>
      )}
    </Sheet>
  );
}

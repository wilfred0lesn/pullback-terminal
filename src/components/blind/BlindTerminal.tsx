"use client";

import { dialogOpen } from "@/lib/dialog";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BLIND_KEY, buildDeck, MIN_GROUP, MIN_SETUPS, MIN_VETOS, parseAnswers, parseRound, ROUND_KEY, roundSize, score, settle, toAnswers,
  type Answer, type Card, type Group, type Round, type Score, type Setup, type Verdict,
} from "@/lib/blind";
import { cls, day, num } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { useStored } from "@/lib/useStored";
import { ScreenTabs } from "../stocks/ScreenTabs";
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
    tag: "FOR TIDLIGT",
    text: `Dommen kræver mindst ${MIN_SETUPS} signaler.`,
    rule: "Tag en runde mere, før du bruger tallene til noget.",
  },
  same: {
    tag: "INTET VALG",
    text: "Du svarede det samme på alle kort. Så kan dit nej ikke måles.",
    rule: "Spring kun over, når du ville gøre det på kontoen.",
  },
  guess: {
    tag: "KAN VÆRE GÆT",
    text: "Dine to svar på samme kurve hænger ikke sikkert sammen.",
    rule: "Kan du ikke skrive grunden til et nej ned, er det et øjemål.",
  },
  steady: {
    tag: "KONSEKVENT, IKKE BEVIST",
    text: "Du ser det samme i kurven, også på hovedet. Men det er ikke vist, at dine nej'er sparer penge.",
    rule: `Det kræver mindst ${MIN_VETOS} nej'er og et interval helt på den ene side af nul.`,
  },
  saved: {
    tag: "NEJ RAMTE TABERE",
    text: "De signaler, du sprang over, tabte i gennemsnit, og hele intervallet ligger under nul.",
    rule: "Det er målt på gamle kurser og kan være held. Det er ikke en grund til at gå imod modellen.",
  },
  cost: {
    tag: "NEJ RAMTE VINDERE",
    text: "De signaler, du sprang over, vandt i gennemsnit, og hele intervallet ligger over nul.",
    rule: "Kurvens udseende har været en dårlig grund til at springe over.",
  },
};

/** Et gennemsnit af få signaler vises ikke, og det får kun farve, når intervallet ligger på den ene side af nul */
function RCell({ k, g }: { k: string; g: Group }) {
  const few = g.n < MIN_GROUP;
  return (
    <Cell
      k={`${k} · ${g.n}`}
      v={few ? "–" : r2(g.mean)}
      c={g.ci && g.ci[0] * g.ci[1] > 0 ? rTone(g.mean) : undefined}
      s={few ? `vises ved ${MIN_GROUP} afgjorte` : g.ci ? `${r2(g.ci[0])} til ${r2(g.ci[1])}` : "for få perioder til interval"}
    />
  );
}

function Cell({ k, v, s, c }: { k: string; v: string; s: string; c?: string }) {
  return (
    <div className="ob-cell">
      <span className="k">{k}</span>
      <span className={cls("v", c)}>{v}</span>
      <span className="s">{s}</span>
    </div>
  );
}

function Dom({ sc, edge }: { sc: Score; edge: Props["edge"] }) {
  const v = VERDICT[sc.verdict];
  return (
    <section className="bl-dom">
      <h2>HVAD ER DIT NEJ VÆRD? · {sc.n} SIGNALER I ALT</h2>
      <div className={cls("bl-verdict", sc.verdict)}>
        <b>{v.tag}</b>
        <p>{v.text}</p>
        <p className="rule">{v.rule}</p>
      </div>
      <div className="bl-cells">
        <Cell k="MODSAGDE DIG SELV" v={`${sc.clash} af ${sc.n}`} s={`ved gæt ca. ${num(sc.clashByChance, 1)}`} />
        <Cell k="TAG PÅ KØB / SÆLG" v={`${sc.buyYes} / ${sc.sellYes}`} s={sc.lean ? `samme kurver: du foretrækker ${sc.buyYes > sc.sellYes ? "køb" : "salg"}` : sc.buyYes === sc.sellYes ? "ingen forskel" : "forskellen kan være tilfældig"} />
        <RCell k="DIT NEJ" g={sc.no} />
        <RCell k="DIT JA" g={sc.yes} />
      </div>
      <p className="bl-note">
        R er modellens gennemsnit pr. signal efter omkostninger, kun for kurver, der vendte rigtigt. Intervallet er ca. 95 %, og handler, der var åbne samtidig, tæller som én. {sc.live > 0 && `${sc.live} svar blev givet, før udfaldet fandtes; ${sc.liveClosed} af dem er afgjort. `}
        At være konsekvent er ikke det samme som at have ret. Modellens egen kant er heller ikke bevist: {r2(edge.mean)} pr. handel, interval {r2(edge.lo)} til {r2(edge.hi)} (låst måling, {edge.n} handler uden for træningsdata).
      </p>
    </section>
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
    <section className="bl-play">
      <div className="bl-prog">
        <span aria-live="polite">
          KORT {i + 1} / {deck.length}
        </span>
        <span className="ob-segs" aria-hidden>
          {deck.map((_, k) => (
            <i key={k} className={cls(k <= i && "on")} />
          ))}
        </span>
      </div>
      <div className="bl-ask">
        <b className={side > 0 ? "mv-up" : "mv-dn"}>MODELLEN SIGER {side > 0 ? "KØB" : "SÆLG"}</b>
        <span>{side > 0 ? "Optrend. Kursen er faldet under sit snit." : "Nedtrend. Kursen er steget over sit snit."}</span>
      </div>
      <BlindChart key={i} q={q} f={card.mirror ? -1 : 1} />
      <div className="bl-ans">
        <button type="button" onClick={(e) => answer(false, e.timeStamp)}>
          <kbd>←</kbd> SPRING OVER
        </button>
        <button type="button" onClick={(e) => answer(true, e.timeStamp)}>
          TAG HANDLEN <kbd>→</kbd>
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
    window.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }, []);
  const at = live ? deck.flatMap((c, i) => (c.id === live.id ? [i + 1] : [])) : [];
  const pick = (id: string) => {
    setSel(id);
    rev.current?.scrollIntoView({ block: "nearest" });
  };
  return (
    <>
      <section className="bl-head">
        <h1 ref={top} tabIndex={-1}>
          <span>Du så ikke {deck.length} kort.</span> <span>Du så {round.length}.</span>
        </h1>
        <p>Hvert signal kom to gange, den ene gang på hovedet. Samme kurve og samme stop.</p>
        <p className="big">{clash.length ? `Du modsagde dig selv på ${clash.length} af ${round.length}.` : `Du svarede det samme begge gange på alle ${round.length}.`}</p>
      </section>
      {live && (
        <section className="bl-live">
          <h2>
            KORT {at[0]} OG {at[1]} VAR IKKE HISTORIE
          </h2>
          <p>
            Det er signalet fra {day(live.id.slice(7))}: <b className={live.side > 0 ? "mv-up" : "mv-dn"}>{live.side > 0 ? "KØB" : "SÆLG"} {live.id.slice(0, 6)}</b>. Uden navnet svarede du{" "}
            <b>{live.real ? "TAG" : "SPRING OVER"}</b>, og på hovedet <b>{live.mirror ? "TAG" : "SPRING OVER"}</b>.
          </p>
          <p className="dim">
            {live.r === null ? "Ingen kender udfaldet endnu. Svaret får sit resultat, når modellen har lukket handlen." : `Modellen har lukket handlen: ${r2(live.r)}.`} Det er en måling, ikke et råd. Signalet gælder uændret, uanset hvad du svarede.
          </p>
          <Link className="btn" href="/">
            SE SIGNALET
          </Link>
        </section>
      )}
      <div className="bl-cols">
        <div ref={rev} className="bl-revbox">
          <Reveal key={sel} s={setups.get(sel)!} a={cur} />
        </div>
        <ul className="bl-list" aria-label="Rundens signaler">
          {round.map((a) => (
            <li key={a.id}>
              <button type="button" className={cls(a.id === sel && "on")} aria-pressed={a.id === sel} onClick={() => pick(a.id)}>
                <b>{a.id.slice(0, 6)}</b>
                <span>{a.real === a.mirror ? `${a.real ? "TAG" : "NEJ"} begge gange` : "MODSAGT"}</span>
                <span className={cls("r", a.r === null ? "dim" : rTone(a.r))}>{a.r === null ? "åben" : r2(a.r)}</span>
              </button>
            </li>
          ))}
        </ul>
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
    window.scrollTo(0, 0);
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
    <div className="bl-actions">
      {next > 0 ? (
        <button type="button" className="btn bl-go" onClick={start}>
          {answers.length ? "NY RUNDE" : "START"}
        </button>
      ) : (
        <p>{setups.length < 3 ? "Der er ikke nok signaler i data til en runde." : "Du har svaret på næsten alle signaler i data. Nye kommer, når modellen giver dem."}</p>
      )}
      {answers.length > 0 && !wipe && (
        <button type="button" className="btn" onClick={() => setWipe(true)}>
          SLET SVAR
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
            JA, SLET ALLE {answers.length}
          </button>
          <button type="button" className="btn" onClick={() => setWipe(false)}>
            FORTRYD
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="term fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · BLIND</div>
            <div className="brand-sub">UDEN NAVN OG DATO</div>
          </div>
        </div>
        <ScreenTabs active="blind" />
      </header>
      <main className={cls("bl", playing && "playing")}>
        {test && (
          <p className="bl-test">
            <span className="ob-origin sim">TESTDATA</span> Kurserne er ikke fra driften og kan være opdigtede.
          </p>
        )}
        {playing && <Play deck={cur.deck} i={cur.taken.length} setups={byId} onAnswer={onAnswer} />}
        {cur && round && <Report key={cur.t} deck={cur.deck} round={round} setups={byId} />}
        {!playing && !round && (
          <section className="bl-head">
            <h1>Er dit nej noget værd?</h1>
            <p>Du får modellens signaler uden navn, dato og kurs. Du ser kun det, modellen kunne se den dag. Svar som på kontoen: tag handlen, eller spring den over.</p>
            {next > 0 && <p>En runde er {2 * next} kort. Resten får du at vide bagefter.</p>}
            <p>Det er en øvelse. Dagens signaler står som altid på FX-terminalen.</p>
          </section>
        )}
        {!playing && answers.length > 0 && <Dom sc={sc} edge={edge} />}
        {!playing && actions}
        {!playing && (
          <p className="bl-note">
            {left} af {setups.length} signaler er ikke vist endnu{lastDay && ` · data til og med ${day(lastDay)}`}. Svarene gemmes kun i denne browser.
          </p>
        )}
      </main>
    </div>
  );
}

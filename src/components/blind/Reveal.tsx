"use client";

import { useEffect, useState } from "react";
import type { Answer, Setup } from "@/lib/blind";
import { cls, dayYear } from "@/lib/format";
import { BlindChart } from "./BlindChart";
import { r2, rTone } from "./rtext";

/** Skyderen: 0 = på hovedet, FLIP = som den var, END = handlen er slut */
const FLIP = 400;
const END = 1000;
const WHY = { stop: "stoppet ud", mean: "lukket ved snittet", time: "lukket på tid" };
const say = (yes: boolean) => (yes ? "TAG" : "SPRING OVER");

/** Ét signal, vendt tilbage og spillet færdigt. Kører selv én gang; derefter styres det med fingeren. */
export function Reveal({ s, a }: { s: Setup; a: Answer }) {
  const end = s.out ? END : FLIP;
  const [t, setT] = useState(0);
  const [auto, setAuto] = useState(true);

  useEffect(() => {
    if (!auto) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let id = 0;
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      const ms = calm ? Infinity : now - start - 700;
      // Vend på 1,2 s, vent 0,5 s, spil så dagene på 1,8 s
      const k = Math.min(1, Math.max(0, ms / 1200));
      const turn = FLIP * (k * k * (3 - 2 * k));
      const days = Math.min(1, Math.max(0, (ms - 1700) / 1800)) * (end - FLIP);
      setT(turn + days);
      if (turn + days < end) id = requestAnimationFrame(step);
      else setAuto(false);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [auto, end]);

  const f = t >= FLIP ? 1 : (t / FLIP) * 2 - 1;
  const shown = s.out && t > FLIP ? Math.ceil(((t - FLIP) / (END - FLIP)) * s.out.after.length) : 0;
  const done = !!s.out && shown >= s.out.after.length;
  const phase = t < FLIP / 2 ? "PÅ HOVEDET" : shown > 0 ? (done ? "UDFALD" : `DAG ${shown}`) : "SOM DEN VAR";
  const dir = (side: number) => (side > 0 ? "KØB" : "SÆLG");
  return (
    <section className="bl-rev" aria-label={`${s.sym} ${dayYear(s.day)}`}>
      <header>
        <b>{s.sym}</b>
        <span>{dayYear(s.day)}</span>
        <span className="sp" />
        <span className="ph">{phase}</span>
      </header>
      <BlindChart q={s.q} f={f} out={s.out} shown={shown} />
      <input
        className="bl-scrub"
        type="range"
        min={0}
        max={end}
        value={Math.round(t)}
        aria-label="Vend kurven og spil dagene"
        aria-valuetext={phase}
        onChange={(e) => {
          setAuto(false);
          setT(Number(e.target.value));
        }}
      />
      <div className="bl-marks" aria-hidden>
        <span>PÅ HOVEDET</span>
        <span style={{ left: `${(FLIP / end) * 100}%` }} className={cls(!s.out && "end")}>
          SOM DEN VAR
        </span>
        {s.out && <span className="end">UDFALD</span>}
      </div>
      <dl>
        <div className={cls(t < FLIP / 2 && "on")}>
          <dt>På hovedet: {dir(-s.q.side)}</dt>
          <dd>{say(a.mirror)}</dd>
        </div>
        <div className={cls(t >= FLIP / 2 && "on")}>
          <dt>Som den var: {dir(s.q.side)}</dt>
          <dd>{say(a.real)}</dd>
        </div>
        <div className={cls(done && "on")}>
          <dt>{s.out ? (done ? `Modellen: ${WHY[s.out.reason]} efter ${s.out.days} ${s.out.days === 1 ? "dag" : "dage"}` : "Modellens resultat") : "Udfald"}</dt>
          <dd className={done && s.out ? rTone(s.out.r) : undefined}>{s.out ? (done ? r2(s.out.r) : "…") : "findes ikke endnu"}</dd>
        </div>
      </dl>
    </section>
  );
}

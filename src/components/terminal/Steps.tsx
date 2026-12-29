"use client";

// Dagens trin øverst og handlingen for det valgte trin lige under. Rækkefølgen er den, tingene skal gøres i.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cls, countdown, lots, px, signedUsd, usd } from "@/lib/format";
import { execAdvice } from "@/lib/time";
import { StepNumber } from "../drawing";
import type { Term } from "../views/ctx";
import { bare, brokenOn, takeFirst, waitsFor, whyOf, type Notice, type Step } from "./model";

const N = ({ children }: { children: ReactNode }) => <em>{children}</em>;

/** "10K 0,10 · 25K 0,45 · stop 168,018" */
export function StepSize({ st, t, short }: { st: Step; t: Term; short: (n: string) => string }) {
  if (st.group) {
    const g = st.group;
    if (!t.multi) {
      const w = waitsFor(g.rows[0], t);
      return (
        <>
          <span>{w ? <N>{w}</N> : <><N>{lots(g.t.sizing.lots)} lots</N>, risk {usd(g.t.sizing.riskUsd, 0)}</>}</span>
          <span>stop <N>{px(g.t.stop, g.t.s.digits)}</N></span>
        </>
      );
    }
    // Konti med en brudt grænse står samlet, så rækken stadig kan være på to linjer
    const shut = g.rows.filter((r) => !r.t.taken && brokenOn(t, r.a.id));
    return (
      <>
        {shut.length > 0 && (
          <span>
            {shut.map((r) => short(r.a.name)).join(", ")} <N>limit broken</N>
          </span>
        )}
        {g.rows.filter((r) => !shut.includes(r)).map((r) => {
          const w = waitsFor(r, t);
          return (
            <span key={r.a.id}>
              {short(r.a.name)} <N>{r.t.taken ? "taken" : (w ?? lots(r.t.sizing.lots))}</N>
            </span>
          );
        })}
        <span>stop <N>{px(g.t.stop, g.t.s.digits)}</N></span>
      </>
    );
  }
  return st.exits.map(({ a, p }) => (
    <span key={p.t.id}>
      <N>{lots(p.t.lots)} lots</N>
      {t.multi && ` on ${st.exits.length > 1 ? short(a.name) : a.name}`}
    </span>
  ));
}

export function StepRow({ t, list, notes, chosen, short, onChoose, onNotes, id }: { t: Term; id?: string; list: Step[]; notes: Notice[]; chosen: string | null; short: (n: string) => string; onChoose: (s: Step) => void; onNotes: () => void }) {
  const row = useRef<HTMLOListElement>(null);
  /** Er der flere trin til højre for kanten? */
  const [more, setMore] = useState(false);
  useEffect(() => {
    row.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [chosen]);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const look = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    const size = new ResizeObserver(look);
    size.observe(el);
    for (const li of el.children) size.observe(li);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      size.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, [list.length, notes.length]);
  const top = notes[0];
  const watch = t.d.watch.filter((w) => !t.views.some((v) => v.d.open.some((p) => p.t.symbol === w.s.sym))).slice(0, 3);
  return (
    <div className="tg-today" id={id}>
      {/* Advarslen står uden for den del, der kan rulle, så intet valg kan skjule den */}
      {top && (
        <button type="button" className={cls("tg-note", top.alarm && "is-alarm")} onClick={onNotes}>
          <b>{top.title}</b>
          <small>
            {notes.length > 1 && <u>{notes.length - 1} more</u>}
            {top.text}
          </small>
        </button>
      )}
      <ol className={cls("tg-steps", list.length > 3 && "is-many")} aria-label="What to do today" ref={row}>
        {list.map((s, i) => (
          <li key={s.key} className={i ? undefined : "is-first"}>
            <button type="button" aria-pressed={s.sym === chosen} onClick={() => onChoose(s)}>
              <StepNumber n={i + 1} full={!i} />
              <span>
                <b>{s.title}</b>
                <small>
                  <StepSize st={s} t={t} short={short} />
                </small>
              </span>
            </button>
          </li>
        ))}
        {!list.length && (
          <li className="tg-idle">
            <div>
              <b>{t.hot.length ? `${t.hot.length > 1 ? "Possible signals" : "Possible signal"} at the close` : t.missing ? "Wait for today's prices" : top?.alarm ? "No signals today" : "Nothing to do today"}</b>
              <small>{t.hot.length ? "if the day closes at the price now" : `next close in ${countdown(t.sc.nextCloseMs - t.now)}`}</small>
            </div>
          </li>
        )}
        {!list.length &&
          watch.map((w) => (
            <li key={w.s.sym}>
              <button type="button" aria-pressed={w.s.sym === chosen} onClick={() => t.select(w.s.sym)}>
                <span>
                  <b>{w.s.sym}</b>
                  <small>
                    <span>{w.hot ? <N>triggered now</N> : <><N>{Math.round(Math.max(0, w.distPips))} pips</N> to {w.side > 0 ? "buy" : "sell"}</>}</span>
                  </small>
                </span>
              </button>
            </li>
          ))}
      </ol>
      {more && (
        <button type="button" className="tg-more" aria-label="Show more steps" title="Show more steps" onClick={() => row.current?.scrollBy({ left: row.current.clientWidth * 0.7 })}>
          <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden>
            <path className="dw-l dw-thin" d="M1 1l6 6-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Hvad der skal gøres ved det valgte par, og knappen til det */
export function ActionLine({ t, st, notes, mt5Off, short, onDetails }: { t: Term; st: Step | null; notes: Notice[]; mt5Off: string | null; short: (n: string) => string; onDetails: () => void }) {
  const c = t.tradeCase;
  const s = t.snap.syms.find((x) => x.sym === t.sel);
  if (!s || !c) return null;
  const mine = c.position;
  const owner = mine && t.views.find((v) => v.d.open.some((p) => p.t.id === mine.t.id))?.a;
  const advice = execAdvice(t.now);
  const more = (
    <button type="button" className="btn sm" onClick={onDetails}>
      All numbers
    </button>
  );
  let label: string | null = null;
  let lead: ReactNode;
  let sub: ReactNode = null;
  let act: ReactNode = null;

  if (st?.exits.length) {
    const first = st.exits[0].p;
    label = st.kind === "check" ? (bare(first) ? "No stop" : "Stop?") : st.kind === "soon" ? "Close before the daily close?" : "Close";
    lead = bare(first) && st.kind === "check" ? "The trade has no stop" : whyOf(first);
    sub =
      st.kind === "check"
        ? bare(first) ? "Set a stop in MT5, and correct the trade here." : "The price has been at your stop. Confirm in MT5, and register the result."
        : st.kind === "soon"
          ? `If you close before ${t.win.closeDk}, you avoid the wide spread and one night of swap. The signal is only final at the daily close.`
          : t.win.rollover || t.win.preClose
            ? (advice ?? `Do not close between ${t.win.closeDk} and ${t.win.reopenDk}.`)
            : `Close in MT5 at market, not between ${t.win.closeDk} and ${t.win.reopenDk}. Then register the result here.`;
    act = st.exits.map(({ a, p }, i) => (
      <button key={p.t.id} type="button" className={cls("btn", !i && "pri")} onClick={() => t.closeTrade(p, a.id)}>
        Register the close{st.exits.length > 1 ? ` ${short(a.name)}` : ""}
      </button>
    ));
  } else if (st?.group) {
    const g = st.group;
    const ready = g.rows.filter((r) => !r.t.taken && !waitsFor(r, t));
    const own = g.rows.find((r) => r.a.id === t.active.id);
    const late = Math.abs(g.t.driftR) >= 0.25;
    label = g.t.side > 0 ? "Buy" : "Sell";
    lead = (
      <>
        Market now, around {px(g.t.nowPx, s.digits)}, stop {px(g.t.stop, s.digits)}
        {late && `. The price has moved ${g.t.driftR > 0 ? "" : "against the signal, "}${px(g.t.nowPx, s.digits)} against ${px(g.t.entryRef, s.digits)} at the signal`}
      </>
    );
    const shut = g.rows.filter((r) => !r.t.taken && brokenOn(t, r.a.id));
    const why = g.rows.filter((r) => waitsFor(r, t) && !shut.includes(r));
    sub = (
      <>
        {shut.length > 0 && <span className="is-ink">{shut.map((r) => short(r.a.name)).join(" and ")}: the loss limit is broken, do not open new trades. </span>}
        {why.map((r) => (
          <span key={r.a.id} className="is-ink">
            {short(r.a.name)}: {!r.t.sizing.ok ? "the buffer is too small for the smallest lot, skip. " : r.full ? "all places are used, skip. " : `same direction in ${r.t.clash} as an open trade, skip. `}
          </span>
        ))}
        {ready.map((r) => {
          const q = takeFirst(r, t.views.find((v) => v.a.id === r.a.id));
          return (
            q && (
              <span key={r.a.id} className="is-ink">
                {short(r.a.name)}: room for {q.free} {q.free === 1 ? "trade" : "trades"}, take {q.sym} first.{" "}
              </span>
            )
          );
        })}
        {g.rows.some((r) => r.t.gapAdjusted) && <span className="is-ink">Lots are reduced because the price is further from the stop. </span>}
        {(t.win.rollover || t.win.preClose) && advice ? advice : (mt5Off ?? "Model signal. The edge is small and not proven.")}
      </>
    );
    // Den valgte konto først. Er den ikke klar, er det den første, der er.
    const main = own && ready.includes(own) ? own : ready[0];
    act = ready.map((r) => {
      const what = `${t.multi ? `${short(r.a.name)}, ` : ""}${lots(r.t.sizing.lots)} lots`;
      // Med mange konti står ordet kun på den første knap, så der er plads til forklaringen
      return (
        <button key={r.a.id} type="button" className={cls("btn", r === main && "pri")} aria-label={`Register ${what}`} onClick={() => t.takeTrade(r.t, r.a.id)}>
          {ready.length > 2 && r !== main ? what : `Register ${what}`}
        </button>
      );
    });
  } else if (mine && owner) {
    lead = `The ${mine.t.side > 0 ? "buy" : "sell"} on ${owner.name} is running: ${signedUsd(mine.pnlUsd)}`;
    sub =
      mine.status === "hold" && s.exitTrig != null
        ? `The model exits when the day closes ${mine.t.side > 0 ? "above" : "below"} ${px(s.exitTrig, s.digits)}.${mine.exitAtClose ? " That happens today if the price holds." : ""}`
        : whyOf(mine);
    act = (
      <button type="button" className="btn" onClick={() => t.closeTrade(mine, owner.id)}>
        Close the trade
      </button>
    );
  } else {
    const w = t.d.watch.find((x) => x.s.sym === s.sym);
    const done = t.groups.find((g) => g.sym === s.sym);
    lead = done
      ? "The signal is registered on all accounts"
      : c.kind === "model"
        ? `The model is in a ${c.side > 0 ? "buy" : "sell"} on day ${s.barsIn}. Do not join now, the signal is old.`
        : w
          ? w.hot
            ? `Gives a ${w.side > 0 ? "buy" : "sell"} if the day closes at the price now`
            : `Gives a ${w.side > 0 ? "buy" : "sell"} if the day closes ${w.side > 0 ? "below" : "above"} ${px(w.trigger, s.digits)}`
          : "The trend is too weak for a signal";
    sub = "A signal only comes at the daily close.";
    act = (
      <button type="button" className="btn sm" onClick={() => t.takeTrade(null, t.active.id)}>
        Register another trade
      </button>
    );
  }
  const stop = notes.find((n) => n.p && n.p.t.symbol === s.sym);
  return (
    <div className="tg-act" role="status">
      {label && <span className="act">{label}</span>}
      <p>
        <b>{lead}</b>
        <small className={stop ? "is-alarm" : undefined}>{stop ? stop.text : sub}</small>
      </p>
      <div>
        {act}
        {more}
      </div>
    </div>
  );
}

"use client";

// Kurstegningen: overskriften med parrets tal, selve tegningen, sigtelinjer og måling med musen.
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { eventsFor } from "@/lib/data/calendar";
import { COST_PIPS, REALISM } from "@/lib/config";
import { clamp, DAYS, zoomDays } from "@/lib/drawing";
import { cls, day, dk, isNum, lots, pct, px, rMult, signed, usd } from "@/lib/format";
import { dkDay, dkTime } from "@/lib/screens";
import type { Snapshot, SymSnap } from "@/lib/snapshot";
import { trendOf, type TradeCase } from "@/lib/tradeCase";
import { Crosshair, DimH, DimV, Line, useSize } from "../drawing";
import { Modal } from "../modals";
import { StrokeKey } from "../sheet";
import { Chart, leadersOf, pipsText } from "./Chart";
import { useDesk } from "./desk";
import type { Cut } from "./model";
import { planOf, resultR } from "./plan";

interface Props {
  snap: Snapshot;
  s: SymSnap;
  c: TradeCase;
  cuts: Cut[];
  /** Handlen eller kontoen, der er tegnet efter */
  owner: string | null;
  ownerName: string | null;
  /** Risiko ved et signal pr. konto: "10K $130" */
  risks: string[];
  accounts: number;
  minute: number;
  /** Uden overskrift, snit og fodlinje: på egne skærme har panelet dem selv */
  plain?: boolean;
  landed?: boolean;
}

const word = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : "no trend");
export const zText = (s: SymSnap, meanLen: number) => (isNum(s.z) ? `${dk(Math.abs(s.z), 2)} ATR ${s.z < 0 ? "below" : "above"} the ${meanLen}-day average` : "Distance to the average is missing");

/** Teksterne ved handlen og ved dagens kurs */
function leaderTexts(o: Props): { lines: string[]; at: "bar" | "trade" }[] {
  const { s, c, snap } = o;
  const z = zText(s, snap.params.meanLen);
  const p = c.position;
  if (c.kind === "open" && p) {
    const out: { lines: string[]; at: "bar" | "trade" }[] = [
      { lines: [`${c.side > 0 ? "Buy" : "Sell"} ${lots(p.t.lots)} lots${o.ownerName ? `, ${o.ownerName}` : ""}`, `opened ${day(p.t.opened_at.slice(0, 10), false)}, risk ${c.stop == null ? "not known" : usd(p.t.risk_usd, 0)}`], at: "trade" },
    ];
    if (p.status === "stop" && c.stop != null) out.push({ lines: ["The price has been at the stop", "confirm in MT5"], at: "bar" });
    else if (c.closeNow && p.status !== "stop") out.push({ lines: ["The model is out", "close it in MT5"], at: "bar" });
    return out;
  }
  if (c.kind === "signal") return [{ lines: [`${c.side > 0 ? "Buy signal" : "Sell signal"} ${day(s.signalDate ?? s.day, false)}`, z], at: "bar" }];
  if (c.kind === "model") return [{ lines: [`The model is in a ${c.side > 0 ? "buy" : "sell"}`, `day ${s.barsIn}, you are not in it`], at: "trade" }];
  return [{ lines: [c.kind === "wait" ? `Waiting for a ${c.side > 0 ? "buy" : "sell"}` : "No trend, no signal", z], at: "bar" }];
}

/** Tegningen i ord, til dem der ikke ser den */
function words(o: Props): string {
  const { s, c, cuts } = o;
  const f = (v: number) => px(v, s.digits);
  const parts = [`${s.sym}, latest close ${f(s.close)}.`];
  if (c.entry != null) {
    const what = { open: "Open trade", signal: "Signal", model: "The model's trade, you are not in it", wait: "Waiting", none: "" }[c.kind];
    parts.push(`${what}: ${c.side > 0 ? "buy" : "sell"} at ${f(c.entry)}, ${c.stop == null ? "no stop" : `stop ${f(c.stop)}, ${pipsText(c.entry - c.stop, s)} is 1 R`}.`);
    if (c.exit != null) parts.push(!c.closeNow ? `Exit ${f(c.exit)}.` : c.position?.status !== "stop" ? "The model is out." : c.stop == null ? "Set a stop in MT5 now." : "The price has been at the stop.");
    if (c.until) parts.push(`Time stop ${day(c.until)}.`);
  } else parts.push("No trend and no signal.");
  for (const k of cuts) parts.push(`${k.name}: ${lots(k.lots)} lots, ${k.stop == null ? "the loss is not known" : `can lose ${usd(k.loss, 0)}`}${isNum(k.gain) ? `, ${k.real ? "result" : "gain at the exit"} ${usd(k.gain, 0)}` : ""}${k.waits ? `, ${k.waits}` : ""}.`);
  return parts.join(" ");
}

export function TradeDrawing(o: Props) {
  const { snap, s, c, cuts } = o;
  const [ref, w, h] = useSize();
  const [zoom, setZoom] = useState<{ sym: string; days: number } | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number; i: number } | null>(null);
  const [band, setBand] = useState<{ sym: string; x0: number; y0: number; x1: number; y1: number; done: boolean } | null>(null);
  const [key, setKey] = useState(false);
  const help = useId();
  const thr = snap.params.regimeThr;
  const days = zoom?.sym === s.sym ? zoom.days : null;
  const levels = useMemo(() => cuts.flatMap((k) => [k.entry, k.stop]), [cuts]);
  const p = useMemo(() => (w > 0 && h > 0 ? planOf({ s, c, w, h, meanLen: snap.params.meanLen, accounts: o.accounts, days, levels, plain: o.plain }) : null), [s, c, w, h, snap.params.meanLen, o.accounts, days, levels, o.plain]);
  const texts = useMemo(() => leaderTexts(o), [s, c, o.ownerName]); // eslint-disable-line react-hooks/exhaustive-deps
  const rest = useMemo(() => (p ? leadersOf(p, s, c, texts).rest : []), [p, s, c, texts]);
  const live = s.live ? s.live.c : null;
  const { planRef } = useDesk();
  useEffect(() => {
    if (o.plain || !p) return;
    planRef.current = { sym: s.sym, plan: p };
    return () => {
      planRef.current = null;
    };
  }, [planRef, o.plain, p, s.sym]);

  // En måling hører til sit par og forsvinder med Escape
  const mb = band?.sym === s.sym ? band : null;
  useEffect(() => {
    if (!mb) return;
    const off = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setBand(null);
    window.addEventListener("keydown", off);
    return () => window.removeEventListener("keydown", off);
  }, [mb]);

  const at = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const inside = (q: { x: number; y: number }) => p && q.x >= p.g.x0 && q.x <= p.g.x1 && q.y >= p.g.y0 - 8 && q.y <= p.g.y1;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType === "touch" || (e.target as HTMLElement).closest("button")) return;
    const q = at(e);
    if (!inside(q)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setBand({ sym: s.sym, x0: q.x, y0: q.y, x1: q.x, y1: q.y, done: false });
  };
  const over = (e: PointerEvent<HTMLDivElement>) => {
    if (!p) return;
    const q = at(e);
    if (mb && !mb.done) return setBand({ ...mb, x1: clamp(q.x, p.g.x0, p.g.x1), y1: clamp(q.y, p.g.y0, p.g.y1) });
    const i = inside(q) ? p.g.dayAt(q.x) : null;
    setMouse(i == null ? null : { x: p.g.X(i), y: q.y, i });
  };
  const up = (e: PointerEvent) => {
    if (!p || !mb || mb.done) return;
    // Hvor musen slippes, tæller, også når den flyttede sig hurtigt til sidst
    const q = at(e);
    const x1 = clamp(q.x, p.g.x0, p.g.x1);
    const y1 = clamp(q.y, p.g.y0, p.g.y1);
    setBand(Math.abs(x1 - mb.x0) + Math.abs(y1 - mb.y0) < 8 ? null : { ...mb, x1, y1, done: true });
  };
  const n = s.chart.d.length;
  const keys = (e: KeyboardEvent) => {
    if (!p || e.target !== e.currentTarget) return;
    if (e.key === "+" || e.key === "-") {
      e.preventDefault();
      return setZoom({ sym: s.sym, days: zoomDays(p.days, e.key === "+" ? 1 : -1) });
    }
    const i = mouse?.i ?? n - 1;
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: p.g.first, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const k = clamp(mouse ? to : i, p.g.first, n - 1);
    setMouse({ x: p.g.X(k), y: p.g.Y(s.chart.c[k]), i: k });
  };

  const f = (v: number) => px(v, s.digits);
  const read = mouse && mouse.i < n ? mouse.i : n - 1;
  const ohlc = { o: s.chart.o[read], h: s.chart.h[read], l: s.chart.l[read], c: s.chart.c[read] };
  const next = trendOf(s.score, thr);
  const news = eventsFor(snap.eco, [s.base, s.quote], o.minute * 60000, 120)[0];
  const dayText = `${day(s.chart.d[read])}, open ${f(ohlc.o)}, high ${f(ohlc.h)}, low ${f(ohlc.l)}, close ${f(ohlc.c)}`;

  return (
    <div
      ref={ref}
      className={cls("tg-draw", o.plain && "is-plain", p?.small && "is-small", o.landed && "is-landed", mb && !mb.done && "is-measuring")}
      tabIndex={0}
      role="slider"
      aria-label={words(o)}
      aria-describedby={help}
      aria-valuemin={0}
      aria-valuemax={n - 1}
      aria-valuenow={read}
      aria-valuetext={dayText}
      onKeyDown={keys}
      onPointerDown={down}
      onPointerMove={over}
      onPointerUp={up}
      onPointerCancel={() => setBand(null)}
      onPointerLeave={() => setMouse(null)}
      onBlur={() => setMouse(null)}
    >
      <span id={help} className="sr">
        Left and right arrow read one day. Plus and minus change the number of days.
      </span>
      {p && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="is-new" key={s.sym}>
          <Chart p={p} s={s} c={c} cuts={cuts} owner={o.owner} lastClosed={snap.lastClosed} live={live} leaders={texts} />
          {mouse && !mb && <Crosshair geo={p.g} x={mouse.x} y={clamp(mouse.y, p.g.y0, p.g.y1)} price={f(p.g.Y.inv(clamp(mouse.y, p.g.y0, p.g.y1)))} day={day(s.chart.d[mouse.i], false)} w={p.scaleW} />}
          {mb && <Band b={mb} s={s} c={c} inv={p.g.Y.inv} slot={p.g.slot} x1={p.g.x1} />}
        </svg>
      )}
      {!o.plain && (
        <header className="tg-t">
          <h2>{s.sym}</h2>
          <b>{f(live ?? s.close)}</b>
          <span className={s.chgPct < 0 ? "is-dn" : undefined}>{signed(s.chgPct, 2)}%</span>
          <p>
            <i>Trend today</i> <b>{signed(s.regime, 2)}</b> {word(trendOf(s.regime, thr))}
          </p>
          <p>
            <i>next close</i> <b>{signed(s.score, 2)}</b> {next ? word(next) : `too weak, needs ${dk(thr, 2)}`}
          </p>
          <p className={cls("tg-ohlc", mouse && "on")}>
            <b>{day(s.chart.d[read])}</b> <i>O</i> {f(ohlc.o)} <i>H</i> {f(ohlc.h)} <i>L</i> {f(ohlc.l)} <i>C</i> {f(ohlc.c)}
          </p>
        </header>
      )}
      {p && (
        <div className="tg-zoom" style={{ right: w - p.g.x1 + 6 }}>
          <button type="button" aria-label="More days" title="More days (−)" disabled={p.days >= Math.min(n, DAYS[DAYS.length - 1])} onClick={() => setZoom({ sym: s.sym, days: zoomDays(p.days, -1) })}>
            −
          </button>
          <button type="button" aria-label="Show the chosen number of days again" title={days ? "Back to the number that fits the trade" : "Days in the drawing"} disabled={!days} onClick={() => setZoom(null)}>
            {p.days} days
          </button>
          <button type="button" aria-label="Fewer days" title="Fewer days (+)" disabled={p.days <= DAYS[0]} onClick={() => setZoom({ sym: s.sym, days: zoomDays(p.days, 1) })}>
            +
          </button>
          <button type="button" className="tg-key" onClick={() => setKey(true)}>
            Key
          </button>
        </div>
      )}
      {p && p.cutW > 0 && (
        <div className="tg-cut" style={{ width: p.cutW - 4 }}>
          {cuts.length ? (
            <>
              <h3>Section A–A</h3>
              <p>
                {cuts.length > 5 ? `5 of ${cuts.length} accounts, the rest in the list` : cuts[0].real ? "loss and result per account" : "loss and gain per account"}
              </p>
            </>
          ) : (
            <Facts snap={snap} s={s} c={c} news={news ? `${day(dkDay(news.t))} ${dkTime(news.t)}, ${news.ccy} ${news.title}` : null} />
          )}
        </div>
      )}
      {!o.plain && (
        <p className="tg-foot">
          {rest.map((r) => (
            <span key={r[0]} className="is-ink">
              {r.join(", ")}
            </span>
          ))}
          {(c.kind === "wait" || c.kind === "none") && o.risks.length > 0 && <span>Risk at a signal, up to {o.risks.join(", ")}</span>}
          {p?.small && c.side !== 0 && c.entry != null && c.stop != null && (
            <span className="is-ink">
              Stop {pipsText(c.entry - c.stop, s)} away is 1 R{c.exit != null && `, ${c.closeNow ? "now" : "exit"} ${rMult(resultR(c), 2)}`}
            </span>
          )}
          <span>{record(s)}</span>
          {news && (
            <span className="is-dim">
              {day(dkDay(news.t))} {dkTime(news.t)} {news.ccy} {news.title}
            </span>
          )}
        </p>
      )}
      {key && (
        <Modal title="Key" onClose={() => setKey(false)}>
          <p className="note">What the strokes mean</p>
          <StrokeKey />
          <p className="note">Drag with the mouse in the drawing to measure in pips, {c.stop == null ? "percent" : "R"} and days. Escape removes the measurement.</p>
        </Modal>
      )}
    </div>
  );
}

const record = (s: SymSnap) => (s.bt.n ? `The model's ${s.bt.n} trades in the pair: ${rMult(s.bt.expR, 3)} on average, ${pct(s.bt.winPct)} won` : "The model has no trades in the pair");

/** Parrets egne tal, når der ikke er en handel at skære igennem */
function Facts({ snap, s, c, news }: { snap: Snapshot; s: SymSnap; c: TradeCase; news: string | null }) {
  const thr = snap.params.regimeThr;
  const next = trendOf(s.score, thr);
  const limit = next > 0 ? s.longTrig : next < 0 ? s.shortTrig : null;
  const cost = COST_PIPS[s.sym];
  return (
    <>
      <h3>The pair</h3>
      <dl className="tg-facts">
        <dt>To the signal</dt>
        <dd>{c.kind === "model" ? "the model is in" : limit == null ? "no trend" : pipsText(s.close - limit, s)}</dd>
        {limit != null && c.kind !== "model" && (
          <>
            <dt>{next > 0 ? "Buy below" : "Sell above"}</dt>
            <dd>{px(limit, s.digits)}</dd>
          </>
        )}
        <dt>Stop at a signal</dt>
        <dd>{dk(s.stopDistNext / s.pip, 0)} pips</dd>
        <dt>ATR, one day&apos;s range</dt>
        <dd>{dk(s.atr / s.pip, 0)} pips</dd>
        <dt>From the average</dt>
        <dd>{signed(s.z, 2)} ATR</dd>
        <dt>Model trades</dt>
        <dd>{s.bt.n}</dd>
        <dt>Average per trade</dt>
        <dd>{s.bt.n ? rMult(s.bt.expR, 3) : "–"}</dd>
        {cost != null && (
          <>
            <dt>Spread in the model</dt>
            <dd>{dk(cost, 1)} pips</dd>
          </>
        )}
        <dt>Swap in the model</dt>
        <dd>{dk(REALISM.swapPipsPerNight, 1)} pips/night</dd>
      </dl>
      {news && <p className="tg-news">Next news: {news}</p>}
    </>
  );
}

/** Målebåndet: træk fra et sted til et andet */
function Band({ b, s, c, inv, slot, x1 }: { b: { x0: number; y0: number; x1: number; y1: number }; s: SymSnap; c: TradeCase; inv: (y: number) => number; slot: number; x1: number }) {
  const from = inv(b.y0);
  const to = inv(b.y1);
  const dir = b.x1 >= b.x0 ? 1 : -1;
  const x = clamp(b.x1 + dir * 34, 40, x1 - 40);
  const r = c.entry != null && c.stop != null ? Math.abs(c.entry - c.stop) : 0;
  const n = Math.round(Math.abs(b.x1 - b.x0) / slot);
  const second = r ? rMult((to - from) / r, 2) : `${signed((to / from - 1) * 100, 2)}%`;
  return (
    <g className="tg-band">
      <rect className="dw-l dw-dash" x={Math.min(b.x0, b.x1)} y={Math.min(b.y0, b.y1)} width={Math.abs(b.x1 - b.x0)} height={Math.abs(b.y1 - b.y0)} />
      <Line x1={b.x1} x2={x} y1={b.y0} y2={b.y0} kind="dash" />
      <Line x1={b.x1} x2={x} y1={b.y1} y2={b.y1} kind="dash" />
      <DimV x={x} y1={b.y0} y2={b.y1} label={[`${to < from ? "−" : "+"}${pipsText(to - from, s)}`, second]} />
      {n > 0 && <DimH y={Math.max(b.y0, b.y1) + 18} x1={b.x0} x2={b.x1} label={`${n} ${n === 1 ? "day" : "days"}`} />}
    </g>
  );
}

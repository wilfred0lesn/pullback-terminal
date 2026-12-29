"use client";

// Velkomsten: dagens ene sætning, de tyve par som plader i dybden og fire rigtige tjek.
// Et klik eller en vilkårlig tast åbner terminalen, og dagens plade vender sig og bliver til kurstegningen.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clock, cls, lots, px } from "@/lib/format";
import { greeting } from "@/lib/headline";
import { tradeCase } from "@/lib/tradeCase";
import { useDesk } from "./terminal/desk";
import { waitsFor, type Step } from "./terminal/model";
import { barsOf, planOf } from "./terminal/plan";
import { drawPlates, type Plate } from "./terminal/plates";
import { useToday } from "./terminal/TerminalSheet";
import type { Term } from "./views/ctx";

export interface Check {
  name: string;
  text: string;
  state: "ok" | "warn" | "bad" | "busy";
}

const IN_MS = 1000;
const LEAVE_MS = 850;
/** Uden en kurstegning at lande i forsvinder bladet bare */
const FADE_MS = 200;
/** Flere løftede plader end det dækker hinanden */
const MAX_UP = 5;

const DATE = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Copenhagen" });
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** En linje om dagens første trin og det, der kommer bagefter */
function detail(t: Term, list: Step[], short: (n: string) => string): string {
  const s = list[0];
  const e = s.exits[0];
  const out: string[] = [];
  if (e) {
    const more = s.exits.length - 1;
    out.push(`Your ${e.p.t.side > 0 ? "buy" : "sell"}, ${lots(e.p.t.lots)} lots${t.multi ? ` on ${e.a.name}` : ""}${more ? ` and ${more} more` : ""}.`);
    out.push(s.kind === "check" ? (e.p.t.stop_px > 0 ? "The price has been at the stop. Check in MT5." : "It has no stop.") : s.kind === "soon" ? "The model closes it if the day ends at the price now." : "The model is out of the trade.");
  } else if (s.group) {
    const g = s.group;
    out.push(`${g.rows.filter((r) => !r.t.taken).map((r) => `${t.multi ? `${short(r.a.name)} ` : ""}${waitsFor(r, t) ?? `${lots(r.t.sizing.lots)} lots`}`).join(", ")}. Stop ${px(g.t.stop, g.t.s.digits)}.`);
  }
  const rest = list.slice(1).map((x) => lower(x.title));
  if (rest.length) out.push(`Next: ${rest.length > 3 ? `${rest.slice(0, 2).join(", ")} and ${rest.length - 2} more` : rest.join(" and ")}.`);
  return out.join(" ");
}

export function Welcome({ t, name, title, checks, onOpen }: { t: Term; name: string | null; /** Dagens sætning, når der ingen trin er */ title: string; checks: Check[]; /** `landed`: pladen er blevet til kurstegningen */ onOpen: (landed: boolean) => void }) {
  const [leaving, setLeaving] = useState<"" | "fade" | "land">("");
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const { planRef } = useDesk();
  const { list, notes, short } = useToday(t);
  const { snap, views, sel } = t;

  const upKey = list.slice(0, MAX_UP).map((s) => `${s.sym}:${s.title}`).join("|");
  const plates = useMemo<Plate[]>(() => {
    const ups = upKey ? upKey.split("|").map((x) => x.split(":")) : [];
    const open = views.flatMap((v) => v.d.open);
    return [...snap.syms]
      .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
      .map((s) => {
        const n = ups.findIndex((u) => u[0] === s.sym);
        const c = n >= 0 || s.sym === sel ? tradeCase(s, snap.lastClosed, snap.params.regimeThr, open.find((p) => p.t.symbol === s.sym && p.status !== "hold") ?? open.find((p) => p.t.symbol === s.sym) ?? null) : null;
        const plan = c && barsOf(s).length > 1 ? planOf({ s, c, w: 1000, h: 480, meanLen: snap.params.meanLen, accounts: views.length, days: null, levels: [] }) : null;
        return { sym: s.sym, closes: s.chart.c.slice(-60), step: n >= 0 ? { n: n + 1, text: ups[n][1] } : null, plan, c };
      });
  }, [snap, views, sel, upKey]);

  // Lærredet: tegnes i hver ramme, mens noget flytter sig, og ellers kun ved nye kurser og ny størrelse
  const born = useRef(0);
  const left = useRef(0);
  const at = useRef({ x: 0, y: 0 });
  const paint = useCallback(() => {
    const el = canvas.current;
    const c = el?.getContext("2d");
    if (!el || !c) return false;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const k = Math.min(window.devicePixelRatio || 1, 2);
    if (el.width !== Math.round(W * k) || el.height !== Math.round(H * k)) {
      el.width = Math.round(W * k);
      el.height = Math.round(H * k);
    }
    c.setTransform(k, 0, 0, k, 0, 0);
    const now = performance.now();
    if (!born.current) born.current = now;
    const p = calm() ? 1 : Math.min(1, (now - born.current) / IN_MS);
    const leave = left.current ? Math.min(1, (now - left.current) / LEAVE_MS) : 0;
    const to = leave > 0 && planRef.current?.sym === sel ? planRef.current.plan : null;
    const scores = snap.syms.map((s) => s.score ?? 0);
    const num = (v: number) => px(Math.abs(v), 2);
    const lo = Math.min(...scores);
    const hi = Math.max(...scores);
    drawPlates(c, {
      W,
      H,
      font: getComputedStyle(el).fontFamily,
      plates: to ? plates.map((q) => (q.sym === sel ? { ...q, plan: to } : q)) : plates,
      p,
      leave,
      sel,
      at: at.current,
      axis: [lo < 0 ? `trend down −${num(lo)}` : `lowest trend +${num(lo)}`, lo < 0 && hi > 0 ? "no trend" : "", hi > 0 ? `trend up +${num(hi)}` : `highest trend −${num(hi)}`],
    });
    return p < 1 || (leave > 0 && leave < 1);
  }, [plates, sel, snap, planRef]);
  useEffect(() => {
    let id = 0;
    const loop = () => {
      if (paint()) id = requestAnimationFrame(loop);
    };
    loop();
    const again = () => {
      cancelAnimationFrame(id);
      loop();
    };
    // Teksten på pladerne skal have den rigtige skrift, også når den kommer sent
    let dead = false;
    void document.fonts.ready.then(() => !dead && again());
    window.addEventListener("resize", again);
    return () => {
      dead = true;
      cancelAnimationFrame(id);
      window.removeEventListener("resize", again);
    };
  }, [paint, leaving]);

  // Tegningshovedet er allerede det rigtige og bliver stående. Tjekkene står ved siden af det.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const put = () => {
      const tb = window.innerWidth >= 900 ? document.querySelector(".sheet-tegning > .tb")?.getBoundingClientRect() : null;
      el.style.setProperty("--tb-w", `${tb ? Math.round(window.innerWidth - tb.left) : 0}px`);
      el.style.setProperty("--tb-h", `${tb ? Math.round(window.innerHeight - tb.top) : 0}px`);
      el.classList.toggle("has-tb", !!tb);
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, []);

  const open = useCallback(() => {
    if (gone.current) return;
    gone.current = true;
    if (calm()) return onOpen(false);
    const chart = document.querySelector("#sec-chart .tg-draw");
    const r = chart?.getBoundingClientRect();
    const land = !!r && r.top < window.innerHeight && planRef.current?.sym === sel;
    if (land && r && mask.current) {
      at.current = { x: r.left, y: r.top };
      Object.assign(mask.current.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      left.current = performance.now();
    }
    setLeaving(land ? "land" : "fade");
    window.setTimeout(() => onOpen(land), land ? LEAVE_MS : FADE_MS);
  }, [onOpen, sel, planRef]);

  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Fanen er skjult af Next, når man er på en anden side. På vej ud virker tasterne allerede i terminalen.
      if (gone.current || !box.current?.checkVisibility()) return;
      // Genveje i browseren og tasterne, der kun flytter rundt, åbner ikke
      if (e.metaKey || e.ctrlKey || e.altKey || ["Tab", "Shift", "CapsLock"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      open();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);

  const time = clock(t.now, "Europe/Copenhagen", false);
  const alarm = notes.find((n) => n.alarm);
  const warn = alarm ?? notes[0];
  return (
    <div className={cls("hi", leaving && `bye is-${leaving}`)} role="dialog" aria-modal={leaving ? undefined : true} aria-label="Welcome" ref={box} onClick={open}>
      <div className="hi-bg" />
      <div className="hi-mask" ref={mask} />
      <canvas ref={canvas} role="img" aria-label={`The twenty pairs sorted by trend${list.length ? `. Lifted out: ${list.slice(0, MAX_UP).map((s) => s.title).join(", ")}` : ""}`} />
      <ul className="hi-checks" aria-label="State">
        {checks.map((c) => (
          <li key={c.name} className={`is-${c.state}`}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <path d={c.state === "ok" ? "M1.5 6.5 4.5 9.5 10.5 2" : c.state === "busy" ? "M1 6h2M5 6h2M9 6h2" : "M6 1v6.5M6 9.5v1.5"} />
            </svg>
            <span>{c.name}</span>
            <b>{c.text}</b>
          </li>
        ))}
      </ul>
      <div className={cls("hi-say", warn && "has-warn")}>
        <p>
          {greeting(Number(time.slice(0, 2)))}
          {name ? `, ${name}` : ""}. {DATE.format(t.now).replace(/^./, (x) => x.toUpperCase())}.
        </p>
        <h1 className={cls(alarm && "is-alarm")}>{alarm ? alarm.title : (list[0]?.title ?? title)}</h1>
        {warn && <p className="hi-warn">{alarm ? alarm.text : `${warn.title}. ${warn.text}`}</p>}
        <p>{list.length ? `${alarm ? `${list[0].title}. ` : ""}${detail(t, list, short)}` : `The next close is at ${t.win.closeDk}.`}</p>
        <button ref={button} type="button" className="btn pri">
          Open the terminal <kbd aria-hidden>Enter</kbd>
        </button>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Feed, type Link } from "@/lib/crypto/feed";
import { HyperFeed, type Perp } from "@/lib/crypto/hyper";
import { COINS, type Book } from "@/lib/crypto/market";
import { freshTurbo, GEARS, parseTurbo, tline, Turbo, TURBOS, type Gear, type TLine } from "@/lib/crypto/turbo";
import { BOTS, Engine, freshState, line, parseState, type Line, type Tape } from "@/lib/crypto/paper";

const KEY = "qs_crypto_paper";
const RUN = "qs_crypto_run";
const TKEY = "qs_crypto_turbo";
const GEAR = "qs_crypto_gear";

export interface CoinView {
  sym: string;
  px: number | null;
  spread: number;
  press: number;
  /** Kursen steg (1) eller faldt (−1) siden sidste billede */
  dir: number;
}
export interface View {
  link: Link;
  rate: number;
  running: boolean;
  ran: number;
  t0: number;
  lines: Line[];
  coins: CoinView[];
  tape: Tape[];
  sol: number | null;
  candles: "henter" | "klar" | "fejl";
  candleError: string;
  turbo: TLine[];
  turboRan: number;
  gear: Gear;
  hyper: { link: Link; rate: number; coins: (CoinView & Perp)[] };
}

/** Kører robotterne i browseren. Kun ét vindue ad gangen må handle, ellers ville to vinduer overskrive hinandens konto. */
export function useRunner(on: boolean) {
  const [view, setView] = useState<View | null>(null);
  const [other, setOther] = useState(false);
  const eng = useRef<Engine | null>(null);
  const turbo = useRef<Turbo | null>(null);
  const run = useRef(false);

  useEffect(() => {
    if (!on) return;
    let stop = () => {};
    let gone = false;
    const boot = () => {
      let raw = "";
      let rawT = "";
      let gear = 10;
      try {
        raw = localStorage.getItem(KEY) ?? "";
        rawT = localStorage.getItem(TKEY) ?? "";
        gear = Number(localStorage.getItem(GEAR) ?? 10);
        run.current = localStorage.getItem(RUN) === "1";
      } catch {
        // privat vindue: kører videre uden at gemme
      }
      const e = new Engine(parseState(raw) ?? freshState(Date.now()));
      eng.current = e;
      const hyper = new HyperFeed((perps) => {
        x.setCoins(perps);
      });
      const x = new Turbo(parseTurbo(rawT) ?? freshTurbo(), hyper.books, []);
      x.gear = GEARS.find((g) => g === gear) ?? 10;
      turbo.current = x;
      const feed = new Feed(e);
      let ticked = 0;
      const tick = (now: number) => {
        ticked = now;
        e.tick(now, !run.current);
      };
      // Kursændringerne driver robotterne, så de ikke venter på browserens ur, når fanen ligger i baggrunden
      feed.onBook = (_, now) => {
        if (now - ticked >= 250) tick(now);
      };
      hyper.onBook = (sym, now) => x.pump(now, sym, !run.current);
      feed.start();
      hyper.start();
      const save = () => {
        try {
          localStorage.setItem(KEY, JSON.stringify(e.s));
          localStorage.setItem(TKEY, JSON.stringify(x.s));
        } catch {
          // fuldt eller blokeret lager
        }
      };
      const prev = new Map<string, number>();
      const look = (sym: string, b: Book, from: string): CoinView => {
        const px = b.ok ? b.mid : null;
        const was = prev.get(from + sym);
        if (px !== null) prev.set(from + sym, px);
        return { sym, px, spread: b.ok ? b.spread : 0, press: b.press, dir: px !== null && was !== undefined ? Math.sign(px - was) : 0 };
      };
      let msgs = 0;
      let rate = 0;
      let hMsgs = 0;
      let hRate = 0;
      let k = 0;
      const t = window.setInterval(() => {
        const now = Date.now();
        x.pump(now, null, !run.current);
        if (now - ticked >= 250) tick(now);
        if (++k % 4 === 0) {
          rate = feed.msgs - msgs;
          msgs = feed.msgs;
          hRate = hyper.msgs - hMsgs;
          hMsgs = hyper.msgs;
        }
        if (k % 12 === 0) save();
        if (document.hidden) return;
        const sol = e.books.get("SOL")!;
        setView({
          link: feed.link, rate, running: run.current, ran: e.s.ran, t0: e.s.t0,
          lines: BOTS.map((b) => { const l = line(e, b.id); return { ...l, b: { ...l.b, pos: { ...l.b.pos }, curve: [...l.b.curve] } }; }),
          coins: COINS.map((c) => look(c.sym, e.books.get(c.sym)!, "k")),
          tape: [...e.s.tape],
          sol: e.s.solStart && sol.ok ? sol.mid / e.s.solStart - 1 : null,
          candles: feed.candleError ? "fejl" : e.hour.size === COINS.length ? "klar" : "henter",
          candleError: feed.candleError,
          turbo: TURBOS.map((b) => { const l = tline(x, b.id); return { ...l, b: { ...l.b, curve: [...l.b.curve] } }; }),
          turboRan: x.s.ran,
          gear: x.gear,
          hyper: { link: hyper.link, rate: hRate, coins: hyper.perps.map((p) => ({ ...p, ...look(p.sym, hyper.books.get(p.sym)!, "h") })) },
        });
      }, 250);
      window.addEventListener("pagehide", save);
      stop = () => {
        window.clearInterval(t);
        window.removeEventListener("pagehide", save);
        feed.stop();
        hyper.stop();
        save();
      };
    };
    // Venter på låsen: lukkes det andet vindue, tager dette over af sig selv
    const ctl = new AbortController();
    const slow = window.setTimeout(() => setOther(true), 1500);
    if (!navigator.locks) {
      window.clearTimeout(slow);
      boot();
    } else
      navigator.locks
        .request("qs-crypto-paper", { signal: ctl.signal }, () => {
          if (gone) return;
          window.clearTimeout(slow);
          setOther(false);
          boot();
          return new Promise<void>((free) => {
            const s = stop;
            stop = () => {
              s();
              free();
            };
          });
        })
        .catch(() => {}); // afbrudt, fordi siden blev forladt
    return () => {
      gone = true;
      window.clearTimeout(slow);
      ctl.abort();
      stop();
    };
  }, [on]);

  const setRunning = useCallback((x: boolean) => {
    run.current = x;
    try {
      localStorage.setItem(RUN, x ? "1" : "0");
    } catch {}
  }, []);
  const sellAll = useCallback(() => {
    setRunning(false);
    for (const b of BOTS) eng.current?.flat(b.id, Date.now());
    turbo.current?.flat(Date.now());
  }, [setRunning]);
  const reset = useCallback((fast: boolean) => (fast ? turbo.current?.reset() : eng.current?.reset(Date.now())), []);
  const setGear = useCallback((g: Gear) => {
    if (turbo.current) turbo.current.gear = g;
    try {
      localStorage.setItem(GEAR, String(g));
    } catch {}
  }, []);
  const shots = useCallback(() => turbo.current?.shots ?? [], []);
  return { view, other, setRunning, sellAll, reset, setGear, shots };
}

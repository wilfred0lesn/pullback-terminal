"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Feed, type Link } from "@/lib/crypto/feed";
import { COINS } from "@/lib/crypto/market";
import { BOTS, Engine, freshState, line, parseState, type Line, type Tape } from "@/lib/crypto/paper";

const KEY = "qs_crypto_paper";
const RUN = "qs_crypto_run";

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
}

/** Kører robotterne i browseren. Kun ét vindue ad gangen må handle, ellers ville to vinduer overskrive hinandens konto. */
export function useRunner(on: boolean) {
  const [view, setView] = useState<View | null>(null);
  const [other, setOther] = useState(false);
  const eng = useRef<Engine | null>(null);
  const run = useRef(false);

  useEffect(() => {
    if (!on) return;
    let stop = () => {};
    let gone = false;
    const boot = () => {
      let raw = "";
      try {
        raw = localStorage.getItem(KEY) ?? "";
        run.current = localStorage.getItem(RUN) === "1";
      } catch {
        // privat vindue: kører videre uden at gemme
      }
      const e = new Engine(parseState(raw) ?? freshState(Date.now()));
      eng.current = e;
      const feed = new Feed(e);
      feed.start();
      const save = () => {
        try {
          localStorage.setItem(KEY, JSON.stringify(eng.current!.s));
        } catch {
          // fuldt eller blokeret lager
        }
      };
      const prev = new Map<string, number>();
      let msgs = 0;
      let rate = 0;
      let k = 0;
      const t = window.setInterval(() => {
        const now = Date.now();
        e.tick(now, !run.current);
        if (++k % 4 === 0) {
          rate = feed.msgs - msgs;
          msgs = feed.msgs;
        }
        if (k % 12 === 0) save();
        if (document.hidden) return;
        const sol = e.books.get("SOL")!;
        setView({
          link: feed.link, rate, running: run.current, ran: e.s.ran, t0: e.s.t0,
          lines: BOTS.map((b) => { const l = line(e, b.id); return { ...l, b: { ...l.b, pos: { ...l.b.pos }, curve: [...l.b.curve] } }; }),
          coins: COINS.map((c) => {
            const b = e.books.get(c.sym)!;
            const px = b.ok ? b.mid : null;
            const was = prev.get(c.sym);
            if (px !== null) prev.set(c.sym, px);
            return { sym: c.sym, px, spread: b.ok ? b.spread : 0, press: b.press, dir: px !== null && was !== undefined ? Math.sign(px - was) : 0 };
          }),
          tape: [...e.s.tape],
          sol: e.s.solStart && sol.ok ? sol.mid / e.s.solStart - 1 : null,
          candles: feed.candleError ? "fejl" : e.hour.size === COINS.length ? "klar" : "henter",
          candleError: feed.candleError,
        });
      }, 250);
      window.addEventListener("pagehide", save);
      stop = () => {
        window.clearInterval(t);
        window.removeEventListener("pagehide", save);
        feed.stop();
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
  }, [setRunning]);
  const reset = useCallback(() => eng.current?.reset(Date.now()), []);
  return { view, other, setRunning, sellAll, reset };
}

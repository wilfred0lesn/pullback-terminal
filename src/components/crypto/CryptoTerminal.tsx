"use client";

import { useState } from "react";
import { BOTS, REAL, START_USD, type BotInfo, type Line, type Tape } from "@/lib/crypto/paper";
import { cls, num, px, signed, signedUsd, tone, usd } from "@/lib/format";
import type { Perp } from "@/lib/crypto/hyper";
import { Side } from "../drawing";
import { Sheet, Tabs } from "../sheet";
import { Area, Tal } from "../timeluck/bits";
import { Mini, Rules } from "./bits";
import { useRunner, type CoinView, type View } from "./useRunner";
import { TurboIgnition } from "./TurboIgnition";
import { TurboPanel } from "./TurboPanel";
import { TrendPanel } from "./TrendPanel";
import { TaxPanel } from "./TaxPanel";
import { Wallet } from "./Wallet";

const NAME = Object.fromEntries(BOTS.map((b) => [b.id, b.name]));
const price = (x: number | null) => (x ?? 0) >= 1000 ? num(x, 1) : px(x, x === null ? 0 : x >= 1 ? 3 : x >= 0.01 ? 5 : 9);
const sp = (x: number, d = 2) => `${signed(100 * x, d)}%`;
const ran = (ms: number) => {
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
};
const hms = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour12: false });

function verdict(b: BotInfo, l: Line): string {
  if (l.b.halted) return `Stopped: lost ${Math.round(b.maxLoss * 100)}%`;
  if (b.id === "coin") return "Yardstick for pure luck";
  if (l.b.n < b.judge) return `${num(l.b.n, 0)} of ${num(b.judge, 0)} trades before a verdict`;
  if (l.b.sum <= 0) return "Failed: loses per trade";
  return (l.t ?? 0) >= 2.33 ? "Promising, not proven" : "Could be luck";
}

function Coins({ coins }: { coins: (CoinView & Partial<Perp>)[] }) {
  return (
    <Area title="Coins now" aside="The thick line is the balance between buyers and sellers" className="col-12" flush>
      <div className="ct-coins">
        {coins.map((c) => (
          <div key={c.sym}>
            <span className="k">
              {c.sym}
              {c.lev ? <em>cap {c.lev}x</em> : null}
            </span>
            <b className={c.dir < 0 ? "dn" : "white"}>
              {price(c.px)}
            </b>
            <Press v={c.press} />
            <small>{c.px === null ? "waiting" : c.chg === undefined ? `spread ${px(c.spread * 1e4, 1)} bp` : `${sp(c.chg, 1)} in 24 hours`}</small>
          </div>
        ))}
      </div>
    </Area>
  );
}

/** Ordrebogens balance: midten er lige mange købere og sælgere */
function Press({ v }: { v: number }) {
  const x = 50 + 50 * Math.max(-1, Math.min(1, v));
  return (
    <svg className="ct-press" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden>
      <path className="dw-l dw-hair" d="M0,6H100" />
      <path className="dw-l dw-thin" d="M50,1V11" />
      <path className="dw-l dw-trade" d={`M50,6H${x}`} />
    </svg>
  );
}

function Stream({ tape }: { tape: Tape[] }) {
  return (
    <Area title="Trades live" className="col-3" flush>
      {tape.length === 0 && <p className="empty">No trades yet. FLASH and COIN TOSS begin a few seconds after the start.</p>}
      <ol className="ct-tape">
        {tape.slice(0, 24).map((t) => (
          <li key={t.id}>
            <time>{hms(t.t)}</time>
            <span className="white"><Side side={t.side} size={8} label={false} /> {t.side > 0 ? "Buy" : "Sell"}</span>
            <span>{t.sym}</span>
            <span>{NAME[t.bot]}</span>
            <b className={t.pnl !== undefined ? tone(t.pnl) : undefined}>{t.fail ? "Failed" : t.pnl !== undefined ? signedUsd(t.pnl) : usd(t.usd, 0)}</b>
          </li>
        ))}
      </ol>
    </Area>
  );
}

type Act = ReturnType<typeof useRunner>;
export type Mode = "turbo" | "rolig";

function Controls({ v, act, mode, ignite }: { v: View; act: Act; mode: Mode; ignite: () => void }) {
  const [wipe, setWipe] = useState(false);
  const src = mode === "turbo" ? v.hyper : v;
  const used = mode === "turbo" ? v.turbo.some((l) => l.b.n > 0) : v.lines.some((l) => l.b.fills > 0);
  return (
    <div className="valg">
      <div className="ct-link">
        <span className={cls("ct-state", src.link)}>{src.link === "live" ? "Live" : src.link === "connecting" ? "Connecting" : "Disconnected"}</span>
        <span>{mode === "turbo" ? "Hyperliquid" : "Kraken"}, {src.rate} updates a second</span>
        <span className="white">{v.running ? "The robots are running" : "Paused"}</span>
        <span>{ran(mode === "turbo" ? v.turboRan : v.ran)} in total</span>
        {mode === "rolig" && v.candles !== "klar" && <span className={cls(v.candles === "fejl" && "white")}>{v.candles === "fejl" ? `History: ${v.candleError}. Trying again.` : "Loading history for TREND, BREAKOUT and SPURT"}</span>}
      </div>
      <div className="tools">
        <button type="button" className={cls("btn", !v.running && "pri")} onClick={() => (!v.running && mode === "turbo" ? ignite() : act.setRunning(!v.running))}>{v.running ? "Pause" : used ? "Continue" : "Start the robots"}</button>
        {v.running && <button type="button" className="btn danger" onClick={act.sellAll}>Stop and close all</button>}
        {used && !wipe && <button type="button" className="btn" onClick={() => setWipe(true)}>Reset</button>}
        {wipe && (
          <>
            <button type="button" className="btn danger" onClick={() => { act.reset(mode === "turbo"); setWipe(false); }}>Yes, start {mode === "turbo" ? "turbo" : "the calm robots"} over</button>
            <button type="button" className="btn" onClick={() => setWipe(false)}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}

function Calm({ v }: { v: View }) {
  const total = v.lines.reduce((s, l) => s + l.net, 0);
  const cost = v.lines.reduce((s, l) => s + l.cost, 0);
  const fills = v.lines.reduce((s, l) => s + l.b.fills, 0);
  const order = [...v.lines].sort((a, b) => b.eq - a.eq).map((l) => l.id);
  const all = v.lines.flatMap((l) => [l.eq, ...l.b.curve.map((x) => x[1])]);
  // Alle robotter på samme skala, så kurverne kan sammenlignes direkte
  const lo = Math.min(START_USD - 2, ...all);
  const hi = Math.max(START_USD + 2, ...all);
  return (
    <>
      <div className="grid">
        <div className="col-12 tal-row ct-sum">
          <Tal k="All five robots" v={signedUsd(total)} s={`of ${usd(START_USD * BOTS.length, 0)} in play money`} />
          <Tal k="Eaten by costs" v={usd(cost)} s="fees, spread and network" />
          <Tal k="Trades" v={num(fills, 0)} s={v.ran > 60000 ? `${px(fills / (v.ran / 60000), 1)} a minute` : "buys and sells"} />
          <Tal k="Just holding SOL" v={v.sol === null ? "–" : sp(v.sol)} s="since the start, for comparison" />
        </div>
        <Area title="The robots" aside="All curves have the same scale. The line across is the starting amount." className="col-9 ct-list" flush>
          <table className="tbl static ct-bots">
            <thead>
              <tr>
                <th>No.</th>
                <th className="l">Robot</th>
                <th className="l">Account</th>
                <th>Result</th>
                <th>Before costs</th>
                <th>Fees and spread</th>
                <th>Tax, up to</th>
                <th>Closed / won</th>
                <th className="l">Holds now and verdict</th>
              </tr>
            </thead>
            <tbody>
              {BOTS.map((b) => {
                const l = v.lines.find((x) => x.id === b.id)!;
                const held = Object.keys(l.b.pos);
                return (
                  <tr key={b.id} className={cls(l.b.halted && "is-halt")}>
                    <td className="ct-nr">{order.indexOf(b.id) + 1}</td>
                    <td className="l" data-k="Robot"><b className="white">{b.name}</b><small>{b.tempo}</small></td>
                    <td className="l ct-mini"><Mini values={[...l.b.curve.map((x) => x[1]), l.eq]} base={START_USD} lo={lo} hi={hi} label={`${b.name}: from ${usd(START_USD, 0)} to ${usd(l.eq)}`} /></td>
                    <td data-k="Result"><b className={tone(l.net)}>{signedUsd(l.net)}</b><small>{sp(l.net / START_USD)}</small></td>
                    <td data-k="Before costs">{signedUsd(l.gross)}</td>
                    <td data-k="Fees and spread">{l.cost > 0.005 ? `−${usd(l.cost)}` : usd(0)}</td>
                    <td data-k="Tax, up to">{l.tax > 0.005 ? `−${usd(l.tax)}` : usd(0)}</td>
                    <td data-k="Closed / won">{num(l.b.n, 0)} / {l.b.n ? `${Math.round((100 * l.b.wins) / l.b.n)}%` : "–"}</td>
                    <td className="l ct-say" data-k="Holds now and verdict"><span className="white">{held.length ? held.join(" ") : "nothing"}</span><small>{verdict(b, l)}</small></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Rules items={BOTS.map((b) => ({ name: b.name, tag: b.proof, rule: b.rule }))} />
        </Area>
        <Stream tape={v.tape} />
        <Coins coins={v.coins} />
      </div>
      <p className="note foot">
        Without leverage, like ordinary buys in Phantom. Each order is filled after {px(REAL.delayMs / 1000, REAL.delayMs % 1000 ? 1 : 0)} second at the price that applies then, through the order book on Kraken. The fee is set as at Jupiter: 0.1% per trade and 0.02% for SOL. {Math.round(REAL.failPct * 100)}% of the orders fail. Delay, failures and network fee are assumptions. On Solana the price can be worse, especially for memecoins. The tax is a rough upper limit with up to 53% of gains and about 26% deduction for losses, not advice.
      </p>
    </>
  );
}

function Live({ v, act, mode, ignite }: { v: View; act: Act; mode: Mode; ignite: () => void }) {
  return (
    <>
      <Controls key={mode} v={v} act={act} mode={mode} ignite={ignite} />
      {mode === "turbo" ? <TurboPanel v={v} shots={act.shots} setGear={act.setGear} coins={<Coins coins={v.hyper.coins} />} /> : <Calm v={v} />}
    </>
  );
}

export default function CryptoTerminal({ owner }: { owner: boolean }) {
  const act = useRunner(owner);
  const [mode, setMode] = useState<Mode>("turbo");
  const [boom, setBoom] = useState(false);
  const pick = (m: Mode) => {
    setMode(m);
    // Skift til TURBO, mens robotterne allerede kører, skal også mærkes
    if (m === "turbo" && mode !== "turbo" && act.view?.running) setBoom(true);
  };
  return (
    <Sheet page="crypto" title="Crypto" sub="Paper trading, no real money" tabs={<Tabs label="Tempo" items={[{ id: "turbo", name: "Turbo" }, { id: "rolig", name: "Calm" }]} value={mode} onPick={(id) => pick(id as Mode)} />}>
      <section className="ct-head">
        <h2>{mode === "turbo" ? "All in. Trades in seconds." : "Five robots. Same market. Who survives the fees?"}</h2>
        <p>{mode === "turbo" ? "Five robots bet 90% of the account with leverage, both up and down, and react to every price change. If an account burns out, the robot gets a new one." : `Each robot gets ${usd(START_USD, 0)} in play money and trades on real live prices. One of them just tosses a coin. If the others cannot beat it, they are not worth the money.`}</p>
      </section>
      {!owner ? (
        <p className="empty">This page is only open to the owner of the terminal.</p>
      ) : act.other ? (
        <p className="empty">The robots are already running in another window. Close it, and this window takes over.</p>
      ) : act.view ? (
        <Live v={act.view} act={act} mode={mode} ignite={() => setBoom(true)} />
      ) : (
        <p className="empty">Connecting to the market…</p>
      )}
      {boom && act.view && <TurboIgnition gear={act.view.gear} onBoom={() => act.setRunning(true)} onDone={() => setBoom(false)} />}
      {owner && (
        <div className="grid">
          <TaxPanel />
          <div className="col-5 stack">
            <TrendPanel />
            <Wallet />
          </div>
        </div>
      )}
      <p className="note foot">Turbo and Calm run while the page is open and are saved only in this browser. TREND on the server runs every night on its own.</p>
    </Sheet>
  );
}

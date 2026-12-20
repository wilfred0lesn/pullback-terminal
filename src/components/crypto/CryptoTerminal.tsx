"use client";

import { useState } from "react";
import { BOTS, REAL, START_USD, type BotInfo, type Line, type Tape } from "@/lib/crypto/paper";
import { cls, signedUsd, usd } from "@/lib/format";
import { Cell, Pick, Shell, useSize } from "../timeluck/bits";
import type { Perp } from "@/lib/crypto/hyper";
import { useRunner, type CoinView, type View } from "./useRunner";
import { TurboIgnition } from "./TurboIgnition";
import { TurboPanel } from "./TurboPanel";
import { TaxPanel } from "./TaxPanel";
import { Wallet } from "./Wallet";

const NAME = Object.fromEntries(BOTS.map((b) => [b.id, b.name]));
const price = (x: number | null) => (x === null ? "–" : x >= 1000 ? x.toFixed(1) : x >= 1 ? x.toFixed(3) : x >= 0.01 ? x.toFixed(5) : x.toFixed(9));
const pct = (x: number, d = 2) => `${x < 0 ? "−" : "+"}${Math.abs(100 * x).toFixed(d)} %`;
const tone = (x: number) => (Math.abs(x) < 0.005 ? undefined : x > 0 ? "tl-pass" : "tl-dead");
const ran = (ms: number) => {
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} t ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} t`;
};
const hms = (t: number) => new Date(t).toLocaleTimeString("da-DK", { hour12: false });

function Curve({ l, lo, hi }: { l: Line; lo: number; hi: number }) {
  const [ref, w, h] = useSize();
  const c = [...l.b.curve.map((x) => x[1]), l.eq];
  const X = (i: number) => (c.length > 1 ? (i / (c.length - 1)) * w : 0);
  const Y = (v: number) => 3 + (1 - (v - lo) / (hi - lo)) * (h - 6);
  return (
    <div className="cr-curve" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`${NAME[l.id]}: fra ${usd(START_USD, 0)} til ${usd(l.eq)}`}>
          <line x1={0} x2={w} y1={Y(START_USD)} y2={Y(START_USD)} />
          <path d={c.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("")} />
        </svg>
      )}
    </div>
  );
}

function verdict(b: BotInfo, l: Line): string {
  if (l.b.halted) return `STOPPET: tabte ${Math.round(b.maxLoss * 100)} %`;
  if (b.id === "coin") return "Målestok for rent held";
  if (l.b.n < b.judge) return `${l.b.n} af ${b.judge} handler før dom`;
  if (l.b.sum <= 0) return "DUMPET: taber pr. handel";
  return (l.t ?? 0) >= 2.33 ? "Lovende, ikke bevist" : "Kan være held";
}

function Bot({ b, l, rank, lo, hi }: { b: BotInfo; l: Line; rank: number; lo: number; hi: number }) {
  const held = Object.keys(l.b.pos);
  return (
    <section className={cls("cr-bot", l.b.halted && "halt")} aria-label={b.name}>
      <header>
        <i>{rank}</i>
        <b>{b.name}</b>
        <span>{b.tempo}</span>
        <em className={cls(tone(l.net), "v")}>{pct(l.net / START_USD)}</em>
      </header>
      <Curve l={l} lo={lo} hi={hi} />
      <dl>
        <div><dt>Resultat</dt><dd className={cls("v", tone(l.net))}>{signedUsd(l.net)}</dd></div>
        <div><dt>Uden omkostninger</dt><dd>{signedUsd(l.gross)}</dd></div>
        <div><dt>Gebyr og spread</dt><dd>−{usd(l.cost)}</dd></div>
        <div><dt>Skat, op til</dt><dd>{l.tax > 0.005 ? `−${usd(l.tax)}` : usd(0)}</dd></div>
        <div><dt>Afsluttet · vundet</dt><dd>{l.b.n} · {l.b.n ? `${Math.round((100 * l.b.wins) / l.b.n)} %` : "–"}</dd></div>
        <div><dt>Ejer nu</dt><dd>{held.length ? held.join(" ") : "intet"}</dd></div>
      </dl>
      <p className="cr-verdict">{verdict(b, l)}</p>
      <details>
        <summary>{b.proof}</summary>
        <p>{b.rule}</p>
      </details>
    </section>
  );
}

function Coins({ coins }: { coins: (CoinView & Partial<Perp>)[] }) {
  return (
    <div className="cr-coins">
      {coins.map((c) => (
        <div key={c.sym}>
          <span>{c.sym}{c.lev ? <em>{c.lev}x</em> : null}</span>
          <b className={cls(c.dir > 0 && "mv-up", c.dir < 0 && "mv-dn")}>{price(c.px)}</b>
          <i aria-hidden><u style={{ width: `${50 + 50 * c.press}%` }} /></i>
          <small>{c.px === null ? "venter" : c.chg === undefined ? `spread ${(c.spread * 1e4).toFixed(1)} bp` : `${pct(c.chg, 1)} i døgnet`}</small>
        </div>
      ))}
    </div>
  );
}

function Stream({ tape }: { tape: Tape[] }) {
  return (
    <section className="cr-tape" aria-label="Seneste handler">
      <h2>HANDLER LIVE</h2>
      {tape.length === 0 && <p className="bl-note">Ingen handler endnu. LYN og MØNTKAST begynder få sekunder efter start.</p>}
      <ol>
        {tape.slice(0, 24).map((t) => (
          <li key={t.id}>
            <time>{hms(t.t)}</time>
            <b>{NAME[t.bot]}</b>
            <span className={t.side > 0 ? "buy" : "sell"}>{t.side > 0 ? "KØB" : "SALG"}</span>
            <span>{t.sym}</span>
            <em className={cls("v", t.pnl !== undefined && tone(t.pnl))}>{t.fail ? "FEJLEDE" : t.pnl !== undefined ? signedUsd(t.pnl) : usd(t.usd, 0)}</em>
          </li>
        ))}
      </ol>
    </section>
  );
}

type Act = ReturnType<typeof useRunner>;
export type Mode = "turbo" | "rolig";

function Controls({ v, act, mode, ignite }: { v: View; act: Act; mode: Mode; ignite: () => void }) {
  const [wipe, setWipe] = useState(false);
  const src = mode === "turbo" ? v.hyper : v;
  const used = mode === "turbo" ? v.turbo.some((l) => l.b.n > 0) : v.lines.some((l) => l.b.fills > 0);
  return (
    <>
      <div className="cr-bar">
        <span className={cls("cr-link", src.link)}>{src.link === "live" ? "LIVE" : src.link === "connecting" ? "FORBINDER" : "AFBRUDT"}</span>
        <span>{mode === "turbo" ? "Hyperliquid" : "Kraken"} · {src.rate} opdateringer/s</span>
        <span>{v.running ? "Robotterne kører" : "Pause"} · {ran(mode === "turbo" ? v.turboRan : v.ran)} i alt</span>
        {mode === "rolig" && v.candles !== "klar" && <span className={v.candles === "fejl" ? "cr-err" : undefined}>{v.candles === "fejl" ? `Historik: ${v.candleError}. Prøver igen.` : "Henter historik til TREND, UDBRUD og SPURT"}</span>}
      </div>
      <div className="bl-actions">
        <button type="button" className={cls("btn", !v.running && "bl-go")} onClick={() => (!v.running && mode === "turbo" ? ignite() : act.setRunning(!v.running))}>{v.running ? "PAUSE" : used ? "FORTSÆT" : "START ROBOTTERNE"}</button>
        {v.running && <button type="button" className="btn danger" onClick={act.sellAll}>STOP OG LUK ALT</button>}
        {used && !wipe && <button type="button" className="btn" onClick={() => setWipe(true)}>NULSTIL</button>}
        {wipe && (
          <>
            <button type="button" className="btn danger" onClick={() => { act.reset(mode === "turbo"); setWipe(false); }}>JA, START {mode === "turbo" ? "TURBO" : "DE ROLIGE"} FORFRA</button>
            <button type="button" className="btn" onClick={() => setWipe(false)}>FORTRYD</button>
          </>
        )}
      </div>
    </>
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
      <div className="bl-cells">
        <Cell k="ALLE FEM ROBOTTER" v={signedUsd(total)} s={`af ${usd(START_USD * BOTS.length, 0)} i legetøjspenge`} c={tone(total)} />
        <Cell k="SPIST AF OMKOSTNINGER" v={usd(cost)} s="gebyrer, spread og netværk" />
        <Cell k="HANDLER" v={String(fills)} s={v.ran > 60000 ? `${(fills / (v.ran / 60000)).toFixed(1)} i minuttet` : "køb og salg"} />
        <Cell k="BARE EJE SOL" v={v.sol === null ? "–" : pct(v.sol)} s="siden start, til sammenligning" />
      </div>
      <div className="cr-main">
        <div className="cr-bots">
          {BOTS.map((b) => <Bot key={b.id} b={b} l={v.lines.find((l) => l.id === b.id)!} rank={order.indexOf(b.id) + 1} lo={lo} hi={hi} />)}
        </div>
        <Stream tape={v.tape} />
      </div>
      <p className="bl-note">
        Uden gearing, som almindelige køb i Phantom. Hver ordre handles efter {REAL.delayMs / 1000} sekund til den kurs, der gælder da, gennem ordrebogen på Kraken. Gebyret er sat som hos Jupiter: 0,1 % pr. handel og 0,02 % for SOL. {Math.round(REAL.failPct * 100)} % af ordrerne fejler. Forsinkelse, fejl og netværksgebyr er antagelser. På Solana kan prisen være dårligere, især for memecoins. Skatten er et groft loft med op til 53 % af gevinster og cirka 26 % fradrag for tab, ikke rådgivning.
      </p>
    </>
  );
}

function Live({ v, act, mode, ignite }: { v: View; act: Act; mode: Mode; ignite: () => void }) {
  return (
    <>
      <Controls key={mode} v={v} act={act} mode={mode} ignite={ignite} />
      {mode === "turbo" ? <TurboPanel v={v} shots={act.shots} setGear={act.setGear} /> : <Calm v={v} />}
      <Coins coins={mode === "turbo" ? v.hyper.coins : v.coins} />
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
    <Shell name="CRYPTO" sub="PAPIRHANDEL · INGEN RIGTIGE PENGE" active="crypto">
      <section className="bl-head">
        <h1>{mode === "turbo" ? "Fuld indsats. Handler på sekunder." : "Fem robotter. Samme marked. Hvem overlever gebyrerne?"}</h1>
        <p>{mode === "turbo" ? "Fem robotter satser 90 % af kontoen med gearing, både op og ned, og reagerer på hver kursændring. Brænder en konto af, får robotten en ny." : `Hver robot får ${usd(START_USD, 0)} i legetøjspenge og handler på rigtige livekurser. Den ene kaster bare med en mønt. Kan de andre ikke slå den, er de ikke pengene værd.`}</p>
      </section>
      <Pick<Mode> label="Tempo" value={mode} options={[["turbo", "TURBO"], ["rolig", "ROLIG"]]} onChange={pick} />
      {!owner ? (
        <p className="bl-note">Siden er kun åben for ejeren af terminalen.</p>
      ) : act.other ? (
        <p className="bl-note">Robotterne kører allerede i et andet vindue. Luk det, så tager dette vindue over.</p>
      ) : act.view ? (
        <Live v={act.view} act={act} mode={mode} ignite={() => setBoom(true)} />
      ) : (
        <p className="bl-note">Forbinder til markedet…</p>
      )}
      {boom && act.view && <TurboIgnition gear={act.view.gear} onBoom={() => act.setRunning(true)} onDone={() => setBoom(false)} />}
      {owner && <TaxPanel />}
      {owner && <Wallet />}
      <p className="bl-note">Både TURBO og ROLIG kører, mens siden er åben. Kontiene gemmes kun i denne browser.</p>
    </Shell>
  );
}

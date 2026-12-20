"use client";

import { useState } from "react";
import { BOTS, REAL, START_USD, type BotInfo, type Line, type Tape } from "@/lib/crypto/paper";
import { cls, signedUsd, usd } from "@/lib/format";
import { Cell, Shell, useSize } from "../timeluck/bits";
import { useRunner, type CoinView, type View } from "./useRunner";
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

function Coins({ coins }: { coins: CoinView[] }) {
  return (
    <div className="cr-coins">
      {coins.map((c) => (
        <div key={c.sym}>
          <span>{c.sym}</span>
          <b className={cls(c.dir > 0 && "mv-up", c.dir < 0 && "mv-dn")}>{price(c.px)}</b>
          <i aria-hidden><u style={{ width: `${50 + 50 * c.press}%` }} /></i>
          <small>{c.px === null ? "venter" : `spread ${(c.spread * 1e4).toFixed(1)} bp`}</small>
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

function Live({ v, act }: { v: View; act: ReturnType<typeof useRunner> }) {
  const [wipe, setWipe] = useState(false);
  const total = v.lines.reduce((s, l) => s + l.net, 0);
  const cost = v.lines.reduce((s, l) => s + l.cost, 0);
  const fills = v.lines.reduce((s, l) => s + l.b.fills, 0);
  const order = [...v.lines].sort((a, b) => b.eq - a.eq).map((l) => l.id);
  const all = v.lines.flatMap((l) => [l.eq, ...l.b.curve.map((x) => x[1])]);
  // Alle robotter på samme skala, så kurverne kan sammenlignes direkte
  const lo = Math.min(START_USD - 2, ...all);
  const hi = Math.max(START_USD + 2, ...all);
  const open = v.lines.some((l) => Object.keys(l.b.pos).length > 0);
  return (
    <>
      <div className="cr-bar">
        <span className={cls("cr-link", v.link)}>{v.link === "live" ? "LIVE" : v.link === "connecting" ? "FORBINDER" : "AFBRUDT"}</span>
        <span>Kraken · {v.rate} opdateringer/s</span>
        <span>{v.running ? "Robotterne kører" : "Pause"} · {ran(v.ran)} i alt</span>
        {v.candles !== "klar" && <span className={v.candles === "fejl" ? "cr-err" : undefined}>{v.candles === "fejl" ? `Historik: ${v.candleError}. Prøver igen.` : "Henter historik til TREND, UDBRUD og SPURT"}</span>}
      </div>
      <div className="bl-actions">
        <button type="button" className={cls("btn", !v.running && "bl-go")} onClick={() => act.setRunning(!v.running)}>{v.running ? "PAUSE" : fills ? "FORTSÆT" : "START ROBOTTERNE"}</button>
        {open && <button type="button" className="btn danger" onClick={act.sellAll}>STOP OG SÆLG ALT</button>}
        {fills > 0 && !wipe && <button type="button" className="btn" onClick={() => setWipe(true)}>NULSTIL</button>}
        {wipe && (
          <>
            <button type="button" className="btn danger" onClick={() => { act.reset(); setWipe(false); }}>JA, START FORFRA</button>
            <button type="button" className="btn" onClick={() => setWipe(false)}>FORTRYD</button>
          </>
        )}
      </div>
      <div className="bl-cells">
        <Cell k="ALLE FEM ROBOTTER" v={signedUsd(total)} s={`af ${usd(START_USD * BOTS.length, 0)} i legetøjspenge`} c={tone(total)} />
        <Cell k="SPIST AF OMKOSTNINGER" v={usd(cost)} s="gebyrer, spread og netværk" />
        <Cell k="HANDLER" v={String(fills)} s={v.ran > 60000 ? `${(fills / (v.ran / 60000)).toFixed(1)} i minuttet` : "køb og salg"} />
        <Cell k="BARE EJE SOL" v={v.sol === null ? "–" : pct(v.sol)} s="siden start, til sammenligning" />
      </div>
      <Coins coins={v.coins} />
      <div className="cr-main">
        <div className="cr-bots">
          {BOTS.map((b) => <Bot key={b.id} b={b} l={v.lines.find((l) => l.id === b.id)!} rank={order.indexOf(b.id) + 1} lo={lo} hi={hi} />)}
        </div>
        <Stream tape={v.tape} />
      </div>
    </>
  );
}

export default function CryptoTerminal({ owner }: { owner: boolean }) {
  const act = useRunner(owner);
  return (
    <Shell name="CRYPTO" sub="PAPIRHANDEL · INGEN RIGTIGE PENGE" active="crypto">
      <section className="bl-head">
        <h1>Fem robotter. Samme marked. Hvem overlever gebyrerne?</h1>
        <p>Hver robot får {usd(START_USD, 0)} i legetøjspenge og handler på rigtige livekurser. Den ene kaster bare med en mønt. Kan de andre ikke slå den, er de ikke pengene værd.</p>
      </section>
      {!owner ? (
        <p className="bl-note">Siden er kun åben for ejeren af terminalen.</p>
      ) : act.other ? (
        <p className="bl-note">Robotterne kører allerede i et andet vindue. Luk det, så tager dette vindue over.</p>
      ) : act.view ? (
        <Live v={act.view} act={act} />
      ) : (
        <p className="bl-note">Forbinder til markedet…</p>
      )}
      {owner && <Wallet />}
      <p className="bl-note">
        Robotterne kører kun, mens siden er åben, og kontoen gemmes kun i denne browser. Hver ordre handles efter {REAL.delayMs / 1000} sekund til den kurs, der gælder da, gennem ordrebogen på Kraken. Gebyret er sat som hos Jupiter: 0,1 % pr. handel og 0,02 % for SOL. {Math.round(REAL.failPct * 100)} % af ordrerne fejler. Forsinkelse, fejl og netværksgebyr er antagelser. På Solana kan prisen være dårligere, især for memecoins. Phantoms egen byttefunktion koster 0,85 % pr. handel og ville være langt dyrere. Skatten er et groft loft med op til 53 % af gevinster og cirka 26 % fradrag for tab, ikke rådgivning.
      </p>
    </Shell>
  );
}

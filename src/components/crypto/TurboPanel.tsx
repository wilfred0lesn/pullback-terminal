"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { GEARS, TURBO, TURBOS, type Gear, type Shot, type TLine, type TurboInfo } from "@/lib/crypto/turbo";
import { scale } from "@/lib/drawing";
import { cls, num, px, signed, signedUsd, tone, usd } from "@/lib/format";
import { Drawing, Hatch, Line } from "../drawing";
import { Area, Pick, still, Tal } from "../timeluck/bits";
import { Mini, Rules } from "./bits";
import type { View } from "./useRunner";

const SPAN = 45000;
const bp = (x: number | null) => (x === null ? "–" : `${signed(x, 1)} bp`);

/** Hver bjælke er en handel: den vokser, mens den er åben, og bliver fyldt eller skraveret efter resultatet, når den lukker */
function Radar({ shots }: { shots: () => Shot[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const css = getComputedStyle(c);
    const [white, dim, line, edge, bg] = ["--white", "--dim", "--line", "--line-2", "--bg"].map((n) => css.getPropertyValue(n).trim());
    const slow = still();
    let raf = 0;
    let last = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (slow && ts - last < 1000) return;
      last = ts;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.font = `12px ${css.fontFamily}`;
      g.textBaseline = "middle";
      const now = Date.now();
      const left = 92;
      const right = w - 14;
      const row = h / TURBOS.length;
      const bar = (row - 14) / 3;
      const X = (t: number) => right - ((now - t) / SPAN) * (right - left);
      g.strokeStyle = line;
      g.lineWidth = 1;
      for (let s = Math.ceil((now - SPAN) / 5000) * 5000; s <= now; s += 5000) {
        g.beginPath();
        if (X(s) < left) continue;
        g.moveTo(Math.round(X(s)) + 0.5, 0);
        g.lineTo(Math.round(X(s)) + 0.5, h);
        g.stroke();
      }
      TURBOS.forEach((b, i) => {
        g.fillStyle = white;
        g.fillText(b.name, 14, row * (i + 0.5));
        g.fillStyle = line;
        if (i) g.fillRect(0, row * i, w, 1);
      });
      for (const s of shots()) {
        const end = s.t1 ?? now;
        if (end < now - SPAN) continue;
        const x0 = Math.max(left, X(s.t0));
        const x1 = Math.max(x0 + 2, X(end) - 1);
        const y = row * TURBOS.findIndex((b) => b.id === s.bot) + 7 + s.lane * bar;
        const open = s.t1 === null;
        const [bw, bh] = [x1 - x0, bar - 2];
        // Åben: hvid, fyldt når den satser på op, tom når den satser på ned. Lukket: grå ved gevinst, skraveret ved tab.
        g.fillStyle = open ? (s.side > 0 ? white : bg) : s.pnl > 0 ? dim : bg;
        g.fillRect(x0, y, bw, bh);
        if (!open && s.pnl <= 0) {
          g.save();
          g.beginPath();
          g.rect(x0, y, bw, bh);
          g.clip();
          g.strokeStyle = dim;
          g.beginPath();
          // Skråstregerne følger tiden, så de ikke flimrer, når bjælken glider
          for (let x = x0 - bh; x < x1; x += 5) {
            g.moveTo(x, y + bh);
            g.lineTo(x + bh, y);
          }
          g.stroke();
          g.restore();
        }
        g.strokeStyle = open ? white : dim;
        g.strokeRect(x0 + 0.5, y + 0.5, Math.max(1, bw - 1), bh - 1);
        const label = `${s.side > 0 ? "▲" : "▼"} ${s.sym}${open ? "" : ` ${signed(s.pnl, 0)}`}`;
        const tw = g.measureText(label).width;
        if (bar >= 13 && bw > tw + 10) {
          const dark = open ? s.side > 0 : s.pnl > 0;
          if (!dark) {
            g.fillStyle = bg;
            g.fillRect(x0 + 3, y + 1, tw + 4, bh - 2);
          }
          g.fillStyle = dark ? bg : white;
          g.fillText(label, x0 + 5, y + bh / 2 + 0.5);
        }
      }
      g.fillStyle = edge;
      g.fillRect(left, 0, 1, h);
      g.fillStyle = white;
      g.fillRect(right, 0, 1, h);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shots]);
  return (
    <canvas className="ct-radar" ref={ref} role="img" aria-label="Trades in the last 45 seconds for each robot. The numbers are in the table below." />
  );
}

function verdict(b: TurboInfo, l: TLine): string {
  if (b.id === "terning") return "Yardstick for pure luck";
  if (l.b.n < 300) return `${l.b.n} of 300 trades before a verdict`;
  if ((l.net ?? 0) > 0) return (l.t ?? 0) >= 2.33 ? "Promising, not proven" : "Could be luck";
  return (l.gross ?? 0) > 0 ? "Slightly right, but the fee is larger" : "No better than chance";
}

/** Det, robotten rammer, mod det, handlen koster. Samme skala for alle, så rækkerne kan sammenlignes. */
function Edge({ l, lo, hi }: { l: TLine; lo: number; hi: number }) {
  return (
    <Drawing height={26} label={`Earns ${bp(l.gross)} per trade before costs, costs ${l.cost === null ? "–" : `${px(l.cost, 1)} bp`}`}>
      {({ w }) => {
        const X = scale(lo, hi, 4, w - 4);
        const g = l.gross ?? 0;
        return (
          <>
            <Line x1={X(0)} x2={X(0)} y1={0} y2={26} kind="centre" />
            {g > 0 && <rect className="dw-gain" x={X(0)} y={7} width={X(g) - X(0)} height={12} />}
            {g < 0 && <Hatch x={X(g)} y={7} w={X(0) - X(g)} h={12} gap={4} strong outline />}
            {l.cost !== null && <Line x1={X(l.cost)} x2={X(l.cost)} y1={3} y2={23} kind="trade" />}
          </>
        );
      }}
    </Drawing>
  );
}

export function TurboPanel({ v, shots, setGear, coins }: { v: View; shots: () => Shot[]; setGear: (g: Gear) => void; coins: ReactNode }) {
  const sum = (f: (l: TLine) => number) => v.turbo.reduce((s, l) => s + f(l), 0);
  const n = sum((l) => l.b.n);
  const pnl = sum((l) => l.b.pnl);
  const at = TURBO.start * TURBO.stake * TURBO.slots * v.gear;
  const bps = v.turbo.flatMap((l) => [l.gross ?? 0, l.cost ?? 0]);
  const [lo, hi] = [Math.min(0, ...bps), Math.max(1, ...bps)];
  const top = Math.max(TURBO.start * 1.1, ...v.turbo.flatMap((l) => l.b.curve));
  return (
    <>
      <div className="grid">
        <div className="col-12 tal-row ct-sum">
          <Tal k="Total result" v={signedUsd(pnl, 0)} s="all five, incl. burned accounts" />
          <Tal k="Trades" v={num(n, 0)} s={v.turboRan > 20000 ? `${px(n / (v.turboRan / 60000), 0)} a minute` : "opened and closed"} />
          <Tal k="Turnover" v={usd(sum((l) => l.b.volume), 0)} s={`up to ${usd(at, 0)} in play per robot`} />
          <Tal k="Paid in costs" v={usd(sum((l) => l.b.cost), 0)} s={`${sum((l) => l.b.busts)} accounts burned out`} />
          <div className="tal">
            <Pick<Gear> label="Leverage" value={v.gear} options={GEARS.map((g) => [g, `${g}x`])} onChange={setGear} />
          </div>
        </div>
        <Area title="Trades live" aside="Last 45 seconds, now is at the right" className="col-12" flush>
          <Radar shots={shots} />
          <ul className="ct-key">
            <li><i className="is-up" />Open, betting on up</li>
            <li><i className="is-down" />Open, betting on down</li>
            <li><i className="is-gain" />Closed with a profit</li>
            <li><i className="is-loss" />Closed with a loss</li>
          </ul>
        </Area>
        <Area title="The robots" aside="The bar is what a trade earns before costs. The thick line is what it costs. 1 bp is 0.01%." className="col-12 ct-list" flush>
          <table className="tbl static ct-bots">
            <thead>
              <tr>
                <th>Robot</th>
                <th className="l">Account</th>
                <th>Now</th>
                <th>Earns</th>
                <th className="l">Per trade</th>
                <th>Costs</th>
                <th>Trades / won</th>
                <th>Total result</th>
                <th>Burned out / liquidated</th>
                <th className="l">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {TURBOS.map((b) => {
                const l = v.turbo.find((x) => x.id === b.id)!;
                return (
                  <tr key={b.id}>
                    <td data-k="Robot"><b className="white">{b.name}</b></td>
                    <td className="l ct-mini"><Mini values={l.b.curve} base={TURBO.start} lo={0} hi={top} label={`The account now: ${usd(l.eq, 0)}`} /></td>
                    <td data-k="Account now"><b className={tone(l.eq - TURBO.start)}>{usd(l.eq, 0)}</b></td>
                    <td data-k="Earns per trade">{bp(l.gross)}</td>
                    <td className="l ct-edge"><Edge l={l} lo={lo} hi={hi} /></td>
                    <td data-k="Costs per trade">{l.cost === null ? "–" : `${px(l.cost, 1)} bp`}</td>
                    <td data-k="Trades / won">{num(l.b.n, 0)} / {l.b.n ? `${Math.round((100 * l.b.wins) / l.b.n)}%` : "–"}</td>
                    <td data-k="Total result"><b className={tone(l.b.pnl)}>{signedUsd(l.b.pnl, 0)}</b></td>
                    <td data-k="Burned out / liquidated" className={cls(l.b.busts + l.b.liqs > 0 && "white")}>{l.b.busts} / {l.b.liqs}</td>
                    <td className="l ct-say" data-k="Verdict">{verdict(b, l)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Rules items={TURBOS.map((b) => ({ name: b.name, rule: b.rule }))} />
        </Area>
        {coins}
      </div>
      <p className="note foot">
        A robot only makes money when it earns more than the trade costs. 1 bp is 0.01% of the amount traded, and the two numbers do not depend on the leverage. Leverage only makes swings and fees larger. The cost is set as for leveraged trading in Phantom: 0.095% per side plus the real spread on Hyperliquid, the exchange behind Phantom&apos;s perps. The coins are BTC, ETH and SOL plus those that have moved most in the last 24 hours. Each coin has the exchange&apos;s own cap on leverage. Each order is filled {TURBO.delayMs} milliseconds after the decision, which is an assumption. Interest on leverage and tax are not included.
      </p>
    </>
  );
}

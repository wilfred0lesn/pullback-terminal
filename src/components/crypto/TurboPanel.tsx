"use client";

import { useEffect, useRef } from "react";
import { GEARS, TURBO, TURBOS, type Gear, type Shot, type TLine, type TurboInfo } from "@/lib/crypto/turbo";
import { cls, signedUsd, usd } from "@/lib/format";
import { Cell, Pick, still, useSize } from "../timeluck/bits";
import type { View } from "./useRunner";

const SPAN = 45000;
const bp = (x: number | null) => (x === null ? "–" : `${x < 0 ? "−" : "+"}${Math.abs(x).toFixed(1)} bp`);
const tone = (x: number) => (Math.abs(x) < 0.005 ? undefined : x > 0 ? "tl-pass" : "tl-dead");

/** Hver bjælke er en handel: den vokser, mens den er åben, og får farve efter resultatet, når den lukker */
function Radar({ shots }: { shots: () => Shot[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const css = getComputedStyle(c);
    const col = (n: string) => css.getPropertyValue(n).trim();
    const [ink, mute, live, bad, line, amber, ice, off] = ["--ob-ink", "--ob-mute", "--ob-live", "--ob-bad", "--ob-line", "--ob-amber", "--ob-ice", "--ob-off"].map(col);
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
      g.font = `10px ${css.fontFamily}`;
      g.textBaseline = "middle";
      const now = Date.now();
      const left = 78;
      const right = w - 12;
      const row = h / TURBOS.length;
      const bar = (row - 14) / 3;
      const X = (t: number) => right - ((now - t) / SPAN) * (right - left);
      g.strokeStyle = line;
      g.lineWidth = 1;
      for (let s = Math.ceil((now - SPAN) / 5000) * 5000; s <= now; s += 5000) {
        g.beginPath();
        g.moveTo(X(s), 0);
        g.lineTo(X(s), h);
        g.stroke();
      }
      TURBOS.forEach((b, i) => {
        g.fillStyle = ink;
        g.fillText(b.name, 10, row * (i + 0.5));
        g.fillStyle = off;
        if (i) g.fillRect(0, row * i, w, 1);
      });
      for (const s of shots()) {
        const end = s.t1 ?? now;
        if (end < now - SPAN) continue;
        const x0 = Math.max(left, X(s.t0));
        const x1 = Math.max(x0 + 2, X(end) - 1);
        const y = row * TURBOS.findIndex((b) => b.id === s.bot) + 7 + s.lane * bar;
        const fresh = s.t1 !== null && now - s.t1 < 400;
        g.fillStyle = s.t1 === null ? (s.side > 0 ? amber : ice) : fresh ? ink : s.pnl > 0 ? live : bad;
        g.globalAlpha = s.t1 === null || fresh ? 1 : 0.35 + 0.5 * (1 - (now - end) / SPAN);
        g.fillRect(x0, y, x1 - x0, bar - 2);
        g.globalAlpha = 1;
        const label = `${s.side > 0 ? "↑" : "↓"}${s.sym}${s.t1 === null ? "" : ` ${s.pnl < 0 ? "−" : "+"}${Math.abs(s.pnl).toFixed(0)}`}`;
        if (bar >= 13 && x1 - x0 > g.measureText(label).width + 8) {
          g.fillStyle = "#000";
          g.fillText(label, x0 + 4, y + (bar - 2) / 2 + 0.5);
        }
      }
      g.fillStyle = mute;
      g.fillRect(right, 0, 1, h);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shots]);
  return (
    <div className="cr-radar">
      <canvas ref={ref} role="img" aria-label="Handler de seneste 45 sekunder for hver robot. Tallene står i kortene nedenfor." />
    </div>
  );
}

function Line({ l }: { l: TLine }) {
  const [ref, w, h] = useSize();
  const c = l.b.curve;
  const hi = Math.max(TURBO.start * 1.1, ...c);
  const Y = (v: number) => 3 + (1 - v / hi) * (h - 6);
  return (
    <div className="cr-curve" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Kontoen nu: ${usd(l.eq, 0)}`}>
          <line x1={0} x2={w} y1={Y(TURBO.start)} y2={Y(TURBO.start)} />
          <path d={c.map((v, i) => `${i ? "L" : "M"}${((i / Math.max(1, c.length - 1)) * w).toFixed(1)},${Y(v).toFixed(1)}`).join("")} />
        </svg>
      )}
    </div>
  );
}

function verdict(b: TurboInfo, l: TLine): string {
  if (b.id === "terning") return "Målestok for rent held";
  if (l.b.n < 300) return `${l.b.n} af 300 handler før dom`;
  if ((l.net ?? 0) > 0) return (l.t ?? 0) >= 2.33 ? "Lovende, ikke bevist" : "Kan være held";
  return (l.gross ?? 0) > 0 ? "Rammer lidt rigtigt, men gebyret er større" : "Rammer ikke bedre end tilfældigt";
}

function Card({ b, l }: { b: TurboInfo; l: TLine }) {
  const top = Math.max(l.cost ?? 0, Math.abs(l.gross ?? 0), 1);
  return (
    <section className="cr-bot" aria-label={b.name}>
      <header>
        <b>{b.name}</b>
        <em className={cls("v", tone(l.eq - TURBO.start))}>{usd(l.eq, 0)}</em>
      </header>
      <Line l={l} />
      <div className="cr-edge">
        <div><span>Rammer pr. handel</span><b>{bp(l.gross)}</b></div>
        <i><u style={{ width: `${(100 * Math.abs(l.gross ?? 0)) / top}%`, background: (l.gross ?? 0) > 0 ? "var(--ob-live)" : "var(--ob-bad)" }} /></i>
        <div><span>Koster pr. handel</span><b>{l.cost === null ? "–" : `${l.cost.toFixed(1)} bp`}</b></div>
        <i><u style={{ width: `${(100 * (l.cost ?? 0)) / top}%`, background: "var(--ob-slate)" }} /></i>
      </div>
      <dl>
        <div><dt>Handler · vundet</dt><dd>{l.b.n} · {l.b.n ? `${Math.round((100 * l.b.wins) / l.b.n)} %` : "–"}</dd></div>
        <div><dt>Samlet resultat</dt><dd className={cls("v", tone(l.b.pnl))}>{signedUsd(l.b.pnl, 0)}</dd></div>
        <div><dt>Brændt af · tvangslukket</dt><dd className={cls(l.b.busts + l.b.liqs > 0 && "cr-burn")}>{l.b.busts} · {l.b.liqs}</dd></div>
      </dl>
      <p className="cr-verdict">{verdict(b, l)}</p>
      <details>
        <summary>Sådan handler den</summary>
        <p>{b.rule}</p>
      </details>
    </section>
  );
}

export function TurboPanel({ v, shots, setGear }: { v: View; shots: () => Shot[]; setGear: (g: Gear) => void }) {
  const sum = (f: (l: TLine) => number) => v.turbo.reduce((s, l) => s + f(l), 0);
  const n = sum((l) => l.b.n);
  const pnl = sum((l) => l.b.pnl);
  const at = TURBO.start * TURBO.stake * TURBO.slots * v.gear;
  return (
    <>
      <Pick<Gear> label="Gearing" value={v.gear} options={GEARS.map((g) => [g, `${g}X`])} onChange={setGear} />
      <div className="bl-cells">
        <Cell k="SAMLET RESULTAT" v={signedUsd(pnl, 0)} s="alle fem, inkl. brændte konti" c={tone(pnl)} />
        <Cell k="HANDLER" v={String(n)} s={v.turboRan > 20000 ? `${(n / (v.turboRan / 60000)).toFixed(0)} i minuttet` : "åbnet og lukket"} />
        <Cell k="OMSAT" v={usd(sum((l) => l.b.volume), 0)} s={`op til ${usd(at, 0)} i spil pr. robot`} />
        <Cell k="BETALT I OMKOSTNINGER" v={usd(sum((l) => l.b.cost), 0)} s={`${sum((l) => l.b.busts)} konti brændt af`} />
      </div>
      <Radar shots={shots} />
      <div className="cr-legend">
        <span><i style={{ background: "var(--ob-amber)" }} />Åben, satser på op ↑</span>
        <span><i style={{ background: "var(--ob-ice)" }} />Åben, satser på ned ↓</span>
        <span><i style={{ background: "var(--ob-live)" }} />Lukket med gevinst</span>
        <span><i style={{ background: "var(--ob-bad)" }} />Lukket med tab</span>
        <span>Seneste 45 sekunder, nu er til højre</span>
      </div>
      <div className="cr-tbots">
        {TURBOS.map((b) => <Card key={b.id} b={b} l={v.turbo.find((l) => l.id === b.id)!} />)}
      </div>
      <p className="bl-note">
        En robot tjener først, når den rammer mere, end handlen koster. 1 bp er 0,01 % af det handlede beløb, og de to tal afhænger ikke af gearingen. Gearing gør kun udsving og gebyrer større. Omkostningen er sat som ved gearet handel i Phantom: 0,095 % pr. side plus det rigtige spread på Hyperliquid, børsen bag Phantoms perps. Mønterne er BTC, ETH og SOL plus dem, der har rykket sig mest det seneste døgn. Hver mønt har børsens eget loft over gearing. Hver ordre handles {TURBO.delayMs} millisekunder efter beslutningen, hvilket er en antagelse. Renter på gearing og skat er ikke regnet med.
      </p>
    </>
  );
}

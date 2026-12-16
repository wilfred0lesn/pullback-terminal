// Signalmotor + backtest. Direkte port af f_engine() i "FTMO-QS Scanner" (Pine v6):
// samme rækkefølge af trin pr. bar, samme fyldningsantagelser, samme R-regnskab.

import type { EngineParams } from "../config";
import { atr, sma, stdevPop, tanhClamped } from "./indicators";

export interface Bar {
  /** Handelsdag (New York 17:00-close), YYYY-MM-DD */
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
}

export type ExitReason = "stop" | "mean" | "time";

export interface Trade {
  sym: string;
  side: 1 | -1;
  signalDate: string;
  entryDate: string;
  entryPx: number;
  stop: number;
  dist: number;
  exitDate: string;
  exitPx: number;
  reason: ExitReason;
  /** R-multipel efter omkostninger */
  r: number;
  /** Antal dagsbars i handlen (fyldningsbar til og med exit-bar) */
  bars: number;
  /** Tæller i statistikken (fyldt efter btStart) */
  counted: boolean;
}

export interface EngineStats {
  n: number;
  wins: number;
  sumR: number;
  grossWin: number;
  grossLoss: number;
}

/** sig: 1 = køb, -1 = sælg, 2 = luk long, -2 = luk short, 0 = intet */
export type Sig = 0 | 1 | -1 | 2 | -2;

export interface EngineState {
  /** Sidste bars signal */
  sig: Sig;
  /** Modelposition efter sidste bar: 1 long, -1 short, 0 flad */
  pos: number;
  /** Stop for modelpositionen */
  stop: number;
  /** Stopafstand (stopAtr × ATR ved signalet) */
  dist: number;
  /** Bar-indeks hvor entry fyldes (kan være n = næste, endnu ikke eksisterende bar) */
  fill: number;
  /** Faktisk entrykurs (åbning på fyldningsbaren), NaN hvis endnu ikke fyldt */
  entryPx: number;
  /** Dato for entry-signalet */
  signalDate: string | null;
  /** Bars i handlen til og med sidste bar (0 hvis ikke fyldt endnu) */
  barsIn: number;
  /** Exit-signal på sidste bar som fyldes på næste åbning (retning af den lukkede position) */
  pendingExit: number;
  pendingReason: ExitReason | null;
  /** Blev modelpositionen stoppet ud på sidste bar */
  stoppedOut: boolean;
}

export interface EngineResult {
  sym: string;
  n: number;
  /** TSMOM-score pr. bar (dagens egen) */
  score: Float64Array;
  /** Regime brugt på baren = forrige bars score */
  regime: Float64Array;
  atr: Float64Array;
  mean: Float64Array;
  exitMa: Float64Array;
  z: Float64Array;
  sig: Int8Array;
  pos: Int8Array;
  stop: Float64Array;
  trades: Trade[];
  stats: EngineStats;
  state: EngineState;
}

export function runEngine(sym: string, bars: Bar[], pip: number, p: EngineParams): EngineResult {
  const n = bars.length;
  const o = new Float64Array(n);
  const h = new Float64Array(n);
  const l = new Float64Array(n);
  const c = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    o[i] = bars[i].o;
    h[i] = bars[i].h;
    l[i] = bars[i].l;
    c[i] = bars[i].c;
  }

  // ── Indikatorer ──────────────────────────────────────────────────────────
  const ret = new Float64Array(n).fill(NaN);
  for (let i = 1; i < n; i++) ret[i] = Math.log(c[i] / c[i - 1]);
  const vol = stdevPop(ret, p.volLen);
  const score = new Float64Array(n).fill(NaN);
  const sq1 = Math.sqrt(p.lb1);
  const sq2 = Math.sqrt(p.lb2);
  const sq3 = Math.sqrt(p.lb3);
  for (let i = 0; i < n; i++) {
    if (i < p.lb1 || i < p.lb2 || i < p.lb3 || Number.isNaN(vol[i])) continue;
    const t1 = tanhClamped(Math.log(c[i] / c[i - p.lb1]) / (vol[i] * sq1));
    const t2 = tanhClamped(Math.log(c[i] / c[i - p.lb2]) / (vol[i] * sq2));
    const t3 = tanhClamped(Math.log(c[i] / c[i - p.lb3]) / (vol[i] * sq3));
    score[i] = (t1 + t2 + t3) / 3;
  }
  const regime = new Float64Array(n).fill(NaN);
  for (let i = 1; i < n; i++) regime[i] = score[i - 1];
  const a = atr(h, l, c, p.atrLen);
  const mean = sma(c, p.meanLen);
  const exitMa = sma(c, p.exitLen);
  const z = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) z[i] = (c[i] - mean[i]) / a[i];

  // ── Realisme (valgfri; 0 = identisk med Pine-scriptet) ──────────────────
  const swapPx = (p.swapPipsPerNight ?? 0) * pip;
  const slipPx = (p.stopSlipPips ?? 0) * pip;
  /** Swap-nætter for en position åben fra åbningen af bar `from` til før bar `to` (onsdag = 3). */
  const nights = (from: number, to: number) => {
    if (swapPx === 0) return 0;
    let n = 0;
    for (let k = from; k < to; k++) {
      const [yy, mm, dd] = bars[k].d.split("-").map(Number);
      n += new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay() === 3 ? 3 : 1;
    }
    return n;
  };

  // ── Tilstandsmaskine (identisk trin-rækkefølge med Pine) ─────────────────
  const cost = p.costPips * pip;
  const sigArr = new Int8Array(n);
  const posArr = new Int8Array(n);
  const stopArr = new Float64Array(n).fill(NaN);
  const trades: Trade[] = [];
  const stats: EngineStats = { n: 0, wins: 0, sumR: 0, grossWin: 0, grossLoss: 0 };

  let pos = 0;
  let fill = 0;
  let stp = NaN;
  let dist = NaN;
  let entPx = NaN;
  let cnt = false;
  let pendX = 0;
  let pendReason: ExitReason | null = null;
  let pendSigIdx = -1;
  let signalIdx = -1;
  let entryStop = NaN;
  let stoppedLast = false;

  const book = (
    side: number,
    exitIdx: number,
    lastBarIdx: number,
    exitPx: number,
    reason: ExitReason,
    r: number,
  ) => {
    trades.push({
      sym,
      side: side > 0 ? 1 : -1,
      signalDate: bars[signalIdx]?.d ?? "",
      entryDate: bars[fill]?.d ?? "",
      entryPx: entPx,
      stop: entryStop,
      dist,
      exitDate: bars[exitIdx].d,
      exitPx,
      reason,
      r,
      bars: lastBarIdx - fill + 1,
      counted: cnt,
    });
    if (cnt) {
      stats.n += 1;
      stats.sumR += r;
      if (r > 0) {
        stats.wins += 1;
        stats.grossWin += r;
      } else {
        stats.grossLoss -= r;
      }
    }
  };

  for (let i = 0; i < n; i++) {
    let sig: Sig = 0;
    let exited = false;
    stoppedLast = false;

    // 1) Exit fra i går fyldes på dagens åbning
    if (pendX !== 0) {
      const r = ((o[i] - entPx) * pendX - 2 * cost - swapPx * nights(fill, i)) / dist;
      book(pendX, i, pendSigIdx, o[i], pendReason ?? "mean", r);
      pendX = 0;
      pendReason = null;
    }

    // 2) Entry fra i går fyldes på dagens åbning
    if (pos !== 0 && i === fill) {
      entPx = o[i];
      cnt = bars[i].d >= p.btStart;
    }

    // 3) Stop intradag, ellers exit-signal ved close
    if (pos !== 0 && i >= fill) {
      const hit = pos > 0 ? l[i] <= stp : h[i] >= stp;
      if (hit) {
        const px = pos > 0 ? Math.min(o[i], stp) - slipPx : Math.max(o[i], stp) + slipPx;
        const r = ((px - entPx) * pos - 2 * cost - swapPx * nights(fill, i)) / dist;
        book(pos, i, i, px, "stop", r);
        pos = 0;
        stoppedLast = true;
      } else {
        const mX = pos > 0 ? c[i] > exitMa[i] : c[i] < exitMa[i];
        const tX = i - fill >= p.maxBars;
        if (mX || tX) {
          sig = pos > 0 ? 2 : -2;
          exited = true;
          pendX = pos;
          pendReason = mX ? "mean" : "time";
          pendSigIdx = i;
          pos = 0;
        }
      }
    }

    // 4) Nye signaler ved close
    if (pos === 0 && !exited) {
      const reg = regime[i];
      const zz = z[i];
      const up = !Number.isNaN(reg) && reg > p.regimeThr;
      const dn = !Number.isNaN(reg) && reg < -p.regimeThr;
      const longSig = up && !Number.isNaN(zz) && zz < -p.zIn;
      const shortSig = dn && !Number.isNaN(zz) && zz > p.zIn;
      if (longSig) {
        pos = 1;
        fill = i + 1;
        dist = p.stopAtr * a[i];
        stp = c[i] - dist;
        entryStop = stp;
        signalIdx = i;
        entPx = NaN;
        sig = 1;
      } else if (shortSig) {
        pos = -1;
        fill = i + 1;
        dist = p.stopAtr * a[i];
        stp = c[i] + dist;
        entryStop = stp;
        signalIdx = i;
        entPx = NaN;
        sig = -1;
      }
    }

    sigArr[i] = sig;
    posArr[i] = pos;
    stopArr[i] = pos !== 0 ? stp : NaN;
  }

  const last = n - 1;
  const state: EngineState = {
    sig: (n > 0 ? sigArr[last] : 0) as Sig,
    pos,
    stop: pos !== 0 ? stp : NaN,
    dist: pos !== 0 || pendX !== 0 ? dist : NaN,
    fill,
    entryPx: pos !== 0 && last >= fill ? entPx : pendX !== 0 ? entPx : NaN,
    signalDate: (pos !== 0 || pendX !== 0) && signalIdx >= 0 ? bars[signalIdx].d : null,
    barsIn: pos !== 0 && last >= fill ? last - fill + 1 : 0,
    pendingExit: pendX,
    pendingReason: pendReason,
    stoppedOut: stoppedLast,
  };

  return {
    sym,
    n,
    score,
    regime,
    atr: a,
    mean,
    exitMa,
    z,
    sig: sigArr,
    pos: posArr,
    stop: stopArr,
    trades,
    stats,
    state,
  };
}

/**
 * Kurs som NÆSTE bars close skal under/over for at udløse et signal
 * (ATR holdt konstant), og kursen en åben position skal krydse for exit.
 */
export function nextBarTriggers(bars: Bar[], res: EngineResult, p: EngineParams) {
  const n = bars.length;
  const last = n - 1;
  if (n < p.meanLen || Number.isNaN(res.atr[last])) {
    return { longTrig: NaN, shortTrig: NaN, exitTrig: NaN, nextRegime: NaN };
  }
  let sumPrev = 0;
  for (let i = n - (p.meanLen - 1); i < n; i++) sumPrev += bars[i].c;
  const denom = 1 - 1 / p.meanLen;
  const longTrig = (sumPrev / p.meanLen - p.zIn * res.atr[last]) / denom;
  const shortTrig = (sumPrev / p.meanLen + p.zIn * res.atr[last]) / denom;
  let sumExit = 0;
  for (let i = n - (p.exitLen - 1); i < n; i++) sumExit += bars[i].c;
  // close > (sumExit + close) / exitLen  ⇔  close > sumExit / (exitLen − 1)
  const exitTrig = sumExit / (p.exitLen - 1);
  // Regime på næste bar = dagens score (kendt ved close)
  const nextRegime = res.score[last];
  return { longTrig, shortTrig, exitTrig, nextRegime };
}

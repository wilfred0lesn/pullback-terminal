// Round 4 · C1 with execution lag (protocol strategies.common.c1Lagged) and the "C1 som i dag" control
// (runEngine fills at the next open), both re-costed with the round-4 cost model. C1's rules/params are unchanged.
import { DEFAULT_PARAMS, type EngineParams } from "../../config";
import { runEngine, type EngineResult } from "../engine";
import { nightsAfter, pipOf, swapPerNight, type CostModel } from "./costs";
import { atrPrev, type DBar } from "./data";

export interface C1Trade {
  sym: string;
  side: 1 | -1;
  sigIdx: number;
  entryIdx: number;
  exitIdx: number;
  entryPx: number;
  exitPx: number;
  stop: number;
  /** |entry − stop| (actual risk) */
  dist: number;
  reason: "stop" | "mean" | "time";
  /** R after costs and swap */
  r: number;
  /** true when the entry was filled at the bar's OPEN (control), false when at the close (lagged) */
  openFill: boolean;
}

/** Stop fill with gap and extreme-bar rules (protocol costs.gapAndExtremeStops). */
export function stopFill(bars: DBar[], k: number, side: number, stop: number, slip: number): number {
  const b = bars[k];
  if (side > 0 ? b.o <= stop : b.o >= stop) return b.o - side * slip;
  const a = atrPrev(bars, k);
  if (Number.isFinite(a) && b.h - b.l > 6 * a) {
    const extreme = side > 0 ? b.l : b.h;
    return (stop + extreme) / 2 - side * slip;
  }
  return stop - side * slip;
}

function finishR(cm: CostModel, sym: string, bars: DBar[], t: Omit<C1Trade, "r">): C1Trade {
  const pip = pipOf(sym);
  const cost = (cm.costPips[sym] ?? NaN) * pip;
  let swap = 0;
  for (let k = t.entryIdx; k < t.exitIdx; k++) swap += swapPerNight(cm, sym, t.side, bars[k].c, bars[k].d) * nightsAfter(bars[k].d);
  const r = ((t.exitPx - t.entryPx) * t.side - 2 * cost + swap) / t.dist;
  return { ...t, r };
}

function params(cm: CostModel, sym: string, p: EngineParams = DEFAULT_PARAMS): EngineParams {
  return { ...p, costPips: cm.costPips[sym] ?? NaN, swapPipsPerNight: 0, stopSlipPips: cm.stopSlipPips, btStart: "1900-01-01" };
}

/**
 * C1 with execution lag: signal at close i → entry at close i+1; exit signal at close k → exit at close k+1.
 * `entryOverride` (random-entry benchmark) replaces C1's entry signal on eligible flat bars; `stats.flat` counts them.
 */
export function c1Lagged(sym: string, bars: DBar[], cm: CostModel, p: EngineParams = DEFAULT_PARAMS, entryOverride?: (i: number) => 0 | 1 | -1, stats?: { flat: number }, pre?: EngineResult): C1Trade[] {
  const res = pre ?? runEngine(sym, bars, pipOf(sym), params(cm, sym, p));
  const slip = cm.stopSlipPips * pipOf(sym);
  const out: C1Trade[] = [];
  let pend: { side: 1 | -1; stop: number; sigIdx: number } | null = null;
  let open: { side: 1 | -1; stop: number; sigIdx: number; entryIdx: number; entryPx: number; dist: number } | null = null;
  let pendExit: "mean" | "time" | null = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    let exitSignalBar = false;
    if (open && i > open.entryIdx) {
      const hit = open.side > 0 ? b.l <= open.stop : b.h >= open.stop;
      if (hit) {
        const px = stopFill(bars, i, open.side, open.stop, slip);
        out.push(finishR(cm, sym, bars, { sym, side: open.side, sigIdx: open.sigIdx, entryIdx: open.entryIdx, exitIdx: i, entryPx: open.entryPx, exitPx: px, stop: open.stop, dist: open.dist, reason: "stop", openFill: false }));
        open = null;
        pendExit = null;
      } else if (pendExit) {
        out.push(finishR(cm, sym, bars, { sym, side: open.side, sigIdx: open.sigIdx, entryIdx: open.entryIdx, exitIdx: i, entryPx: open.entryPx, exitPx: b.c, stop: open.stop, dist: open.dist, reason: pendExit, openFill: false }));
        open = null;
        pendExit = null;
      } else {
        const mX = open.side > 0 ? b.c > res.exitMa[i] : b.c < res.exitMa[i];
        const tX = i - open.entryIdx >= p.maxBars;
        if (mX || tX) {
          pendExit = mX ? "mean" : "time";
          exitSignalBar = true;
        }
      }
    }
    if (pend) {
      const ok = pend.side > 0 ? b.c > pend.stop : b.c < pend.stop;
      if (ok) open = { ...pend, entryIdx: i, entryPx: b.c, dist: Math.abs(b.c - pend.stop) };
      pend = null;
      if (ok) continue; // just entered at this close
    }
    if (open || exitSignalBar) continue;
    const reg = res.regime[i];
    const z = res.z[i];
    if (Number.isNaN(reg) || Number.isNaN(z) || Number.isNaN(res.atr[i]) || i + 1 >= bars.length) continue;
    if (stats) stats.flat++;
    let side: 0 | 1 | -1 = 0;
    if (entryOverride) side = entryOverride(i);
    else {
      const longSig = reg > p.regimeThr && z < -p.zIn;
      const shortSig = reg < -p.regimeThr && z > p.zIn;
      side = longSig ? 1 : shortSig ? -1 : 0;
    }
    if (side) pend = { side, stop: b.c - side * p.stopAtr * res.atr[i], sigIdx: i };
  }
  return out;
}

/** Control "C1 som i dag": runEngine's own trades (fill at next open), re-costed (rate swap, extreme-bar stops). */
export const engineFor = (sym: string, bars: DBar[], cm: CostModel, p: EngineParams = DEFAULT_PARAMS) => runEngine(sym, bars, pipOf(sym), params(cm, sym, p));

export function c1AsToday(sym: string, bars: DBar[], cm: CostModel, p: EngineParams = DEFAULT_PARAMS): C1Trade[] {
  const ep = params(cm, sym, p);
  const res = runEngine(sym, bars, pipOf(sym), ep);
  const idx = new Map(bars.map((b, i) => [b.d, i]));
  const slip = cm.stopSlipPips * pipOf(sym);
  return res.trades.map((t) => {
    const entryIdx = idx.get(t.entryDate)!;
    const exitIdx = idx.get(t.exitDate)!;
    const exitPx = t.reason === "stop" ? stopFill(bars, exitIdx, t.side, t.stop, slip) : t.exitPx;
    return finishR(cm, sym, bars, {
      sym,
      side: t.side,
      sigIdx: idx.get(t.signalDate)!,
      entryIdx,
      exitIdx,
      entryPx: t.entryPx,
      exitPx,
      stop: t.stop,
      dist: Math.abs(t.entryPx - t.stop),
      reason: t.reason,
      openFill: true,
    });
  });
}

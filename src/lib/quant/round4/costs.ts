// Round 4 · costs and swap (research/protocol-round4.json → costs).
import { weekday } from "./data";
import type { Rates } from "./rates";

export const pipOf = (sym: string) => (sym.endsWith("JPY") ? 0.01 : 0.0001);

/** Rollover nights crossed when holding from the close of bar d to the next bar's close: Wednesday = 3, otherwise 1. */
export const nightsAfter = (d: string) => (weekday(d) === 3 ? 3 : 1);

export interface CostModel {
  /** Spread + commission per side in pips */
  costPips: Record<string, number>;
  stopSlipPips: number;
  /** Swap markup in % p.a. per position (primary 1.5) */
  markup: number;
  rates: Rates;
  /** Signal-rate lag in months (primary 2) */
  signalLag: number;
  /** Round-3 continuity: symmetric swap cost in pips per night (overrides the rate model when set) */
  symmetricSwapPips?: number;
}

/**
 * Swap earned per unit of base currency per night, in quote-currency price units, for a position of `side`
 * (+1 long base, −1 short base) at price `px` on date d: px × (side·(r_B − r_Q) − markup) / 100 / 365.
 */
export function swapPerNight(cm: CostModel, sym: string, side: number, px: number, d: string): number {
  if (cm.symmetricSwapPips !== undefined) return -cm.symmetricSwapPips * pipOf(sym);
  const rb = cm.rates.accrual(sym.slice(0, 3), d);
  const rq = cm.rates.accrual(sym.slice(3), d);
  return (px * (side * (rb - rq) - cm.markup)) / 100 / 365;
}

/** Cost per side as a fraction of notional for pair `sym` at price `px`. */
export const costFrac = (cm: CostModel, sym: string, px: number) => ((cm.costPips[sym] ?? NaN) * pipOf(sym)) / px;

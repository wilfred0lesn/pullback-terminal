// Buffer-baseret risiko (CPPI, Grossman & Zhou 1993) — samme formler som Pine-scriptet.

import { stressHeatUsd, type AccountSettings } from "../config";

export interface RiskBudget {
  hardFloor: number;
  softFloor: number;
  passLevel: number;
  /** Buffer = balance − (gulv + sikkerhedsmargin) − risiko i åbne handler */
  cushion: number;
  /** Risiko-budget pr. ny handel i USD */
  riskUsd: number;
  /** Mangler til target i USD */
  need: number;
  /** Er budgettet begrænset af loftet (ikke af bufferen) */
  capped: boolean;
  /** Plads til ny risiko under stress-loftet (alle åbne stopper samme dag med 1R gap) */
  stressRoom: number;
  /** Er budgettet begrænset af stress-loftet (kun hvis flere handler er åbne end anbefalet) */
  stressCapped: boolean;
}

export function riskBudget(a: AccountSettings, openRiskUsd: number): RiskBudget {
  const hardFloor = a.acctSize - (a.acctSize * a.maxLossPct) / 100;
  const softFloor = hardFloor + a.safetyUsd;
  // Funded-konti har intet target (targetPct = 0)
  const hasTarget = a.targetPct > 0;
  const passLevel = hasTarget ? a.acctSize + (a.acctSize * a.targetPct) / 100 : NaN;
  const cushion = a.balance - softFloor - openRiskUsd;
  const byCushion = a.kCush * cushion;
  const byCap = a.capPct * a.acctSize;
  // Gap-sikringen kan slås fra pr. konto (stressCap = false): så bestemmer kun buffer-andel og loft
  const stressRoom = a.stressCap === false ? Infinity : stressHeatUsd(a.acctSize, a.dayLossPct) - openRiskUsd;
  const riskUsd = Math.max(0, Math.min(byCushion, byCap, stressRoom));
  return {
    hardFloor,
    softFloor,
    passLevel,
    cushion,
    riskUsd,
    need: hasTarget ? passLevel - a.balance : NaN,
    capped: byCap <= byCushion && byCap <= stressRoom,
    stressRoom,
    stressCapped: stressRoom < Math.min(byCushion, byCap),
  };
}

/** Rund ned til lot-step uden flydende-komma-fejl (0.03 / 0.01 = 2.9999999999999996). */
export function floorToStep(x: number, step: number): number {
  if (!(x > 0) || !(step > 0)) return 0;
  const k = Math.floor(x / step + 1e-9);
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return Number((k * step).toFixed(decimals));
}

export interface LotSizing {
  lots: number;
  /** Faktisk risiko i USD med de afrundede lots */
  riskUsd: number;
  /** USD-risiko pr. 1.00 lot ved denne stopafstand */
  riskPerLot: number;
  ok: boolean;
}

export function sizeLots(
  riskBudgetUsd: number,
  stopDist: number,
  usdPerUnit: number,
  a: Pick<AccountSettings, "lotUnits" | "lotStep">,
): LotSizing {
  const riskPerLot = stopDist * usdPerUnit * a.lotUnits;
  if (!(riskPerLot > 0)) return { lots: 0, riskUsd: 0, riskPerLot: NaN, ok: false };
  const lots = floorToStep(riskBudgetUsd / riskPerLot, a.lotStep);
  return { lots, riskUsd: lots * riskPerLot, riskPerLot, ok: lots >= a.lotStep - 1e-12 };
}

/** USD-værdi af én enhed af quote-valutaen, ud fra seneste kurser. */
export function usdPerQuoteUnit(quote: string, px: Record<string, number>): number {
  switch (quote) {
    case "USD":
      return 1;
    case "JPY":
      return 1 / px.USDJPY;
    case "CAD":
      return 1 / px.USDCAD;
    case "CHF":
      return 1 / px.USDCHF;
    case "GBP":
      return px.GBPUSD;
    case "EUR":
      return px.EURUSD;
    case "AUD":
      return px.AUDUSD;
    case "NZD":
      return px.NZDUSD;
    default:
      return NaN;
  }
}

// Lotberegneren (LOT, /beregner): rene funktioner uden database. Samme lot-formel som ordrebilletterne (sizeLots).

import { STRESS_STOP_R, SYMBOL_MAP } from "./config";
import { sizeLots } from "./quant/sizing";
import type { Snapshot } from "./snapshot";

/** Seneste kurs for et par, taget fra terminalens snapshot */
export interface CalcQuote {
  sym: string;
  px: number;
  /** USD-værdi af én enhed quote-valuta */
  usdPerUnit: number;
  /** Modellens stopafstand ved næste signal (2 × ATR), i prisenheder */
  stopDist: number | null;
  /** Hvornår kursen er fra (ms) */
  asof: number;
}

export const QUOTES_KEY = "ftmo-calc-quotes";

const pos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

export function quotesFromSnapshot(snap: Pick<Snapshot, "asof" | "syms">): CalcQuote[] {
  return snap.syms
    .map((s) => ({ sym: s.sym, px: s.live?.c ?? s.close, usdPerUnit: s.usdPerUnit, stopDist: pos(s.stopDistNext) ? s.stopDistNext : null, asof: snap.asof }))
    .filter((q) => pos(q.px) && pos(q.usdPerUnit));
}

/** Læser kurser gemt i browseren. Ugyldigt indhold giver en tom liste, og så taster brugeren selv. */
export function parseQuotes(raw: string): CalcQuote[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (q): q is CalcQuote => !!q && typeof q === "object" && q.sym in SYMBOL_MAP && pos(q.px) && pos(q.usdPerUnit) && pos(q.asof) && (q.stopDist === null || pos(q.stopDist)),
    );
  } catch {
    return [];
  }
}

/** USD-værdi af én enhed quote-valuta, når den kan udledes af parrets egen kurs; ellers NaN. */
export function usdPerUnitFromPrice(sym: string, px: number): number {
  const s = SYMBOL_MAP[sym];
  if (!s) return NaN;
  if (s.quote === "USD") return 1;
  return s.base === "USD" && px > 0 ? 1 / px : NaN;
}

export interface LotInput {
  sym: string;
  side: 1 | -1;
  entry: number;
  stopPips: number;
  riskUsd: number;
  usdPerUnit: number;
  balance: number;
  acctSize: number;
  dayLossPct: number;
  maxLossPct: number;
  /** Tabt i dag, inkl. åbne handlers urealiserede tab (positivt tal) */
  lostToday: number;
  lotUnits: number;
  lotStep: number;
}

export interface LotResult {
  lots: number;
  /** Faktisk risiko efter nedrunding til lot-step */
  riskUsd: number;
  riskPct: number;
  stopPx: number;
  pipUsd: number;
  /** Plads tilbage før det daglige og det samlede tabsloft */
  dayRoom: number;
  totalRoom: number;
  /** Tab hvis stoppet springes over med 1R gap plus omkostninger */
  gapLoss: number;
  /** too-small: mindste lot er over budgettet · breach: stoppet bryder et loft · gap: kun et gap bryder et loft */
  status: "ok" | "gap" | "breach" | "too-small";
}

/** null = noget mangler eller er ugyldigt */
export function calcLots(i: LotInput): LotResult | null {
  const s = SYMBOL_MAP[i.sym];
  const positive = [i.entry, i.stopPips, i.riskUsd, i.usdPerUnit, i.balance, i.acctSize, i.dayLossPct, i.maxLossPct, i.lotUnits, i.lotStep];
  if (!s || !positive.every(pos) || !(i.lostToday >= 0) || !Number.isFinite(i.lostToday)) return null;
  const dist = i.stopPips * s.pip;
  const stopPx = i.entry - i.side * dist;
  if (!(stopPx > 0)) return null;
  const z = sizeLots(i.riskUsd, dist, i.usdPerUnit, i);
  const dayRoom = (i.acctSize * i.dayLossPct) / 100 - i.lostToday;
  const totalRoom = i.balance - i.acctSize * (1 - i.maxLossPct / 100);
  const room = Math.min(dayRoom, totalRoom);
  const gapLoss = z.riskUsd * STRESS_STOP_R;
  // FTMO's loft er brudt, når tabet NÅR grænsen, så lig med tæller som brud
  const status = room <= 0 || z.riskUsd >= room ? "breach" : !z.ok ? "too-small" : gapLoss >= room ? "gap" : "ok";
  return { lots: z.lots, riskUsd: z.riskUsd, riskPct: (z.riskUsd / i.acctSize) * 100, stopPx, pipUsd: z.lots * i.lotUnits * s.pip * i.usdPerUnit, dayRoom, totalRoom, gapLoss, status };
}

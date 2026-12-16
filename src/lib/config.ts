// Univers og standardparametre. Samme værdier som FTMO-QS / FTMO-QS Scanner i Pine.

export interface SymbolSpec {
  sym: string;
  base: string;
  quote: string;
  /** 1 pip i prisenheder */
  pip: number;
  /** Decimaler i kursvisning */
  digits: number;
  /** Symbolnavn hos dataleverandøren (Twelve Data) */
  td: string;
}

export const SYMBOLS: SymbolSpec[] = [
  { sym: "EURUSD", base: "EUR", quote: "USD", pip: 0.0001, digits: 5, td: "EUR/USD" },
  { sym: "GBPUSD", base: "GBP", quote: "USD", pip: 0.0001, digits: 5, td: "GBP/USD" },
  { sym: "USDJPY", base: "USD", quote: "JPY", pip: 0.01, digits: 3, td: "USD/JPY" },
  { sym: "AUDUSD", base: "AUD", quote: "USD", pip: 0.0001, digits: 5, td: "AUD/USD" },
  { sym: "USDCAD", base: "USD", quote: "CAD", pip: 0.0001, digits: 5, td: "USD/CAD" },
  { sym: "USDCHF", base: "USD", quote: "CHF", pip: 0.0001, digits: 5, td: "USD/CHF" },
  { sym: "NZDUSD", base: "NZD", quote: "USD", pip: 0.0001, digits: 5, td: "NZD/USD" },
  { sym: "EURJPY", base: "EUR", quote: "JPY", pip: 0.01, digits: 3, td: "EUR/JPY" },
  { sym: "GBPJPY", base: "GBP", quote: "JPY", pip: 0.01, digits: 3, td: "GBP/JPY" },
  { sym: "EURGBP", base: "EUR", quote: "GBP", pip: 0.0001, digits: 5, td: "EUR/GBP" },
];


/** Forseglet hold-out (research/protocol.json): par der aldrig er brugt til at vælge parametre. */
export const HOLDOUT_SYMBOLS: SymbolSpec[] = [
  { sym: "EURCHF", base: "EUR", quote: "CHF", pip: 0.0001, digits: 5, td: "EUR/CHF" },
  { sym: "EURAUD", base: "EUR", quote: "AUD", pip: 0.0001, digits: 5, td: "EUR/AUD" },
  { sym: "EURCAD", base: "EUR", quote: "CAD", pip: 0.0001, digits: 5, td: "EUR/CAD" },
  { sym: "GBPCHF", base: "GBP", quote: "CHF", pip: 0.0001, digits: 5, td: "GBP/CHF" },
  { sym: "GBPAUD", base: "GBP", quote: "AUD", pip: 0.0001, digits: 5, td: "GBP/AUD" },
  { sym: "AUDNZD", base: "AUD", quote: "NZD", pip: 0.0001, digits: 5, td: "AUD/NZD" },
  { sym: "AUDJPY", base: "AUD", quote: "JPY", pip: 0.01, digits: 3, td: "AUD/JPY" },
  { sym: "CADJPY", base: "CAD", quote: "JPY", pip: 0.01, digits: 3, td: "CAD/JPY" },
  { sym: "CHFJPY", base: "CHF", quote: "JPY", pip: 0.01, digits: 3, td: "CHF/JPY" },
  { sym: "NZDJPY", base: "NZD", quote: "JPY", pip: 0.01, digits: 3, td: "NZD/JPY" },
];

/** Runde 3 (research/protocol-round3.json): de sidste 8 kryds mellem hovedvalutaerne — friske data til bekræftelse. */
export const FRESH_SYMBOLS: SymbolSpec[] = [
  { sym: "EURNZD", base: "EUR", quote: "NZD", pip: 0.0001, digits: 5, td: "EUR/NZD" },
  { sym: "GBPCAD", base: "GBP", quote: "CAD", pip: 0.0001, digits: 5, td: "GBP/CAD" },
  { sym: "GBPNZD", base: "GBP", quote: "NZD", pip: 0.0001, digits: 5, td: "GBP/NZD" },
  { sym: "AUDCAD", base: "AUD", quote: "CAD", pip: 0.0001, digits: 5, td: "AUD/CAD" },
  { sym: "AUDCHF", base: "AUD", quote: "CHF", pip: 0.0001, digits: 5, td: "AUD/CHF" },
  { sym: "NZDCAD", base: "NZD", quote: "CAD", pip: 0.0001, digits: 5, td: "NZD/CAD" },
  { sym: "NZDCHF", base: "NZD", quote: "CHF", pip: 0.0001, digits: 5, td: "NZD/CHF" },
  { sym: "CADCHF", base: "CAD", quote: "CHF", pip: 0.0001, digits: 5, td: "CAD/CHF" },
];

/**
 * Det univers terminalen handler: dine 10 kernepar + de 10 hold-out-par (fra 14. nov. 2026).
 * SYMBOLS er fortsat forskningens træningssæt og må ikke ændres.
 */
export const LIVE_SYMBOLS: SymbolSpec[] = [...SYMBOLS, ...HOLDOUT_SYMBOLS];

export const SYMBOL_MAP: Record<string, SymbolSpec> = Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, s]));

export const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"] as const;

export interface EngineParams {
  lb1: number;
  lb2: number;
  lb3: number;
  volLen: number;
  regimeThr: number;
  meanLen: number;
  zIn: number;
  atrLen: number;
  stopAtr: number;
  exitLen: number;
  maxBars: number;
  /** Omkostning pr. side i pips (spread + kommission + slippage) */
  costPips: number;
  /** Backtest tæller handler fyldt fra og med denne dag (YYYY-MM-DD) */
  btStart: string;
  /** Swap i pips pr. nat, trækkes fra uanset retning (onsdag tæller tre nætter). Standard 0. */
  swapPipsPerNight?: number;
  /** Ekstra slippage i pips når et stop fyldes. Standard 0. */
  stopSlipPips?: number;
}

/**
 * Model C1 fra research/protocol.json (forseglet hold-out, runde 1): dybere pullback (z 1,5),
 * stop 2 × ATR og exit ved SMA7. Den tidligere model C0 (z 1,0, stop 2,5 ATR, SMA5) tabte
 * −0,031R pr. handel på hold-out-parrene efter swap og er derfor udfaset.
 */
export const DEFAULT_PARAMS: EngineParams = {
  lb1: 20,
  lb2: 60,
  lb3: 120,
  volLen: 60,
  regimeThr: 0.3,
  meanLen: 10,
  zIn: 1.5,
  atrLen: 20,
  stopAtr: 2.0,
  exitLen: 7,
  maxBars: 10,
  costPips: 0.6,
  btStart: "2004-01-01",
};

export interface AccountSettings {
  /** Realiseret balance i USD */
  balance: number;
  acctSize: number;
  targetPct: number;
  maxLossPct: number;
  dayLossPct: number;
  safetyUsd: number;
  tpBufUsd: number;
  /** Andel af bufferen der risikeres pr. handel (0–1) */
  kCush: number;
  /** Loft for risiko pr. handel som andel af kontostørrelsen (0–1) */
  capPct: number;
  lotUnits: number;
  lotStep: number;
  maxOpen: number;
  phase: string;
  /** Kontotype hos FTMO (Swing/Normal), kun til visning */
  accType: string;
  /**
   * Gap-sikring: hold den samlede risiko så lav, at alle åbne handler kan stoppe samme dag med 1R ekstra gap
   * uden at ramme det daglige tabsloft (i praksis højst 2,2 % af kontoen). Slås fra, når man bevidst vil
   * risikere mere pr. handel og accepterer, at et stort gap koster kontoen.
   */
  stressCap: boolean;
}

export const DEFAULT_ACCOUNT: AccountSettings = {
  balance: 9110.65,
  acctSize: 10000,
  targetPct: 5,
  maxLossPct: 10,
  dayLossPct: 5,
  safetyUsd: 15,
  tpBufUsd: 5,
  // Runde 2: 25 % af bufferen (før 50 %) — overlever ekstrem gap-stress uden FTMO-brud
  kCush: 0.25,
  // Sizing-optimering 14/11-2026 (research/sizing-optimization.json): én handel ad gangen er lige så hurtig
  // til funding som 2 × 2 % og tåler et gap på 1R ud over stoppet: 2,2 % × 2,20R < 5 % − 0,15 %.
  capPct: 0.022,
  lotUnits: 100000,
  lotStep: 0.01,
  maxOpen: 1,
  phase: "Verification",
  accType: "",
  stressCap: true,
};

export type Phase = "Challenge" | "Verification" | "Funded";

export const PHASES: { id: Phase; label: string; short: string; targetPct: number }[] = [
  { id: "Challenge", label: "Challenge · fase 1 (+10 %)", short: "Fase 1 · +10 %", targetPct: 10 },
  { id: "Verification", label: "Verification · fase 2 (+5 %)", short: "Fase 2 · +5 %", targetPct: 5 },
  { id: "Funded", label: "Funded · ingen target", short: "Funded", targetPct: 0 },
];

export const ACCOUNT_SIZES = [10000, 25000, 50000, 100000, 200000];

/**
 * Tab i R på et stop i ekstrem-stresstesten: selve stoppet (1R), et gap på 1R ud over stoppet og
 * omkostninger/swap/slippage. De kan teoretisk nå ~0,20R på par med snævert stop, der holdes til tidsstoppet
 * (17 swap-nætter × 0,5 pip + spread + slippage på et stop på ~58 pips). Runde 3: hævet fra 2,15.
 */
export const STRESS_STOP_R = 2.2;
/** Margin under FTMO's daglige tabsloft i stresstesten, i % af kontoen (samme som sikkerhedsmarginen). */
export const STRESS_MARGIN_PCT = 0.15;

/**
 * Samlet risiko i åbne handler (USD), som tåler at ALLE stopper samme dag med 1R ekstra gap
 * uden at ramme det daglige tabsloft: (dagligt loft − margin) / STRESS_STOP_R.
 */
export function stressHeatUsd(acctSize: number, dayLossPct: number): number {
  return (acctSize * (dayLossPct - STRESS_MARGIN_PCT)) / 100 / STRESS_STOP_R;
}

/** Tåler én handel med dette loft et stop med 1R ekstra gap uden at ramme det daglige tabsloft? */
export function gapSafe(capPct: number, dayLossPct: number): boolean {
  return capPct * 100 * STRESS_STOP_R <= dayLossPct - STRESS_MARGIN_PCT + 1e-9;
}

/** Flest åbne handler med fuldt loft, så et ekstremt døgn (alle stoppet ud med 1R gap) holder sig under dagligt tabsloft. */
export function maxOpenFor(capPct: number, dayLossPct: number): number {
  return Math.max(1, Math.min(3, Math.floor((dayLossPct - STRESS_MARGIN_PCT) / (capPct * 100 * STRESS_STOP_R) + 1e-9)));
}

/** Standardindstillinger for en ny konto. Marginer skaleres med kontoens størrelse. */
export function newAccountSettings(o: {
  acctSize: number;
  phase: Phase;
  accType: string;
  capPct: number;
  balance?: number;
}): AccountSettings {
  const phase = PHASES.find((p) => p.id === o.phase) ?? PHASES[0];
  return {
    ...DEFAULT_ACCOUNT,
    balance: o.balance ?? o.acctSize,
    acctSize: o.acctSize,
    targetPct: phase.targetPct,
    phase: phase.id,
    accType: o.accType,
    capPct: o.capPct,
    safetyUsd: Math.round(o.acctSize * 0.0015),
    tpBufUsd: Math.round(o.acctSize * 0.0005),
    maxOpen: maxOpenFor(o.capPct, DEFAULT_ACCOUNT.dayLossPct),
    // Et loft over gap-grænsen (2,2 %) er et bevidst valg: gap-sikringen slås fra, og buffer-andelen
    // hæves til en tredjedel, så loftet faktisk nås på en frisk konto (33 % af 9,85 % = 3,25 %).
    ...(gapSafe(o.capPct, DEFAULT_ACCOUNT.dayLossPct) ? {} : { stressCap: false, kCush: 1 / 3 }),
  };
}

export interface PhaseRules {
  capPct: number;
  kCush: number;
  stressCap: boolean;
  maxOpen: number;
  /** Kort navn på regelsættet */
  label: string;
}

/**
 * Anbefalede risikoregler for en fase (research/sizing-optimization.json og simuleringen af en Verification-konto
 * i underskud, 16/11-2026):
 * - Funded: 2,2 % · 25 % af buffer · gap-sikring til. Her koster et brud kontoen og udbetalingerne.
 * - Challenge/Verification: 3 % · 33 % af buffer · uden gap-sikring. Her koster et brud kun gebyret.
 * - Challenge/Verification med under en tredjedel af bufferen tilbage: 67 % af buffer ("genopretning"),
 *   ellers er risikoen pr. handel for lille til, at kontoen kan nå target.
 */
export function recommendedRules(a: Pick<AccountSettings, "balance" | "acctSize" | "maxLossPct" | "safetyUsd">, phase: string): PhaseRules {
  if (phase === "Funded") return { capPct: 0.022, kCush: 0.25, stressCap: true, maxOpen: 1, label: "sikker" };
  const full = (a.acctSize * a.maxLossPct) / 100 - a.safetyUsd;
  const left = a.balance - (a.acctSize - (a.acctSize * a.maxLossPct) / 100) - a.safetyUsd;
  const low = full > 0 && left / full < 1 / 3;
  return { capPct: 0.03, kCush: low ? 0.67 : 1 / 3, stressCap: false, maxOpen: 1, label: low ? "genopretning" : "hurtig" };
}

/** Ændringer i kontoen ved faseskift. `fresh` = FTMO har givet en ny konto, så balancen starter forfra. */
export function phasePatch(a: AccountSettings, phase: Phase, opts: { fresh: boolean; rules: boolean }): Partial<AccountSettings> {
  const ph = PHASES.find((p) => p.id === phase) ?? PHASES[0];
  const balance = opts.fresh ? a.acctSize : a.balance;
  const r = recommendedRules({ ...a, balance }, phase);
  return {
    phase: ph.id,
    targetPct: ph.targetPct,
    ...(opts.fresh ? { balance } : {}),
    ...(opts.rules ? { capPct: r.capPct, kCush: r.kCush, stressCap: r.stressCap, maxOpen: r.maxOpen } : {}),
  };
}

/** Mindste antal dagsbars før motoren har gyldige værdier (lb3 + 1 for regime[1]). */
export const WARMUP_BARS = 125;

/**
 * Reference fra brugerens egen TradingView-scanner (OANDA-data, backtest fra 2004),
 * aflæst 14. nov. 2026. Vises ved siden af terminalens egne tal og kan bruges som
 * alternativ edge-antagelse i Monte Carlo.
 */
export const TV_REFERENCE = { n: 1564, winPct: 63, expR: 0.035, pf: 1.19, from: 2004, asOf: "2026-11-14" };

/**
 * Realistiske handelsomkostninger (research/protocol.json): spread + kommission pr. side i pips,
 * swap pr. nat (symmetrisk, onsdag ×3) og ekstra slippage når stop fyldes.
 * Påvirker kun backteststatistikken — aldrig signalerne.
 */
export const COST_PIPS: Record<string, number> = {"EURUSD": 0.6, "USDJPY": 0.6, "GBPUSD": 0.8, "AUDUSD": 0.8, "USDCAD": 0.8, "USDCHF": 0.8, "NZDUSD": 0.8, "EURJPY": 0.9, "EURGBP": 0.9, "GBPJPY": 1.2, "EURCHF": 1.0, "EURAUD": 1.2, "EURCAD": 1.2, "AUDJPY": 1.0, "CADJPY": 1.2, "GBPCHF": 1.4, "GBPAUD": 1.6, "AUDNZD": 1.4, "CHFJPY": 1.4, "NZDJPY": 1.2};
export const REALISM = { swapPipsPerNight: 0.5, stopSlipPips: 0.5 };

/** Motorparametre for et par med realistiske omkostninger. */
export function realisticParams(p: EngineParams, sym: string): EngineParams {
  return { ...p, costPips: COST_PIPS[sym] ?? p.costPips, ...REALISM };
}

/** Den tidligere model (C0) — bevaret til sammenligning og tests. */
export const C0_PARAMS: EngineParams = { ...DEFAULT_PARAMS, zIn: 1.0, stopAtr: 2.5, exitLen: 5 };

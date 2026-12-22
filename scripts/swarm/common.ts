// Shared by the swarm baseline and the fast-engine benchmark: data, costs, account rules and the
// rolling-start definition. The reference path uses only the unmodified production functions.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ACCOUNT, FRESH_SYMBOLS, HOLDOUT_SYMBOLS, LIVE_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../../src/lib/config";
import { runEngine, type Bar, type Trade } from "../../src/lib/quant/engine";
import { calendarFrom, fastPortfolio, type FastMarket, type TradeTable } from "../../src/lib/quant/fastEngine";
import type { McInput } from "../../src/lib/quant/montecarlo";
import { simulatePortfolio, type PairInfo, type PortfolioConfig, type PortfolioResult } from "../../src/lib/research/portfolio";
import { engineParams, LIVE_CFG, loadBars, makeUsd, PROTO, ROOT } from "../round3-lib";

const P3 = JSON.parse(readFileSync(join(ROOT, "research", "protocol-round3.json"), "utf8"));
/** protocol.json covers 20 pairs; the 8 fresh pairs exist only in the pre-registered round 3 cost table */
export const COSTS: Record<string, number> = { ...P3.costs.spreadCommissionPipsPerSide, ...PROTO.costs.spreadCommissionPipsPerSide };

/** Live rules (scripts/round3-lib.ts LIVE_CFG, built from DEFAULT_ACCOUNT) on the $10k account from config.ts */
export const CFG: PortfolioConfig = {
  ...LIVE_CFG,
  acctSize: DEFAULT_ACCOUNT.acctSize,
  safetyPct: DEFAULT_ACCOUNT.safetyUsd / DEFAULT_ACCOUNT.acctSize,
  passTpBufPct: DEFAULT_ACCOUNT.tpBufUsd / DEFAULT_ACCOUNT.acctSize,
};

export interface Dataset {
  id: string;
  file: string;
  sha256: string;
  specs: SymbolSpec[];
  bars: Record<string, Bar[]>;
  pairs: Record<string, PairInfo>;
  usd: (s: string, d: string) => number;
  /** First start month, last start month (at least one year before the data ends), last bar */
  first: string;
  last: string;
  end: string;
}

export function loadDatasets(): Dataset[] {
  const core = loadBars("bars.json");
  const mk = (id: string, file: string, specs: SymbolSpec[], first: string, fx?: Record<string, Bar[]>): Dataset => {
    const all = loadBars(file);
    for (const s of specs) if (!all[s.sym]?.length || !(COSTS[s.sym] > 0)) throw new Error(`${id}: no data or cost for ${s.sym}`);
    const bars = Object.fromEntries(specs.map((s) => [s.sym, all[s.sym]]));
    const end = Object.values(bars).map((b) => b[b.length - 1].d).sort().at(-1)!;
    const lastStart = `${Number(end.slice(0, 4)) - 1}${end.slice(4, 7)}`;
    return {
      id,
      file,
      sha256: createHash("sha256").update(readFileSync(join(ROOT, ".data", file))).digest("hex"),
      specs,
      bars,
      pairs: Object.fromEntries(specs.map((s) => [s.sym, { base: s.base, quote: s.quote }])),
      usd: makeUsd(specs, fx ?? all),
      first,
      last: lastStart,
      end,
    };
  };
  // Start months follow the repo convention: 2013-06 for the core pairs, 2020-06 where most pairs begin in 2020
  return [
    mk("core10", "bars.json", SYMBOLS, "2013-06"),
    mk("holdout10", "bars-holdout.json", HOLDOUT_SYMBOLS, "2020-06", core),
    mk("live20", "bars-20live.json", LIVE_SYMBOLS, "2020-06"),
    mk("fresh8", "bars-fresh.json", FRESH_SYMBOLS, "2020-06", core),
  ];
}

export const paramsOf = (sym: string, over: Partial<EngineParams> = {}) => engineParams(sym, COSTS, over);
export const pipOf = (d: Dataset) => Object.fromEntries(d.specs.map((s) => [s.sym, s.pip]));

export function refTrades(d: Dataset, over: Partial<EngineParams> = {}): Trade[] {
  return d.specs.flatMap((s) => runEngine(s.sym, d.bars[s.sym], s.pip, paramsOf(s.sym, over)).trades.filter((t) => t.counted));
}

/** Live tie-break for same-day signals: lowest cost in R first (src/lib/derive.ts) */
export function costPriority(d: Dataset): (t: Trade) => number {
  const pip = pipOf(d);
  return (t) => (2 * COSTS[t.sym] * pip[t.sym]) / t.dist;
}

export function startMonths(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number);
  for (;;) {
    const s = `${y}-${String(m).padStart(2, "0")}`;
    if (s > last) return out;
    out.push(`${s}-01`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
}

export interface Outcome {
  start: string;
  /** Phase 1 (+10 %): result, end day, calendar days counted from the 1st of the start month (repo convention) */
  p1: string;
  p1End: string | null;
  p1Days: number;
  /** Phase 1 and then phase 2 (+5 %): days from start to funded, NaN if not funded on this attempt */
  fundedDays: number;
  /** Any rule breach in the first two challenge records */
  breach2: boolean;
}

export function outcome(start: string, r: PortfolioResult): Outcome {
  const [a, b] = r.challenges;
  const day = (x: string) => Date.parse(x) / 86400000;
  return {
    start,
    p1: a?.result ?? "open",
    p1End: a?.end ?? null,
    p1Days: a ? day(a.end) - day(start) : NaN,
    fundedDays: a?.result === "pass" && b?.result === "pass" ? day(b.end) - day(start) : NaN,
    breach2: r.challenges.slice(0, 2).some((c) => c.result.startsWith("fail")),
  };
}

export const barsFrom = (bars: Record<string, Bar[]>, from: string, to = "9999") =>
  Object.fromEntries(Object.entries(bars).map(([s, b]) => [s, b.filter((x) => x.d >= from && x.d <= to)]));

/** One fresh challenge per month, as scripts/round3-lib.ts rolling() does it */
export function refRolling(d: Dataset, trades: Trade[], cfg: PortfolioConfig): Outcome[] {
  return startMonths(d.first, d.last).map((s) =>
    outcome(s, simulatePortfolio(trades.filter((t) => t.entryDate >= s), barsFrom(d.bars, s), d.pairs, d.usd, cfg)),
  );
}

export function fastRolling(d: Dataset, mk: FastMarket, tb: TradeTable, cfg: PortfolioConfig): Outcome[] {
  return startMonths(d.first, d.last).map((s) => outcome(s, fastPortfolio(mk, tb, cfg, { from: calendarFrom(mk, s), stopAfter: 2, noEquity: true })));
}

export function mcInput(samples: McInput["samples"], tradesPerYear: number, years: number, over: Partial<McInput> = {}): McInput {
  return {
    balance: CFG.acctSize,
    acctSize: CFG.acctSize,
    targetPct: 10,
    maxLossPct: CFG.maxLossPct,
    safetyUsd: DEFAULT_ACCOUNT.safetyUsd,
    kCush: CFG.kCush,
    capPct: CFG.capPct,
    lotStep: CFG.lotStep,
    samples,
    tradesPerYear,
    horizon: Math.max(10, Math.round(years * tradesPerYear)),
    paths: 5000,
    block: 8,
    seed: 20261113,
    keep: 0,
    ...over,
  };
}

/** USD risk per lot at the latest close and ATR, as the live Monte Carlo panel uses it */
export function currentRiskPerLot(d: Dataset): Record<string, number> {
  return Object.fromEntries(
    d.specs.map((s) => {
      const p = paramsOf(s.sym);
      const r = runEngine(s.sym, d.bars[s.sym], s.pip, p);
      return [s.sym, p.stopAtr * r.atr[r.n - 1] * d.usd(s.sym, d.end) * CFG.lotUnits];
    }),
  );
}

export const median = (x: number[]) => (x.length ? [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] : NaN);
export const avg = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);

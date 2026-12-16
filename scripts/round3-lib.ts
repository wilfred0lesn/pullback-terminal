// Fælles værktøjer til runde 3 (ekstern gennemgang): data, handler med signal-egenskaber,
// rullende månedlige challenge-starter. Signalet røres ikke her — varianter gives som parametre.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ACCOUNT, DEFAULT_PARAMS, HOLDOUT_SYMBOLS, stressHeatUsd, SYMBOLS, type EngineParams, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar, type Trade } from "../src/lib/quant/engine";
import { simulatePortfolio, type PortfolioConfig } from "../src/lib/research/portfolio";

export const ROOT = join(import.meta.dirname, "..");
export const PROTO = JSON.parse(readFileSync(join(ROOT, "research", "protocol.json"), "utf8"));
export const END = "2026-11-13";
export const YEAR_MS = 31557600000;

export function loadBars(file: string): Record<string, Bar[]> {
  const raw = JSON.parse(readFileSync(join(ROOT, ".data", file), "utf8")) as Record<string, Bar[]>;
  return Object.fromEntries(Object.entries(raw).map(([s, r]) => [s, r.map((x) => ({ d: x.d, o: x.o, h: x.h, l: x.l, c: x.c }))]));
}

export const SEEN_SPECS: SymbolSpec[] = [...SYMBOLS, ...HOLDOUT_SYMBOLS];

/** Handel + egenskaber kendt ved signalets close (ingen fremtidsviden). */
export interface XTrade extends Trade {
  /** |trendscore| brugt til signalet */
  regAbs: number;
  /** Pullback-dybde i ATR (positiv) */
  zAbs: number;
  /** Signalbarens range i ATR */
  barRange: number;
  /** Tur/retur-omkostning i R */
  costR: number;
  /** ATR(5)/ATR(20) ved signalet */
  volRatio: number;
  /** Ugedag for signalets close (1 = mandag … 5 = fredag) */
  dow: number;
}

export function engineParams(sym: string, costs: Record<string, number>, over: Partial<EngineParams> = {}): EngineParams {
  return {
    ...DEFAULT_PARAMS,
    costPips: costs[sym],
    swapPipsPerNight: PROTO.costs.swapPipsPerNight,
    stopSlipPips: PROTO.costs.stopSlippagePips,
    btStart: "2000-01-01",
    ...over,
  };
}

export function tradesFor(spec: SymbolSpec, bars: Bar[], costs: Record<string, number>, over: Partial<EngineParams> = {}): XTrade[] {
  const p = engineParams(spec.sym, costs, over);
  const res = runEngine(spec.sym, bars, spec.pip, p);
  const idx = new Map(bars.map((b, i) => [b.d, i]));
  const tr5 = (i: number) => {
    let s = 0;
    let n = 0;
    for (let k = Math.max(1, i - 4); k <= i; k++) {
      s += Math.max(bars[k].h - bars[k].l, Math.abs(bars[k].h - bars[k - 1].c), Math.abs(bars[k].l - bars[k - 1].c));
      n++;
    }
    return n ? s / n : NaN;
  };
  return res.trades
    .filter((t) => t.counted)
    .map((t) => {
      const i = idx.get(t.signalDate)!;
      const a = res.atr[i];
      const [y, m, d] = t.signalDate.split("-").map(Number);
      return {
        ...t,
        regAbs: Math.abs(res.regime[i]),
        zAbs: Math.abs(res.z[i]),
        barRange: (bars[i].h - bars[i].l) / a,
        costR: (2 * p.costPips * spec.pip) / t.dist,
        volRatio: tr5(i) / a,
        dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay(),
      };
    });
}

export function makeUsd(specs: SymbolSpec[], all: Record<string, Bar[]>) {
  const ser = (sym: string) => {
    const b = all[sym];
    return (d: string) => {
      let lo = 0;
      let hi = b.length - 1;
      let a = 0;
      while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (b[m].d <= d) {
          a = m;
          lo = m + 1;
        } else hi = m - 1;
      }
      return b[a].c;
    };
  };
  const r = Object.fromEntries(["USDJPY", "USDCHF", "USDCAD", "GBPUSD", "EURUSD", "AUDUSD", "NZDUSD"].map((s) => [s, ser(s)]));
  const q = Object.fromEntries(specs.map((s) => [s.sym, s.quote]));
  return (sym: string, d: string) =>
    ({ USD: 1, JPY: 1 / r.USDJPY(d), CHF: 1 / r.USDCHF(d), CAD: 1 / r.USDCAD(d), GBP: r.GBPUSD(d), EUR: r.EURUSD(d), AUD: r.AUDUSD(d), NZD: d >= all.NZDUSD[0].d ? r.NZDUSD(d) : r.AUDUSD(d) * 0.93 })[q[sym]] ?? NaN;
}

export interface Universe {
  name: string;
  specs: SymbolSpec[];
  bars: Record<string, Bar[]>;
  usd: (s: string, d: string) => number;
  pairs: Record<string, { base: string; quote: string }>;
  first: string;
  last: string;
}

export function universe(name: string, specs: SymbolSpec[], all: Record<string, Bar[]>, first: string, last: string): Universe {
  const have = specs.filter((s) => all[s.sym]);
  return {
    name,
    specs: have,
    bars: Object.fromEntries(have.map((s) => [s.sym, all[s.sym]])),
    usd: makeUsd(have, all),
    pairs: Object.fromEntries(have.map((s) => [s.sym, { base: s.base, quote: s.quote }])),
    first,
    last,
  };
}

/** Live-reglerne: loft pr. handel og maks åbne fra config · 25 % af buffer · pass-TP · FTMO's dagligt tab · gap-justerede lots. */
export const LIVE_CFG: PortfolioConfig = {
  acctSize: 100000,
  kCush: DEFAULT_ACCOUNT.kCush,
  capPct: DEFAULT_ACCOUNT.capPct,
  safetyPct: 0.0015,
  maxOpen: DEFAULT_ACCOUNT.maxOpen,
  currencyRule: true,
  lotUnits: 100000,
  lotStep: 0.01,
  maxLossPct: 10,
  dayLossPct: 5,
  phases: [10, 5],
  passTpBufPct: 0.0005,
  dayLossBase: "balance",
  heatCapPct: stressHeatUsd(100000, 5) / 100000,
  gapAwareSizing: true,
};

export interface RollStats {
  starts: number;
  w1: number;
  w2: number;
  w3: number;
  /** Gennemsnitlig tid til funded blandt starter med ≥ 3 års data, hvor ikke-funded tælles som 3 år */
  meanCapped3: number;
  breaches: number;
  breachesX: number;
  dead: number;
  takenPerYear: number;
  takenExpR: number;
}

/** Start en challenge hver måned på den faktiske handelsrækkefølge. */
export function rolling(u: Universe, trades: Trade[], cfg: PortfolioConfig, stress = true): RollStats {
  const sorted = [...trades].sort((a, b) => (a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : 0));
  const within = { 1: [0, 0], 2: [0, 0], 3: [0, 0] } as Record<number, [number, number]>;
  let breaches = 0;
  let breachesX = 0;
  let dead = 0;
  let capSum = 0;
  let capN = 0;
  let n = 0;
  const [y0, m0] = u.first.split("-").map(Number);
  for (let k = 0; ; k++) {
    const y = y0 + Math.floor((m0 - 1 + k) / 12);
    const m = ((m0 - 1 + k) % 12) + 1;
    const start = `${y}-${String(m).padStart(2, "0")}-01`;
    if (start > `${u.last}-01`) break;
    n++;
    const tr = sorted.filter((t) => t.entryDate >= start);
    const bars = Object.fromEntries(Object.entries(u.bars).map(([s, b]) => [s, b.filter((x) => x.d >= start)]));
    const r = simulatePortfolio(tr, bars, u.pairs, u.usd, cfg);
    const c = r.challenges.slice(0, 2);
    if (c.some((q) => q.result === "fail-daily" || q.result === "fail-maxloss")) breaches++;
    if (c.some((q) => q.result === "dead")) dead++;
    if (stress) {
      const x = simulatePortfolio(tr, bars, u.pairs, u.usd, { ...cfg, gapStressR: 1.0 });
      if (x.challenges.slice(0, 2).some((q) => q.result === "fail-daily" || q.result === "fail-maxloss")) breachesX++;
    }
    const funded = c.length >= 2 && c[0].result === "pass" && c[1].result === "pass";
    const t = funded ? (Date.parse(c[1].end) - Date.parse(start)) / YEAR_MS : Infinity;
    for (const h of [1, 2, 3]) {
      if (Date.parse(start) + h * YEAR_MS > Date.parse(END)) continue;
      within[h][1]++;
      if (t <= h) within[h][0]++;
    }
    if (Date.parse(start) + 3 * YEAR_MS <= Date.parse(END)) {
      capSum += Math.min(t, 3);
      capN++;
    }
  }
  // Én sammenhængende kørsel fra første start giver handler/år og E[R] for de handler, der faktisk tages
  const start0 = `${u.first}-01`;
  const full = simulatePortfolio(
    sorted.filter((t) => t.entryDate >= start0),
    Object.fromEntries(Object.entries(u.bars).map(([s, b]) => [s, b.filter((x) => x.d >= start0)])),
    u.pairs,
    u.usd,
    cfg,
  );
  const yrs = (Date.parse(END) - Date.parse(start0)) / YEAR_MS;
  return {
    starts: n,
    w1: within[1][0] / within[1][1],
    w2: within[2][0] / within[2][1],
    w3: within[3][1] ? within[3][0] / within[3][1] : NaN,
    meanCapped3: capN ? capSum / capN : NaN,
    breaches,
    breachesX,
    dead,
    takenPerYear: full.taken / yrs,
    takenExpR: full.taken ? full.takenR / full.taken : NaN,
  };
}

export const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
export function tStat(x: number[]): number {
  const n = x.length;
  if (n < 3) return NaN;
  const m = mean(x);
  const v = x.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return v > 0 ? m / Math.sqrt(v / n) : NaN;
}
export const pf = (x: number[]) => {
  const w = x.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const l = -x.filter((r) => r <= 0).reduce((a, b) => a + b, 0);
  return l > 0 ? w / l : NaN;
};
export const fmtR = (x: number) => (Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${x.toFixed(3)}R` : "   –   ");
export const pc = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%`.padStart(4) : "  – ");

export const tradeKey = (t: { sym: string; signalDate: string }) => `${t.sym}|${t.signalDate}`;

/** Én sammenhængende kørsel uden target: hvor meget R kommer der gennem kontoens plads(er) pr. år? */
export function throughput(u: Universe, T: Trade[], priority: PortfolioConfig["priority"], cfg: PortfolioConfig = LIVE_CFG) {
  const start = `${u.first}-01`;
  const tr = T.filter((t) => u.pairs[t.sym] && t.entryDate >= start).sort((a, b) => (a.entryDate < b.entryDate ? -1 : 1));
  const bars = Object.fromEntries(Object.entries(u.bars).map(([s, b]) => [s, b.filter((x) => x.d >= start)]));
  const r = simulatePortfolio(tr, bars, u.pairs, u.usd, { ...cfg, phases: [1e6, 1e6], passTpBufPct: undefined, priority });
  const yrs = (Date.parse(END) - Date.parse(start)) / YEAR_MS;
  const rs = r.takenList.map((t) => t.r);
  return { perYear: rs.length / yrs, expR: mean(rs), rPerYear: rs.reduce((a, b) => a + b, 0) / yrs };
}

/** Gennemsnit over tilfældige valg blandt samtidige signaler (deterministisk seed). */
export function throughputRandom(u: Universe, T: Trade[], runs = 40, seed0 = 7) {
  let seed = seed0;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const R: ReturnType<typeof throughput>[] = [];
  for (let i = 0; i < runs; i++) {
    const key = new Map(T.map((t) => [tradeKey(t), rnd()]));
    R.push(throughput(u, T, (t) => key.get(tradeKey(t))!));
  }
  const rr = R.map((q) => q.rPerYear).sort((a, b) => a - b);
  return { perYear: mean(R.map((q) => q.perYear)), expR: mean(R.map((q) => q.expR)), rPerYear: mean(rr), p10: rr[Math.floor(runs * 0.1)], p90: rr[Math.floor(runs * 0.9)] };
}

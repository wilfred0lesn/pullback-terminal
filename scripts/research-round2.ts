// Runde 2: kun risikostørrelse og univers — signalet (C1) er låst efter hold-out.
// Finder den størrelse, der overlever ekstrem gap-stress uden FTMO-brud, og måler, hvad det
// koster i tid til funded. Kør:  npx tsx scripts/research-round2.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, HOLDOUT_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar } from "../src/lib/quant/engine";
import { simulateChallenge } from "../src/lib/quant/montecarlo";
import { simulatePortfolio, type PortfolioConfig } from "../src/lib/research/portfolio";

const ROOT = join(import.meta.dirname, "..");
const PROTO = JSON.parse(readFileSync(join(ROOT, "research", "protocol.json"), "utf8"));
const RES1 = JSON.parse(readFileSync(join(ROOT, "research", "results-holdout.json"), "utf8"));
const C1 = PROTO.candidates.C1;
const EDGE = RES1.holdout.C1.m as number; // hold-out-estimeret edge, låst

const load = (f: string) => {
  const raw = JSON.parse(readFileSync(join(ROOT, ".data", f), "utf8")) as Record<string, Bar[]>;
  return Object.fromEntries(Object.entries(raw).map(([s, r]) => [s, r.map((x) => ({ d: x.d, o: x.o, h: x.h, l: x.l, c: x.c }))]));
};
const TRAIN = load("bars.json");
const HOLD = load("bars-holdout.json");
const ALL = { ...TRAIN, ...HOLD };
const params = (sym: string): EngineParams => ({
  ...DEFAULT_PARAMS,
  zIn: C1.zIn,
  stopAtr: C1.stopAtr,
  exitLen: C1.exitLen,
  regimeThr: C1.regimeThr,
  costPips: PROTO.costs.spreadCommissionPipsPerSide[sym],
  swapPipsPerNight: PROTO.costs.swapPipsPerNight,
  stopSlipPips: PROTO.costs.stopSlippagePips,
  btStart: "2000-01-01",
});
const trades = (bars: Record<string, Bar[]>, specs: SymbolSpec[]) =>
  specs.flatMap((s) => (bars[s.sym] ? runEngine(s.sym, bars[s.sym], s.pip, params(s.sym)).trades.filter((t) => t.counted) : []));

// USD pr. enhed quote-valuta
function makeUsd(specs: SymbolSpec[]) {
  const ser = (sym: string) => {
    const b = ALL[sym];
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
    ({ USD: 1, JPY: 1 / r.USDJPY(d), CHF: 1 / r.USDCHF(d), CAD: 1 / r.USDCAD(d), GBP: r.GBPUSD(d), EUR: r.EURUSD(d), AUD: r.AUDUSD(d), NZD: d >= ALL.NZDUSD[0].d ? r.NZDUSD(d) : r.AUDUSD(d) * 0.93 })[q[sym]] ?? NaN;
}

const universes: { name: string; specs: SymbolSpec[]; bars: Record<string, Bar[]>; from: string }[] = [
  { name: "10 par (nuværende)", specs: SYMBOLS, bars: TRAIN, from: "2013-05-01" },
  { name: "20 par (inkl. hold-out-parrene)", specs: [...SYMBOLS, ...HOLDOUT_SYMBOLS], bars: ALL, from: "2020-03-01" },
];

const base: PortfolioConfig = { acctSize: 100000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 2, currencyRule: true, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5] };
const grid: Partial<PortfolioConfig>[] = [];
for (const capPct of [0.0075, 0.01, 0.0125, 0.015, 0.02])
  for (const maxOpen of [2, 3])
    for (const kCush of [0.5, 0.33, 0.25]) grid.push({ capPct, maxOpen, kCush });

interface Row {
  universe: string;
  capPct: number;
  maxOpen: number;
  kCush: number;
  tpy: number;
  breaches: number;
  breachesHist: number;
  breachesExtreme: number;
  worstDay: number;
  worstDayExtreme: number;
  dead: number;
  funded: number;
  years: number;
  p1: number;
  p2: number;
}
const rows: Row[] = [];
for (const u of universes) {
  const usd = makeUsd(u.specs);
  const pairs = Object.fromEntries(u.specs.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
  // Tidsorden er vigtig: Monte Carlo trækker blokke af på hinanden følgende handler
  const all = trades(u.bars, u.specs)
    .filter((t) => t.entryDate >= u.from)
    .sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : 0));
  const bars = Object.fromEntries(Object.entries(u.bars).map(([s, b]) => [s, b.filter((x) => x.d >= u.from)]));
  const years = (Date.parse(all.reduce((m, t) => (t.exitDate > m ? t.exitDate : m), "0")) - Date.parse(u.from)) / 31557600000;
  for (const g of grid) {
    const cfg = { ...base, ...g };
    const plain = simulatePortfolio(all, bars, pairs, usd, cfg);
    const hist = simulatePortfolio(all, bars, pairs, usd, { ...cfg, gapStressR: RES1.train.gap.max });
    const extreme = simulatePortfolio(all, bars, pairs, usd, { ...cfg, gapStressR: 1.0 });
    // Effektiv handelsfrekvens = tagne handler pr. år under reglerne
    const tpy = plain.taken / years;
    // Monte Carlo under hold-out-edge med historisk risiko pr. lot på handelstidspunktet
    const samples = all.map((t) => ({ r: t.r, rpl: t.dist * usd(t.sym, t.entryDate) * 100000 }));
    const mean = samples.reduce((a, s) => a + s.r, 0) / samples.length;
    const shifted = samples.map((s) => ({ ...s, r: s.r - mean + EDGE }));
    const mcBase = { acctSize: 100000, balance: 100000, maxLossPct: 10, safetyUsd: 150, kCush: cfg.kCush, capPct: cfg.capPct, lotStep: 0.01, samples: shifted, tradesPerYear: tpy, horizon: Math.round(8 * tpy), paths: 3000, block: 8, keep: 0 };
    const p1 = simulateChallenge({ ...mcBase, targetPct: 10, seed: 41 });
    const p2 = simulateChallenge({ ...mcBase, targetPct: 5, seed: 42 });
    rows.push({
      universe: u.name,
      capPct: cfg.capPct,
      maxOpen: cfg.maxOpen,
      kCush: cfg.kCush,
      tpy,
      breaches: plain.breaches,
      breachesHist: hist.breaches,
      breachesExtreme: extreme.breaches,
      worstDay: plain.worstDayPct,
      worstDayExtreme: extreme.worstDayPct,
      dead: plain.dead,
      funded: p1.pPass * p2.pPass,
      years: (p1.medTradesToPass + p2.medTradesToPass) / tpy,
      p1: p1.pPass,
      p2: p2.pPass,
    });
  }
}

const robust = rows.filter((r) => r.breaches === 0 && r.breachesHist === 0 && r.breachesExtreme === 0);
const f = (x: number, d = 2) => x.toFixed(d);
console.log(`Hold-out-edge (låst): ${EDGE >= 0 ? "+" : ""}${EDGE.toFixed(3)}R · ${rows.length} kombinationer · ${robust.length} uden brud selv ved ekstrem gap-stress\n`);
console.log("univers                          loft   maks kCush  handl/år  brud(norm/hist/ekstr)  værste dag(ekstr)  P(funded)  median år");
for (const r of rows) {
  if (!(r.maxOpen === 2 || r.capPct <= 0.01)) continue;
  console.log(`${r.universe.padEnd(32)} ${f(r.capPct * 100, 2).padStart(5)} %  ${r.maxOpen}    ${f(r.kCush)}   ${f(r.tpy, 0).padStart(5)}     ${r.breaches}/${r.breachesHist}/${r.breachesExtreme}                ${f(r.worstDayExtreme, 1).padStart(4)} %          ${f(r.funded * 100, 0).padStart(3)} %     ${f(r.years, 1)}`);
}
const best = (u: string) =>
  robust.filter((r) => r.universe === u).sort((a, b) => (a.years <= 1.5 && a.funded >= 0.6 ? 0 : 1) - (b.years <= 1.5 && b.funded >= 0.6 ? 0 : 1) || b.funded - a.funded || a.years - b.years)[0];
const pick10 = best("10 par (nuværende)");
const pick20 = best("20 par (inkl. hold-out-parrene)");
console.log("\nBedste gap-robuste (10 par):", JSON.stringify(pick10));
console.log("Bedste gap-robuste (20 par):", JSON.stringify(pick20));
writeFileSync(join(ROOT, "research", "results-round2.json"), JSON.stringify({ generated: new Date().toISOString(), edge: EDGE, rows, pick10, pick20 }, null, 1));
console.log("skrev research/results-round2.json");

// Hvor ofte blev en ny 100k-challenge funded, afhængigt af hvornår den blev startet?
// Én challenge pr. startmåned (fase 1 +10 %, fase 2 +5 %), historiske handler i den rigtige rækkefølge.
// Kør:  npx tsx scripts/rolling-starts.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { C0_PARAMS, DEFAULT_PARAMS, HOLDOUT_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar } from "../src/lib/quant/engine";
import { simulatePortfolio, type PortfolioConfig } from "../src/lib/research/portfolio";

const ROOT = join(import.meta.dirname, "..");
const PROTO = JSON.parse(readFileSync(join(ROOT, "research", "protocol.json"), "utf8"));
const load = (f: string) => {
  const raw = JSON.parse(readFileSync(join(ROOT, ".data", f), "utf8")) as Record<string, Bar[]>;
  return Object.fromEntries(Object.entries(raw).map(([s, r]) => [s, r.map((x) => ({ d: x.d, o: x.o, h: x.h, l: x.l, c: x.c }))]));
};
const TRAIN = load("bars.json");
const HOLD = load("bars-holdout.json");
const ALL = { ...TRAIN, ...HOLD };

const realistic = (p: EngineParams, sym: string): EngineParams => ({
  ...p,
  costPips: PROTO.costs.spreadCommissionPipsPerSide[sym],
  swapPipsPerNight: PROTO.costs.swapPipsPerNight,
  stopSlipPips: PROTO.costs.stopSlippagePips,
  btStart: "2000-01-01",
});
const trades = (bars: Record<string, Bar[]>, specs: SymbolSpec[], p: EngineParams) =>
  specs
    .flatMap((s) => (bars[s.sym] ? runEngine(s.sym, bars[s.sym], s.pip, realistic(p, s.sym)).trades.filter((t) => t.counted) : []))
    .sort((a, b) => (a.entryDate < b.entryDate ? -1 : 1));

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

interface Outcome {
  start: string;
  result: "funded" | "brud" | "død" | "ikke færdig";
  years: number;
}

function rolling(name: string, specs: SymbolSpec[], bars: Record<string, Bar[]>, p: EngineParams, cfg: PortfolioConfig, firstStart: string, lastStart: string) {
  const all = trades(bars, specs, p);
  const usd = makeUsd(specs);
  const pairs = Object.fromEntries(specs.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
  const out: Outcome[] = [];
  const [y0, m0] = firstStart.split("-").map(Number);
  for (let k = 0; ; k++) {
    const y = y0 + Math.floor((m0 - 1 + k) / 12);
    const m = ((m0 - 1 + k) % 12) + 1;
    const start = `${y}-${String(m).padStart(2, "0")}-01`;
    if (start > lastStart) break;
    const tr = all.filter((t) => t.entryDate >= start);
    const b = Object.fromEntries(Object.entries(bars).map(([s, list]) => [s, list.filter((x) => x.d >= start)]));
    const r = simulatePortfolio(tr, b, pairs, usd, cfg);
    const c = r.challenges;
    const days = (d: string) => (Date.parse(d) - Date.parse(start)) / 86400000 / 365.25;
    if (c.length >= 2 && c[0].result === "pass" && c[1].result === "pass") out.push({ start, result: "funded", years: days(c[1].end) });
    else if (c.length && c[0].result !== "pass") out.push({ start, result: c[0].result === "dead" ? "død" : "brud", years: days(c[0].end) });
    else if (c.length >= 2 && c[1].result !== "pass") out.push({ start, result: c[1].result === "dead" ? "død" : "brud", years: days(c[1].end) });
    else out.push({ start, result: "ikke færdig", years: NaN });
  }
  const n = out.length;
  // Kun startmåneder med mindst y års data bagefter tæller med (ellers kan de ikke nå det)
  const END = Date.parse("2026-11-13");
  const eligible = (y: number) => out.filter((o) => Date.parse(o.start) + y * 365.25 * 86400000 <= END);
  const within = (y: number) => {
    const e = eligible(y);
    return e.length ? e.filter((o) => o.result === "funded" && o.years <= y).length / e.length : NaN;
  };
  const funded = out.filter((o) => o.result === "funded");
  const med = funded.length ? [...funded].sort((a, b) => a.years - b.years)[Math.floor(funded.length / 2)].years : NaN;
  const pc = (x: number) => `${(x * 100).toFixed(0)} %`.padStart(5);
  console.log(`\n${name}  (${n} startmåneder ${firstStart.slice(0, 7)} → ${lastStart.slice(0, 7)})`);
  console.log(`  funded inden 1 år ${pc(within(1))} (n=${eligible(1).length}) · 2 år ${pc(within(2))} (n=${eligible(2).length}) · 3 år ${pc(within(3))} (n=${eligible(3).length}) · 5 år ${pc(within(5))} (n=${eligible(5).length}) · median for dem der blev funded ${med.toFixed(1)} år`);
  console.log(`  brud ${pc(out.filter((o) => o.result === "brud").length / n)} · død buffer ${pc(out.filter((o) => o.result === "død").length / n)} · aldrig færdig ${pc(out.filter((o) => o.result === "ikke færdig").length / n)}`);
  // Pr. startår
  const byYear = new Map<string, Outcome[]>();
  for (const o of out) byYear.set(o.start.slice(0, 4), [...(byYear.get(o.start.slice(0, 4)) ?? []), o]);
  console.log("  pr. startår (funded / starter, median år): " + [...byYear.entries()].map(([y, l]) => {
    const f = l.filter((o) => o.result === "funded");
    const md = f.length ? [...f].sort((a, b) => a.years - b.years)[Math.floor(f.length / 2)].years.toFixed(1) : "–";
    return `${y}: ${f.length}/${l.length} (${md})`;
  }).join(" · "));
  SUMMARY.push({ name, starts: n, w1: within(1), w2: within(2), w3: within(3), w5: within(5), n3: eligible(3).length, n5: eligible(5).length, median: med, breach: out.filter((o) => o.result === "brud").length / n, dead: out.filter((o) => o.result === "død").length / n });
  return out;
}
const SUMMARY: Record<string, unknown>[] = [];

const NEW: PortfolioConfig = { acctSize: 100000, kCush: 0.25, capPct: 0.02, safetyPct: 0.0015, maxOpen: 2, currencyRule: true, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5] };
const OLD: PortfolioConfig = { ...NEW, kCush: 0.5, capPct: 0.01, maxOpen: 3, currencyRule: false };

rolling("NYT SCRIPT · dine 10 par (in-sample: C1 er valgt på disse data)", SYMBOLS, TRAIN, DEFAULT_PARAMS, NEW, "2013-06", "2024-11");
rolling("NYT SCRIPT · 10 nye par (uden for stikprøven)", HOLDOUT_SYMBOLS, HOLD, DEFAULT_PARAMS, NEW, "2020-06", "2024-11");
rolling("NYT SCRIPT · alle 20 par", [...SYMBOLS, ...HOLDOUT_SYMBOLS], ALL, DEFAULT_PARAMS, NEW, "2020-06", "2024-11");
rolling("GAMMELT SCRIPT · dine 10 par", SYMBOLS, TRAIN, C0_PARAMS, OLD, "2013-06", "2024-11");

writeFileSync(join(ROOT, "research", "rolling-starts.json"), JSON.stringify(SUMMARY, null, 1));

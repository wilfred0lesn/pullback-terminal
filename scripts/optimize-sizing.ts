// Optimering af risikoregler for hurtigere FTMO-funding — signalet (C1) er uændret.
// Mål: andel challenges der bliver funded inden 2 år, startet hver måned på den faktiske historik.
// Krav: 0 FTMO-brud i alle starter, både normalt og når hvert stop koster 1R ekstra (ekstrem gap),
// på både 10 og 20 par. Kør:  npx tsx scripts/optimize-sizing.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, HOLDOUT_SYMBOLS, SYMBOLS, type EngineParams, type SymbolSpec } from "../src/lib/config";
import { runEngine, type Bar, type Trade } from "../src/lib/quant/engine";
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
const END = "2026-11-13";

const params = (sym: string): EngineParams => ({
  ...DEFAULT_PARAMS,
  costPips: PROTO.costs.spreadCommissionPipsPerSide[sym],
  swapPipsPerNight: PROTO.costs.swapPipsPerNight,
  stopSlipPips: PROTO.costs.stopSlippagePips,
  btStart: "2000-01-01",
});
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

interface Universe {
  name: string;
  specs: SymbolSpec[];
  trades: Trade[];
  usd: (s: string, d: string) => number;
  pairs: Record<string, { base: string; quote: string }>;
  starts: { start: string; trades: Trade[]; bars: Record<string, Bar[]> }[];
}
function universe(name: string, specs: SymbolSpec[], bars: Record<string, Bar[]>, first: string, last: string): Universe {
  const trades = specs
    .flatMap((s) => (bars[s.sym] ? runEngine(s.sym, bars[s.sym], s.pip, params(s.sym)).trades.filter((t) => t.counted) : []))
    .sort((a, b) => (a.entryDate < b.entryDate ? -1 : 1));
  const starts: Universe["starts"] = [];
  const [y0, m0] = first.split("-").map(Number);
  for (let k = 0; ; k++) {
    const y = y0 + Math.floor((m0 - 1 + k) / 12);
    const m = ((m0 - 1 + k) % 12) + 1;
    const start = `${y}-${String(m).padStart(2, "0")}-01`;
    if (start > last) break;
    starts.push({
      start,
      trades: trades.filter((t) => t.entryDate >= start),
      bars: Object.fromEntries(specs.filter((s) => bars[s.sym]).map((s) => [s.sym, bars[s.sym].filter((x) => x.d >= start)])),
    });
  }
  return { name, specs, trades, usd: makeUsd(specs), pairs: Object.fromEntries(specs.map((s) => [s.sym, { base: s.base, quote: s.quote }])), starts };
}

const U10 = universe("10 par", SYMBOLS, TRAIN, "2013-06", "2024-11");
const U20 = universe("20 par", [...SYMBOLS, ...HOLDOUT_SYMBOLS], ALL, "2020-06", "2024-11");
// Som terminalen handler: pass-TP ($50 over target på 100k) og FTMO's dagligt-tab-regel (saldo ved midnat).
const BASE: PortfolioConfig = { acctSize: 100000, kCush: 0.25, capPct: 0.02, safetyPct: 0.0015, maxOpen: 2, currencyRule: true, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5], passTpBufPct: 0.0005, dayLossBase: "balance" };
const CAPS = [0.015, 0.0175, 0.02, 0.0225, 0.024, 0.025, 0.0275, 0.03];
const KS = [0.2, 0.25, 0.33];
const HEATS: (number | null)[] = [null, 0.0225, 0.024, 0.03];

function evaluate(u: Universe, cfg: PortfolioConfig) {
  let breaches = 0;
  let breachesX = 0;
  let dead = 0;
  const xEvents = new Map<string, string>();
  const yrs: number[] = [];
  const within = { 1: [0, 0], 2: [0, 0], 3: [0, 0] } as Record<number, [number, number]>;
  for (const s of u.starts) {
    const r = simulatePortfolio(s.trades, s.bars, u.pairs, u.usd, cfg);
    const x = simulatePortfolio(s.trades, s.bars, u.pairs, u.usd, { ...cfg, gapStressR: 1.0 });
    const c = r.challenges;
    const firstTwo = c.slice(0, 2);
    if (firstTwo.some((q) => q.result === "fail-daily" || q.result === "fail-maxloss")) breaches++;
    if (firstTwo.some((q) => q.result === "dead")) dead++;
    const xb = x.challenges.slice(0, 2).find((q) => q.result === "fail-daily" || q.result === "fail-maxloss");
    if (xb) {
      breachesX++;
      xEvents.set(xb.end, xb.result);
    }
    const funded = c.length >= 2 && c[0].result === "pass" && c[1].result === "pass";
    const t = funded ? (Date.parse(c[1].end) - Date.parse(s.start)) / 31557600000 : Infinity;
    if (funded) yrs.push(t);
    for (const h of [1, 2, 3]) {
      if (Date.parse(s.start) + h * 31557600000 > Date.parse(END)) continue;
      within[h][1]++;
      if (t <= h) within[h][0]++;
    }
  }
  yrs.sort((a, b) => a - b);
  return {
    w1: within[1][0] / within[1][1],
    w2: within[2][0] / within[2][1],
    w3: within[3][1] ? within[3][0] / within[3][1] : NaN,
    median: yrs.length ? yrs[Math.floor(yrs.length / 2)] : NaN,
    breaches,
    breachesX,
    dead,
    xEvents: [...xEvents].map(([d, r]) => `${d} ${r}`).sort(),
  };
}

if (process.argv[2] === "probe") {
  const show = (name: string, cfg: PortfolioConfig) => {
    for (const u of [U20, U10]) {
      const e = evaluate(u, cfg);
      console.log(`${name.padEnd(44)} ${u.name}: 1 år ${(e.w1 * 100).toFixed(0)}% · 2 år ${(e.w2 * 100).toFixed(0)}% · 3 år ${(e.w3 * 100).toFixed(0)}% · median ${e.median.toFixed(2)} år · brud ${e.breaches}/${e.breachesX} · ekstrem-hændelser: ${e.xEvents.join(", ") || "ingen"}`);
    }
  };
  const OLD = { passTpBufPct: undefined, dayLossBase: "equity" as const };
  const NEW = { capPct: 0.0225, maxOpen: 1, heatCapPct: 4850 / 2.15 / 100000 };
  for (const [tag, extra] of [["gammel model (uden pass-TP, equity)", OLD], ["FTMO-regler + pass-TP", {}], ["strengest (dagligt tab = max)", { dayLossBase: "max" as const }]] as const) {
    show(`NU  2 % · maks 2 · ${tag}`, { ...BASE, ...extra });
    show(`NY  2,25 % · maks 1 · ${tag}`, { ...BASE, ...NEW, ...extra });
  }
  process.exit(0);
}

interface Row {
  capPct: number;
  kCush: number;
  maxOpen: number;
  heat: number | null;
  u10: ReturnType<typeof evaluate>;
  u20: ReturnType<typeof evaluate>;
  feasible: boolean;
}
const rows: Row[] = [];
const t0 = Date.now();
for (const capPct of CAPS)
  for (const kCush of KS)
    for (const maxOpen of [1, 2, 3])
      for (const heat of HEATS) {
        if (heat !== null && heat >= capPct * maxOpen) continue; // loftet binder aldrig
        const cfg = { ...BASE, capPct, kCush, maxOpen, ...(heat !== null ? { heatCapPct: heat } : {}) };
        const u10 = evaluate(U10, cfg);
        const u20 = evaluate(U20, cfg);
        const feasible = u10.breaches + u10.breachesX + u20.breaches + u20.breachesX === 0;
        rows.push({ capPct, kCush, maxOpen, heat, u10, u20, feasible });
      }
const pc = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%`.padStart(4) : "  – ");
const label = (r: Row) => `loft ${(r.capPct * 100).toFixed(2)}% · buffer ${(r.kCush * 100).toFixed(0)}% · maks ${r.maxOpen} · samlet ${r.heat === null ? "–" : (r.heat * 100).toFixed(2) + "%"}`;
const cur = rows.find((r) => r.capPct === 0.02 && r.kCush === 0.25 && r.maxOpen === 2 && r.heat === null)!;
console.log(`${rows.length} kombinationer på ${((Date.now() - t0) / 1000).toFixed(0)} s · ${rows.filter((r) => r.feasible).length} uden brud\n`);
const line = (r: Row) =>
  `${label(r).padEnd(62)} 20 par: 1 år ${pc(r.u20.w1)} 2 år ${pc(r.u20.w2)} 3 år ${pc(r.u20.w3)} | 10 par: 2 år ${pc(r.u10.w2)} 3 år ${pc(r.u10.w3)} | brud ${r.u10.breaches + r.u20.breaches}/${r.u10.breachesX + r.u20.breachesX} død ${r.u10.dead + r.u20.dead}`;
console.log("NUVÆRENDE:");
console.log("  " + line(cur));
// Plateau-score: gennemsnit af den selv og dens naboer (loft ±1 trin, buffer ±1 trin), alle skal være uden brud
const caps = CAPS;
const ks = KS;
const find = (c: number, k: number, m: number, h: number | null) => rows.find((r) => r.capPct === c && r.kCush === k && r.maxOpen === m && r.heat === h);
const score = (r: Row) => r.u20.w2 + 0.5 * r.u10.w3;
const plateau = rows
  .filter((r) => r.feasible)
  .map((r) => {
    const ci = caps.indexOf(r.capPct);
    const ki = ks.indexOf(r.kCush);
    const nb = [
      [ci - 1, ki],
      [ci + 1, ki],
      [ci, ki - 1],
      [ci, ki + 1],
    ]
      .filter(([a, b]) => a >= 0 && a < caps.length && b >= 0 && b < ks.length)
      .map(([a, b]) => find(caps[a], ks[b], r.maxOpen, r.heat))
      .filter((x): x is Row => !!x);
    const allSafe = nb.every((x) => x.feasible);
    const avg = (score(r) + nb.reduce((s, x) => s + score(x), 0)) / (1 + nb.length);
    return { r, avg, allSafe };
  })
  .sort((a, b) => Number(b.allSafe) - Number(a.allSafe) || b.avg - a.avg);
console.log("\nBEDSTE UDEN BRUD (sorteret efter stabilt område — naboerne skal også være uden brud):");
for (const p of plateau.slice(0, 12)) console.log(`  ${p.allSafe ? "✓" : " "} ${line(p.r)}  · plateau ${(p.avg * 100).toFixed(0)}`);
console.log("\nHØJESTE ENKELTRESULTAT UANSET BRUD (til sammenligning):");
for (const r of [...rows].sort((a, b) => score(b) - score(a)).slice(0, 5)) console.log("  " + line(r));
writeFileSync(join(ROOT, "research", "sizing-optimization.json"), JSON.stringify({ generated: new Date().toISOString(), rows, current: cur, top: plateau.slice(0, 20).map((p) => ({ ...p.r, plateau: p.avg, allSafe: p.allSafe })) }, null, 1));
console.log("\nskrev research/sizing-optimization.json");

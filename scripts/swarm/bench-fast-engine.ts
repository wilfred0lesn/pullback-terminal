// Parity and speed of the fast research engine on the 20 live pairs.
// Run: npx tsx scripts/swarm/bench-fast-engine.ts [parity|rules|lengths|pairs]   (no argument = all four, one after another)
// Each section takes well under a minute on an idle machine and adds its part to `speed` in research/swarm-baseline.json.
// Run the timed sections (rules, lengths, pairs) one at a time. Stages are timed in process CPU time, which other
// programs disturb far less than wall time; totals are given in both.
// The sweeps exist to compare two implementations. Their strategy results are not reported on purpose:
// picking a winner here would be an unregistered parameter search.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import type { EngineParams } from "../../src/lib/config";
import { runEngine, type Trade } from "../../src/lib/quant/engine";
import { fastPortfolio, fastRunEngine, fastRunSeries, fastSimulateChallenge, fastTrades, materializeTrade, prepareMarket, prepareSeries, tableFromBuffer, TradeBuffer } from "../../src/lib/quant/fastEngine";
import { simulateChallenge, type McResult } from "../../src/lib/quant/montecarlo";
import { simulatePortfolio, type PortfolioResult } from "../../src/lib/research/portfolio";
import { ROOT } from "../round3-lib";
import { CFG, costPriority, COSTS, currentRiskPerLot, fastRolling, loadDatasets, mcInput, median, paramsOf, refRolling, refTrades, type Outcome } from "./common";

const SECTION = process.argv[2] ?? "all";
if (!["all", "parity", "rules", "lengths", "pairs"].includes(SECTION)) throw new Error(`Unknown section ${SECTION}`);
const ROUNDS = 1;
const d = loadDatasets().find((x) => x.id === "live20")!;
const rpl = currentRiskPerLot(d);
const MC_RATE = 21; // baseline one-slot rate on these pairs; fixed so every config does the same Monte Carlo work

type Over = Partial<EngineParams>;
/** 100 configs that leave the trend/ATR lengths alone (the usual rule sweep; favours the cache) */
const RULES: Over[] = [];
for (const zIn of [1, 1.25, 1.5, 1.75, 2]) for (const stopAtr of [1.5, 1.75, 2, 2.25, 2.5]) for (const exitLen of [5, 7, 9, 11]) RULES.push({ zIn, stopAtr, exitLen });
/** 100 configs where every config needs indicators the cache has not seen in that combination */
const LENGTHS: Over[] = Array.from({ length: 100 }, (_, i) => ({ volLen: 20 + i, lb1: 10 + (i % 20), lb2: 40 + i, lb3: 100 + i, meanLen: 5 + (i % 15), atrLen: 8 + (i % 25), exitLen: 3 + (i % 12), regimeThr: 0.2 + (i % 5) / 20, maxBars: 5 + (i % 10) }));

type Stage = "engine" | "portfolio" | "rolling" | "monteCarlo";
const STAGES: Stage[] = ["engine", "portfolio", "rolling", "monteCarlo"];
interface Eval {
  trades: Trade[] | null;
  portfolio: PortfolioResult;
  rolling: Outcome[];
  mc: McResult;
}
interface Sweep {
  ms: number;
  cpuMs: number;
  prepMs: number;
  stage: Record<Stage, number>;
  evals: Eval[];
}
const cpuSince = (c: NodeJS.CpuUsage) => (process.cpuUsage(c).user + process.cpuUsage(c).system) / 1000;
const cpuNow = () => {
  const c = process.cpuUsage();
  return (c.user + c.system) / 1000;
};
const cfgLive = { ...CFG, priority: costPriority(d) };
const zero = () => ({ engine: 0, portfolio: 0, rolling: 0, monteCarlo: 0 });
const mcOf = (r: { r: number; rpl: number }[]) => mcInput(r, MC_RATE, 2);

function reference(configs: Over[], keep: boolean): Sweep {
  const stage = zero();
  const evals: Eval[] = [];
  const cpu = process.cpuUsage();
  const t0 = performance.now();
  for (const over of configs) {
    const a = cpuNow();
    const trades = refTrades(d, over);
    const b = cpuNow();
    const portfolio = simulatePortfolio(trades, d.bars, d.pairs, d.usd, cfgLive);
    const c = cpuNow();
    const rolling = refRolling(d, trades, cfgLive);
    const e = cpuNow();
    const mc = simulateChallenge(mcOf(trades.map((t) => ({ r: t.r, rpl: rpl[t.sym] }))));
    const f = cpuNow();
    stage.engine += b - a;
    stage.portfolio += c - b;
    stage.rolling += e - c;
    stage.monteCarlo += f - e;
    if (keep) evals.push({ trades, portfolio, rolling, mc });
  }
  return { ms: performance.now() - t0, cpuMs: cpuSince(cpu), prepMs: 0, stage, evals };
}

/** full = every output of the reference (equity curve, taken trades, quantile bands); otherwise metrics only */
function fast(configs: Over[], full: boolean, keep: boolean): Sweep {
  const stage = zero();
  const evals: Eval[] = [];
  const cpu = process.cpuUsage();
  const t0 = performance.now();
  // Cold start: preparation and an empty indicator cache are part of every sweep
  const series = d.specs.map((s) => prepareSeries(s.sym, d.bars[s.sym]));
  const mk = prepareMarket(d.bars, d.pairs, d.usd);
  const buf = new TradeBuffer(series.reduce((a, s) => a + s.n, 0));
  const pipCost = d.specs.map((s) => 2 * COSTS[s.sym] * s.pip);
  const prepMs = performance.now() - t0;
  for (const over of configs) {
    const a = cpuNow();
    let trades: Trade[] | null = null;
    buf.n = 0;
    d.specs.forEach((s, i) => fastTrades(series[i], s.pip, paramsOf(s.sym, over), buf, i));
    if (full) {
      trades = [];
      for (let k = 0; k < buf.n; k++) if (buf.counted[k]) trades.push(materializeTrade(buf, k, series[buf.sym[k]]));
    }
    const b = cpuNow();
    const tb = tableFromBuffer(mk, buf, (k) => pipCost[buf.sym[k]] / buf.dist[k]);
    const portfolio = fastPortfolio(mk, tb, cfgLive, full ? { trades: trades! } : { noEquity: true });
    const c = cpuNow();
    const rolling = fastRolling(d, mk, tb, cfgLive);
    const e = cpuNow();
    const samples: { r: number; rpl: number }[] = [];
    for (let k = 0; k < buf.n; k++) if (buf.counted[k]) samples.push({ r: buf.r[k], rpl: rpl[d.specs[buf.sym[k]].sym] });
    const mc = fastSimulateChallenge(mcOf(samples), !full);
    const f = cpuNow();
    stage.engine += b - a;
    stage.portfolio += c - b;
    stage.rolling += e - c;
    stage.monteCarlo += f - e;
    if (keep) evals.push({ trades, portfolio, rolling, mc });
  }
  return { ms: performance.now() - t0, cpuMs: cpuSince(cpu), prepMs, stage, evals };
}

const strip = (e: Eval) => ({ ...e, trades: null, portfolio: { ...e.portfolio, equity: [], takenList: [] }, mc: { ...e.mc, bands: [] } });

// ── Parity (untimed). deepStrictEqual compares numbers with Object.is: no tolerance, NaN = NaN, -0 ≠ 0 ──────
let maxDiff = 0;
let numbers = 0;
const NUM = ["entryPx", "stop", "dist", "exitPx", "r", "bars"] as const;
function engineParity(configs: Over[]) {
  let trades = 0;
  for (const over of [{}, ...configs]) {
    for (const s of d.specs) {
      const p = paramsOf(s.sym, over);
      const a = runEngine(s.sym, d.bars[s.sym], s.pip, p);
      const b = fastRunEngine(s.sym, d.bars[s.sym], s.pip, p);
      a.trades.forEach((t, i) => {
        for (const k of NUM) {
          maxDiff = Math.max(maxDiff, Math.abs(t[k] - b.trades[i][k]));
          numbers++;
        }
      });
      assert.deepStrictEqual(b, a, `${s.sym} ${JSON.stringify(over)}`);
      trades += a.trades.length;
    }
  }
  return { engineRuns: (configs.length + 1) * d.specs.length, trades };
}
function parity() {
  const defaults = d.specs.map((s) => {
    const a = runEngine(s.sym, d.bars[s.sym], s.pip, paramsOf(s.sym));
    assert.deepStrictEqual(fastRunEngine(s.sym, d.bars[s.sym], s.pip, paramsOf(s.sym)), a);
    return { sym: s.sym, trades: a.trades.length, identical: true };
  });
  return { defaultParamsBySymbol: defaults, rules: engineParity(RULES), lengths: engineParity(LENGTHS), numbersCompared: numbers, maxAbsDiff: maxDiff };
}

// ── Speed, plus parity of every portfolio, rolling start and Monte Carlo result from the timed reference sweep.
// Fast sweeps run three times per reference round, before and after it; medians over all runs.
const round = (x: number, k = 2) => Number(x.toFixed(k));
function timed(configs: Over[]) {
  const runs = { reference: [] as Sweep[], fastFull: [] as Sweep[], fastMetrics: [] as Sweep[] };
  for (let i = 0; i < ROUNDS; i++) {
    const fastRound = (keep: boolean) => {
      runs.fastFull.push(fast(configs, true, keep));
      runs.fastMetrics.push(fast(configs, false, keep));
    };
    fastRound(false);
    const ref = reference(configs, true);
    runs.reference.push(ref);
    fastRound(false);
    fastRound(true);
    ref.evals.forEach((r, k) => {
      assert.deepStrictEqual(runs.fastFull.at(-1)!.evals[k], r, `full ${JSON.stringify(configs[k])}`);
      assert.deepStrictEqual(runs.fastMetrics.at(-1)!.evals[k], strip(r), `metrics ${JSON.stringify(configs[k])}`);
    });
  }
  const rolls = runs.reference[0].evals[0].rolling.length;
  const sum = (x: Sweep[]) => ({ medianMs: round(median(x.map((r) => r.ms))), medianCpuMs: round(median(x.map((r) => r.cpuMs))), allMs: x.map((r) => round(r.ms)), prepMs: round(median(x.map((r) => r.prepMs))), stageCpuMs: Object.fromEntries(STAGES.map((s) => [s, round(median(x.map((r) => r.stage[s])))])) as Record<Stage, number> });
  const reference_ = sum(runs.reference);
  const fastFull = sum(runs.fastFull);
  const fastMetrics = sum(runs.fastMetrics);
  const ratio = (f: typeof fastFull) => ({ totalWall: round(reference_.medianMs / f.medianMs), totalCpu: round(reference_.medianCpuMs / f.medianCpuMs), ...Object.fromEntries(STAGES.map((s) => [s, round(reference_.stageCpuMs[s] / f.stageCpuMs[s])])) });
  return { configs: configs.length, parity: { identical: true, portfolioRuns: configs.length, rollingRuns: configs.length * rolls, monteCarloRuns: configs.length }, reference: reference_, fastFull, fastMetrics, speedupFull: ratio(fastFull), speedupMetrics: ratio(fastMetrics) };
}

/** One evaluation of the 20 pairs with the live parameters, complete EngineResult objects */
function twentyPairs() {
  const time = (f: () => void) => {
    for (let i = 0; i < 20; i++) f(); // warm up the compiler
    const t = cpuNow();
    for (let i = 0; i < 100; i++) f();
    return round((cpuNow() - t) / 100, 3);
  };
  const p = d.specs.map((s) => paramsOf(s.sym));
  const series = d.specs.map((s) => prepareSeries(s.sym, d.bars[s.sym]));
  const buf = new TradeBuffer(series.reduce((a, s) => a + s.n, 0));
  const reference = time(() => d.specs.forEach((s, i) => runEngine(s.sym, d.bars[s.sym], s.pip, p[i])));
  const cold = time(() => d.specs.forEach((s, i) => fastRunSeries(prepareSeries(s.sym, d.bars[s.sym]), s.pip, p[i])));
  const dropIn = time(() => d.specs.forEach((s, i) => fastRunEngine(s.sym, d.bars[s.sym], s.pip, p[i])));
  const tradesOnly = time(() => {
    buf.n = 0;
    d.specs.forEach((s, i) => fastTrades(series[i], s.pip, p[i], buf, i));
  });
  return { unit: "CPU ms per evaluation, mean of 100 after 20 warm-up runs", referenceMs: reference, fastColdMs: cold, fastDropInWarmMs: dropIn, fastTradesOnlyWarmMs: tradesOnly, speedupCold: round(reference / cold), speedupDropInWarm: round(reference / dropIn), speedupTradesOnlyWarm: round(reference / tradesOnly) };
}

const load = () => round(loadavg()[0]);
const save = (key: string, value: object) => {
  const out = join(ROOT, "research", "swarm-baseline.json");
  const old = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
  const machine = `${cpus()[0].model}, ${cpus().length} cores, Node ${process.version}, single thread`;
  const workPerConfig = "20 pairs · 1 continuous portfolio · 67 rolling starts · 5000 Monte Carlo paths × 42 trades";
  writeFileSync(out, JSON.stringify({ ...old, speed: { ...old.speed, machine, dataset: d.file, workPerConfig, [key]: value } }, null, 1) + "\n");
  console.log(key, JSON.stringify(value, null, 1));
};
const want = (s: string) => SECTION === "all" || SECTION === s;
if (want("parity")) save("parity", parity());
for (const [name, configs] of [["rules", RULES], ["lengths", LENGTHS]] as const) {
  if (!want(name)) continue;
  const before = load();
  const r = timed(configs);
  save(name, { ...r, loadAverage1m: [before, load()] });
}
if (want("pairs")) save("pairs", { ...twentyPairs(), loadAverage1m: load() });

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PARAMS, LIVE_SYMBOLS, realisticParams, type EngineParams } from "../src/lib/config";
import { runEngine, type Bar, type Trade } from "../src/lib/quant/engine";
import {
  calendarFrom,
  fastPortfolio,
  fastRunEngine,
  fastSimulateChallenge,
  fastSimulatePortfolio,
  fastTrades,
  isWednesday,
  lotFloor,
  materializeTrade,
  prepareMarket,
  prepareSeries,
  tableFromTrades,
  TradeBuffer,
} from "../src/lib/quant/fastEngine";
import { simulateChallenge, type McInput } from "../src/lib/quant/montecarlo";
import { floorToStep } from "../src/lib/quant/sizing";
import { simulatePortfolio, type PortfolioConfig } from "../src/lib/research/portfolio";

// Synthetic bars (no market data in the repo). deepStrictEqual compares numbers with Object.is: no tolerance.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeBars(seed: number, n: number, px: number, pip: number): Bar[] {
  const r = rng(seed);
  const out: Bar[] = [];
  let c = px;
  let drift = 0;
  for (let t = Date.UTC(2018, 0, 1); out.length < n; t += 86400000) {
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6 || r() < 0.01) continue; // weekends and missing days
    if (r() < 0.02) drift = (r() - 0.5) * 0.004;
    const o = c * (1 + (r() < 0.05 ? (r() - 0.5) * 0.02 : 0)); // some gaps
    c = o * (1 + drift + (r() - 0.5) * 0.012);
    const round = (x: number) => Math.round(x / (pip / 10)) * (pip / 10);
    out.push({ d: new Date(t).toISOString().slice(0, 10), o: round(o), h: round(Math.max(o, c) * (1 + r() * 0.003)), l: round(Math.min(o, c) * (1 - r() * 0.003)), c: round(c) });
  }
  return out;
}
const BARS = Object.fromEntries(LIVE_SYMBOLS.map((s, i) => [s.sym, makeBars(i + 1, i % 3 ? 900 : 1300, s.quote === "JPY" ? 130 : 1.1, s.pip)]));
const PAIRS = Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
const QUOTE = Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, s.quote]));
const usd = (sym: string, d: string) => (QUOTE[sym] === "JPY" ? 0.0075 : QUOTE[sym] === "USD" ? 1 : 0.9 + Number(d.slice(8)) / 200);
const VARIANTS: Partial<EngineParams>[] = [
  {},
  { zIn: 0.5, stopAtr: 1, exitLen: 3, maxBars: 3 },
  { zIn: 0, regimeThr: 0, stopAtr: 0.5, maxBars: 1 },
  { lb1: 5, lb2: 15, lb3: 30, volLen: 21, meanLen: 7, atrLen: 9, exitLen: 12 },
  { lb1: 90, lb2: 30, lb3: 10, volLen: 1, meanLen: 1, atrLen: 1, exitLen: 1 },
  { btStart: "2020-06-01", swapPipsPerNight: 0, stopSlipPips: undefined, costPips: 0 },
];
const allTrades = (over: Partial<EngineParams>): Trade[] =>
  LIVE_SYMBOLS.flatMap((s) => runEngine(s.sym, BARS[s.sym], s.pip, { ...realisticParams(DEFAULT_PARAMS, s.sym), ...over }).trades.filter((t) => t.counted));
const TRADES = allTrades({ zIn: 0.8 });

test("fastRunEngine equals runEngine on all 20 live symbols", () => {
  let trades = 0;
  for (const s of LIVE_SYMBOLS)
    for (const v of VARIANTS) {
      const p = { ...realisticParams(DEFAULT_PARAMS, s.sym), ...v };
      const a = runEngine(s.sym, BARS[s.sym], s.pip, p);
      assert.deepStrictEqual(fastRunEngine(s.sym, BARS[s.sym], s.pip, p), a);
      trades += a.trades.length;
    }
  assert.ok(trades > 5000, `only ${trades} trades`);
});

test("every end state matches: short histories cut at each bar", () => {
  const seen = new Set<string>();
  for (const s of LIVE_SYMBOLS.slice(0, 4)) {
    const p = { ...realisticParams(DEFAULT_PARAMS, s.sym), zIn: 0.5, lb1: 5, lb2: 10, lb3: 20, volLen: 10 };
    for (let n = 0; n <= 400; n++) {
      const b = BARS[s.sym].slice(0, n);
      const a = runEngine(s.sym, b, s.pip, p);
      assert.deepStrictEqual(fastRunEngine(s.sym, b, s.pip, p), a);
      seen.add(`${a.state.pos}/${a.state.pendingExit}/${a.state.stoppedOut}`);
    }
  }
  assert.ok(seen.size >= 6, [...seen].join(" "));
});

test("changed bars and mutated results never leak through the cache", () => {
  const s = LIVE_SYMBOLS[1];
  const p = realisticParams(DEFAULT_PARAMS, s.sym);
  const bars = BARS[s.sym].map((b) => ({ ...b }));
  fastRunEngine(s.sym, bars, s.pip, p).z.fill(0);
  assert.deepStrictEqual(fastRunEngine(s.sym, bars, s.pip, p), runEngine(s.sym, bars, s.pip, p));
  bars[300].c *= 1.01;
  bars.push({ ...bars[bars.length - 1], d: "2030-01-02" });
  assert.deepStrictEqual(fastRunEngine(s.sym, bars, s.pip, p), runEngine(s.sym, bars, s.pip, p));
});

test("trade columns: several symbols appended to one buffer", () => {
  const series = LIVE_SYMBOLS.map((s) => prepareSeries(s.sym, BARS[s.sym]));
  const buf = new TradeBuffer(series.reduce((a, s) => a + s.n, 0));
  LIVE_SYMBOLS.forEach((s, i) => fastTrades(series[i], s.pip, { ...realisticParams(DEFAULT_PARAMS, s.sym), zIn: 0.8 }, buf, i));
  assert.deepStrictEqual(Array.from({ length: buf.n }, (_, k) => materializeTrade(buf, k, series[buf.sym[k]])), TRADES);
  assert.throws(() => fastTrades(series[0], 0.0001, DEFAULT_PARAMS, new TradeBuffer(10)));
});

const LIVE: PortfolioConfig = { acctSize: 10000, kCush: 0.25, capPct: 0.022, safetyPct: 0.0015, maxOpen: 1, currencyRule: true, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5], passTpBufPct: 0.0005, dayLossBase: "balance", heatCapPct: 0.022, gapAwareSizing: true };
const CONFIGS: Record<string, PortfolioConfig> = {
  live: LIVE,
  priority: { ...LIVE, priority: (t) => 1 / t.dist },
  gapStress: { ...LIVE, gapStressR: 1 },
  aggressive: { ...LIVE, kCush: 1, capPct: 0.06, maxOpen: 4, heatCapPct: undefined, gapAwareSizing: false, gapStressR: 0.5 },
  noCurrencyRule: { ...LIVE, maxOpen: 3, currencyRule: false, heatCapPct: 0.05, dayLossBase: "max" },
  oldModel: { ...LIVE, maxOpen: 2, passTpBufPct: undefined, dayLossBase: "equity" },
  funded: { ...LIVE, phases: [2, 1], maxOpen: 2, fundedPayout: { split: 0.8 } },
  smallBuffer: { ...LIVE, startBalance: 9110.65, phases: [5] },
  skipTooSmall: { ...LIVE, startBalance: 9030, deadOnSkip: false },
  oddLotStep: { ...LIVE, lotStep: 0.03, acctSize: 3000 },
};

test("fastSimulatePortfolio equals simulatePortfolio in every mode", () => {
  const results = new Set<string>();
  let payouts = 0;
  let clashes = 0;
  for (const [name, cfg] of Object.entries(CONFIGS)) {
    const a = simulatePortfolio(TRADES, BARS, PAIRS, usd, cfg);
    assert.deepStrictEqual(fastSimulatePortfolio(TRADES, BARS, PAIRS, usd, cfg), a, name);
    a.challenges.forEach((c) => results.add(c.result));
    payouts += a.payouts.length;
    clashes += a.skipped.currency;
  }
  assert.deepEqual([...results].sort(), ["dead", "fail-daily", "fail-maxloss", "pass"]);
  assert.ok(payouts > 0 && clashes > 0);
});

test("start index, end index, early stop and flat-day jumps equal the reference on filtered bars", () => {
  const mk = prepareMarket(BARS, PAIRS, usd);
  for (const [name, cfg] of Object.entries(CONFIGS)) {
    const tb = tableFromTrades(mk, TRADES, cfg.priority);
    for (const start of ["2018-01-01", "2018-09-01", "2019-05-01", "2020-12-01"]) {
      const cut = (to: string) => Object.fromEntries(Object.entries(BARS).map(([s, b]) => [s, b.filter((x) => x.d >= start && x.d <= to)]));
      const tr = TRADES.filter((t) => t.entryDate >= start);
      const from = calendarFrom(mk, start);
      const a = simulatePortfolio(tr, cut("9999"), PAIRS, usd, cfg);
      assert.deepStrictEqual(fastPortfolio(mk, tb, cfg, { from, trades: TRADES }), a, name);
      assert.deepStrictEqual(fastPortfolio(mk, tb, cfg, { from, noEquity: true }), { ...a, equity: [], takenList: [] }, name);
      const first = a.challenges[0];
      if (!first) continue;
      const one = simulatePortfolio(tr, cut(first.end), PAIRS, usd, cfg);
      const want = { ...one, equity: [], takenList: [] };
      assert.deepStrictEqual(fastPortfolio(mk, tb, cfg, { from, stopAfter: 1, noEquity: true }), want, name);
      assert.deepStrictEqual(fastPortfolio(mk, tb, cfg, { from, to: calendarFrom(mk, first.end) + 1, noEquity: true }), want, name);
    }
  }
});

test("lotFloor equals floorToStep", () => {
  const r = rng(5);
  for (const step of [1, 0.1, 0.01, 0.001, 0.03, 0.25]) {
    const f = lotFloor(step);
    for (const x of [NaN, -1, 0, step, step * 3, 0.29, 1.15, 1e6, Infinity]) assert.ok(Object.is(f(x), floorToStep(x, step)), `${x} / ${step}`);
    for (let i = 0; i < 20000; i++) {
      const x = r() * 10 ** Math.floor(r() * 6);
      assert.ok(Object.is(f(x), floorToStep(x, step)), `${x} / ${step}`);
    }
  }
});

test("isWednesday equals Date for every day 2000-2040", () => {
  for (let t = Date.UTC(2000, 0, 1); t < Date.UTC(2041, 0, 1); t += 86400000) {
    const x = new Date(t);
    assert.equal(isWednesday(x.toISOString().slice(0, 10)), x.getUTCDay() === 3);
  }
});

test("fastSimulateChallenge equals simulateChallenge", () => {
  const base: McInput = { balance: 10000, acctSize: 10000, targetPct: 10, maxLossPct: 10, safetyUsd: 15, kCush: 0.25, capPct: 0.022, lotStep: 0.01, samples: TRADES.slice(0, 300).map((t) => ({ r: t.r, rpl: t.dist * usd(t.sym, t.entryDate) * 1e5 })), tradesPerYear: 21, horizon: 60, paths: 1500, block: 8, seed: 20261113, keep: 12 };
  const cases: Partial<McInput>[] = [
    {},
    { balance: 9110.65, targetPct: 5 },
    { kCush: 1, capPct: 0.08, block: 1, seed: 7 },
    { targetPct: 1e6, horizon: 300, paths: 401 },
    { samples: base.samples.map((s) => ({ ...s, r: s.r - 0.2 })), paths: 7 },
    { samples: base.samples.map((s, i) => (i === 40 ? { ...s, r: NaN } : s)) },
    { samples: base.samples.slice(0, 10) },
    { paths: 1, horizon: 1 },
  ];
  for (const c of cases) {
    const inp = { ...base, ...c };
    const a = simulateChallenge(inp);
    assert.deepStrictEqual(fastSimulateChallenge(inp), a, JSON.stringify({ ...c, samples: undefined }));
    assert.deepStrictEqual(fastSimulateChallenge(inp, true), { ...a, bands: [], paths: [] });
  }
});

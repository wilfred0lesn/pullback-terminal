// Swarm worker 4 · independent audit of workers 1-3.
//   npx tsx scripts/swarm/audit-verify.ts             everything -> research/swarm-audit.json
//   npx tsx scripts/swarm/audit-verify.ts <section>   parity | leak | stress | master | rules | lengths
// Untimed sections run side by side. The two timed ones run alone afterwards, one at a time.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ACCOUNT, DEFAULT_PARAMS, FRESH_SYMBOLS, LIVE_SYMBOLS, type EngineParams, type SymbolSpec } from "../../src/lib/config";
import { runEngine, type Bar, type Trade } from "../../src/lib/quant/engine";
import { fastPortfolio, fastRunEngine, fastSimulateChallenge, fastTrades, materializeTrade, prepareMarket, prepareSeries, tableFromBuffer, TradeBuffer } from "../../src/lib/quant/fastEngine";
import { simulateChallenge } from "../../src/lib/quant/montecarlo";
import { simulatePortfolio } from "../../src/lib/research/portfolio";
import { LIVE_CFG, loadBars, makeUsd, ROOT } from "../round3-lib";
import { attempt, bootPaths, buildMarket, lotsFor, NOMINAL, plannedRisk, rng, type Costs, type Market, type Result, type Rule, type SimOpts } from "./audit-sim";
import { CFG, costPriority, COSTS, currentRiskPerLot, fastRolling, loadDatasets, mcInput, paramsOf, refRolling, refTrades } from "./common";
import { VARIANTS, variantTrades } from "./eval-entries";
import { buildStream, runExits, simulate, type ExitOpts } from "./exits-lib";

type Over = Partial<EngineParams>;
const ALL = [...LIVE_SYMBOLS, ...FRESH_SYMBOLS];
const PIPS = COSTS;
const BARS: Record<string, Bar[]> = { ...loadBars("bars-20live.json"), ...loadBars("bars-fresh.json") };
const usd = makeUsd(ALL, BARS);
const rd = (x: number, d = 3) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);
const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
const q = (x: number[], p: number) => { const s = [...x].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);

// ── Rules under audit ───────────────────────────────────────────────────────
const RULES = {
  base: { id: "base", name: "Baseline: 25% of buffer, cap 2.2%", k: 0.25, cap: LIVE_CFG.capPct },
  exact25: { id: "exact25", name: "Exact gap ceiling, 25% of buffer", k: 0.25, cap: "exact" },
  exact33: { id: "exact33", name: "Exact gap ceiling, 33% of buffer", k: 1 / 3, cap: "exact" },
  fast: { id: "fast", name: "App 'fast': 33% of buffer, cap 3%", k: 1 / 3, cap: 0.03 },
  fastRec: { id: "fastRec", name: "App 'fast' + 67% recovery under a third of the buffer", k: 1 / 3, lowK: 0.67, cap: 0.03 },
} satisfies Record<string, Rule>;
const MAIN: Rule[] = Object.values(RULES);

// ── Markets ─────────────────────────────────────────────────────────────────
const engineP = (sym: string, c: Costs, over: Over = {}): EngineParams => ({ ...DEFAULT_PARAMS, costPips: PIPS[sym] * c.spreadMult, swapPipsPerNight: c.swap, stopSlipPips: 0.5 * c.spreadMult, btStart: "2000-01-01", ...over });
const cache = new Map<string, Market>();
function market(specs: SymbolSpec[], c: Costs = NOMINAL, over: Over = {}, legacy = false): Market {
  const key = JSON.stringify([specs.map((s) => s.sym), c, over, legacy]);
  let m = cache.get(key);
  if (!m) {
    const tr = specs.flatMap((s) => runEngine(s.sym, BARS[s.sym], s.pip, engineP(s.sym, c, over)).trades);
    cache.set(key, (m = buildMarket(specs, BARS, tr, usd, PIPS, { ...DEFAULT_PARAMS, ...over }, c, !legacy)));
  }
  return m;
}
interface Win { from: string; to: string }
const OOS: Win = { from: "2021-01-01", to: "2026-12-02" };
const PERIODS: Record<string, Win> = {
  "2014-2017": { from: "2014-01-01", to: "2017-12-31" }, "2018-2020": { from: "2018-01-01", to: "2020-12-31" },
  "2021-2023": { from: "2021-01-01", to: "2023-12-31" }, "2024-2026": { from: "2024-01-01", to: "2026-12-02" },
};
const daysIn = (m: Market, w: Win) => range(m.cal.findIndex((d) => d >= w.from), m.cal.length).filter((i) => m.cal[i] <= w.to);
const years = (w: Win) => (Date.parse(w.to) - Date.parse(w.from)) / 31557600000;

// ── Monte Carlo and replay ──────────────────────────────────────────────────
const PATHS = 3000;
const HORIZON = 1095;
const A100: SimOpts = { acct: 100000, phases: [10, 5] };
function summary(R: Result[], day: (r: Result, step: number) => number, cap: number) {
  const n = R.length;
  const p1 = R.map((r) => (r.p1Step < Infinity ? day(r, r.p1Step) : Infinity));
  const fu = R.map((r) => (r.fundedStep < Infinity ? day(r, r.fundedStep) : Infinity));
  const max = (f: (r: Result) => number) => rd(Math.max(...R.map(f)));
  const share = (f: (r: Result) => boolean) => rd(R.filter(f).length / n, 4);
  return {
    n, passP1: rd(p1.filter((x) => x <= cap).length / n, 4), passP1_1y: rd(p1.filter((x) => x <= 365).length / n, 4), funded: rd(fu.filter((x) => x <= cap).length / n, 4),
    /** Medians over ALL attempts; null = fewer than half got there */
    medDaysP1: rd(q(p1, 0.5), 0), medDaysFunded: rd(q(fu, 0.5), 0), meanDaysP1Capped: rd(mean(p1.map((x) => Math.min(x, cap))), 0),
    medTradesP1Passers: rd(q(R.filter((r) => r.p1Step < Infinity).map((r) => r.p1Trades), 0.5), 0),
    breachDaily: share((r) => r.end === "daily"), breachTotal: share((r) => r.end === "total"), dead: share((r) => r.end === "dead"),
    maxDayDD: max((r) => r.dayDD), maxDayStrict: max((r) => r.dayStrict), maxTotalDD: max((r) => r.totalDD), maxPeakDD: max((r) => r.peakDD), worstGapDay: max((r) => r.gapDay),
  };
}
const pathCache = new Map<string, Int32Array[]>();
function mc(m: Market, w: Win, rule: Rule, o: Partial<SimOpts> & { randomTies?: boolean } = {}) {
  const D = daysIn(m, w);
  const perDay = (365.25 * years(w)) / D.length;
  const key = `${D[0]}|${D.length}|${m.cal.length}`;
  if (!pathCache.has(key)) pathCache.set(key, bootPaths(D, PATHS, Math.round(HORIZON / perDay), 4242));
  const { randomTies, ...s } = o;
  return summary(pathCache.get(key)!.map((p, i) => attempt(m, p, rule, { ...A100, ...s, ...(randomTies ? { salt: i + 1 } : {}) })), (_, st) => Math.round((st + 1) * perDay), HORIZON);
}
/** One attempt per week in real order, followed for two years. `to` limits the START dates, not the follow-up. */
function replay(m: Market, w: Win, rule: Rule, o: Partial<SimOpts> = {}) {
  const lastDn = m.dn[m.dn.length - 1];
  const R: Result[] = [];
  const at: number[] = [];
  const to = Date.parse(w.to) / 864e5;
  for (let d = Date.parse(w.from) / 864e5, i = 0; d <= Math.min(to, lastDn - 730); d += 7) {
    while (m.dn[i] < d) i++;
    let j = i;
    while (j < m.dn.length && m.dn[j] - m.dn[i] <= 730) j++;
    R.push(attempt(m, range(i, j), rule, { ...A100, ...o }));
    at.push(i);
  }
  return R.length ? summary(R, (r, st) => { const i = at[R.indexOf(r)]; return m.dn[i + st] - m.dn[i]; }, 730) : null;
}
/** What goes through one slot without targets or resets */
function slot(m: Market, w: Win, rule: Rule) {
  const took: { r: number; pct: number; d: string }[] = [];
  let free = -1;
  for (const i of daysIn(m, w)) {
    if (i < free || !m.byDay[i].length) continue;
    const c = m.byDay[i][0];
    took.push({ r: c.t.r, pct: (100 * lotsFor(plannedRisk(rule, c, 1e5, 1e5), c) * c.rpl) / 1e5, d: c.t.exitDate });
    const x = m.at.get(c.t.exitDate)!;
    free = c.stopped ? x + 1 : x;
  }
  const st = (r: number[]) => { const a = mean(r); const sd = Math.sqrt(mean(r.map((x) => (x - a) ** 2)) * (r.length / (r.length - 1))); return { n: r.length, expR: rd(a, 4), t: rd(a / (sd / Math.sqrt(r.length)), 2), perYear: rd(r.length / years(w), 1), sharpe: rd((a / sd) * Math.sqrt(r.length / years(w)), 2) }; };
  const all = m.all.filter((p) => p.t.entryDate >= w.from && p.t.entryDate <= w.to).map((p) => p.t.r);
  return { signals: st(all), slot: { ...st(took.map((x) => x.r)), meanRiskPct: rd(mean(took.map((x) => x.pct))), pctPerYear: rd(took.reduce((a, x) => a + x.r * x.pct, 0) / years(w), 2) } };
}

// ── a) Parity and speed ─────────────────────────────────────────────────────
function parity() {
  const d = loadDatasets().find((x) => x.id === "live20")!;
  const r = rng(987654321);
  const pick = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  // Random configurations, unlike worker 1's two fixed grids
  const rand = (): Over => ({ zIn: 0.5 + r() * 2, stopAtr: 0.5 + r() * 3, exitLen: pick(2, 20), meanLen: pick(3, 30), atrLen: pick(5, 40), volLen: pick(10, 120), lb1: pick(5, 30), lb2: pick(31, 90), lb3: pick(91, 200), regimeThr: r() * 0.6, maxBars: pick(1, 20), swapPipsPerNight: r() * 2, stopSlipPips: r() * 2, costPips: r() * 3, btStart: `20${pick(13, 25)}-01-01` });
  let trades = 0, numbers = 0, maxDiff = 0;
  const bySym: Record<string, number> = {};
  const num = (a: number, b: number) => { numbers++; if (!Object.is(a, b)) maxDiff = Math.max(maxDiff, Number.isNaN(a) || Number.isNaN(b) ? Infinity : Math.abs(a - b)); };
  const cfgs: Over[] = [{}, ...Array.from({ length: 60 }, rand)];
  cfgs.forEach((over, i) => {
    for (const s of d.specs) {
      const p = paramsOf(s.sym, over);
      const a = runEngine(s.sym, d.bars[s.sym], s.pip, p);
      const b = fastRunEngine(s.sym, d.bars[s.sym], s.pip, p);
      for (const k of ["score", "regime", "atr", "mean", "exitMa", "z", "stop", "sig", "pos"] as const) for (let j = 0; j < a.n; j++) num(a[k][j], b[k][j]);
      a.trades.forEach((t, j) => { for (const k of ["entryPx", "stop", "dist", "exitPx", "r", "bars"] as const) num(t[k], b.trades[j][k]); });
      assert.deepStrictEqual(b, a, `${s.sym} ${JSON.stringify(over)}`);
      trades += a.trades.length;
      if (i === 0) bySym[s.sym] = a.trades.length;
    }
  });
  // Portfolio parity under rules worker 1 did not test: the 3% rule, two slots and the 1R gap
  const mk = prepareMarket(d.bars, d.pairs, d.usd);
  const pr = costPriority(d);
  let rolls = 0;
  for (const c of [{}, { gapStressR: 1 }, { capPct: 0.03, kCush: 1 / 3, heatCapPct: undefined }, { capPct: 0.03, kCush: 0.67, heatCapPct: undefined, gapStressR: 1 }, { maxOpen: 2, capPct: 0.03, heatCapPct: undefined, gapStressR: 1 }]) {
    const tr = refTrades(d);
    const buf = new TradeBuffer(d.specs.reduce((a, s) => a + d.bars[s.sym].length, 0));
    d.specs.forEach((s, i) => fastTrades(prepareSeries(s.sym, d.bars[s.sym]), s.pip, paramsOf(s.sym), buf, i));
    const tb = tableFromBuffer(mk, buf, (k) => (2 * COSTS[d.specs[buf.sym[k]].sym] * d.specs[buf.sym[k]].pip) / buf.dist[k]);
    const cfg = { ...CFG, ...c, priority: pr };
    const a = refRolling(d, tr, cfg);
    assert.deepStrictEqual(fastRolling(d, mk, tb, cfg), a);
    rolls += a.length;
  }
  return { symbols: d.specs.length, configs: cfgs.length, engineRuns: cfgs.length * d.specs.length, trades, numbersCompared: numbers, maxAbsDiff: maxDiff, defaultTradesBySymbol: bySym, defaultTrades: Object.values(bySym).reduce((a, b) => a + b, 0), extraRuleRollingStarts: rolls };
}
/** Same work per config as worker 1's benchmark (engine, portfolio, 67 rolling starts, 5000 MC paths), reimplemented. */
function speed(kind: "rules" | "lengths") {
  const d = loadDatasets().find((x) => x.id === "live20")!;
  const rpl = currentRiskPerLot(d);
  const cfg = { ...CFG, priority: costPriority(d) };
  const C: Over[] = range(0, 100).map((i) => kind === "rules" ? { zIn: 1 + 0.25 * (i % 5), stopAtr: 1.5 + 0.25 * (Math.floor(i / 5) % 5), exitLen: 5 + 2 * Math.floor(i / 25) }
    : { volLen: 20 + i, lb1: 10 + (i % 20), lb2: 40 + i, lb3: 100 + i, meanLen: 5 + (i % 15), atrLen: 8 + (i % 25), exitLen: 3 + (i % 12), regimeThr: 0.2 + (i % 5) / 20, maxBars: 5 + (i % 10) });
  const clock = () => { const c = process.cpuUsage(); return { cpu: (c.user + c.system) / 1000, wall: performance.now() }; };
  const since = (a: { cpu: number; wall: number }) => { const b = clock(); return { cpu: b.cpu - a.cpu, wall: b.wall - a.wall }; };
  const ref = () => { let e = 0; const out = C.map((o) => { const x = process.cpuUsage(); const tr = refTrades(d, o); const y = process.cpuUsage(x); e += (y.user + y.system) / 1000; return [simulatePortfolio(tr, d.bars, d.pairs, d.usd, cfg).challenges, refRolling(d, tr, cfg), simulateChallenge(mcInput(tr.map((t) => ({ r: t.r, rpl: rpl[t.sym] })), 21, 2)).pPass]; }); return { e, out }; };
  const fast = (full: boolean) => {
    let e = 0;
    const x0 = process.cpuUsage();
    const ser = d.specs.map((s) => prepareSeries(s.sym, d.bars[s.sym]));
    const y0 = process.cpuUsage(x0);
    e += (y0.user + y0.system) / 1000;
    const mk = prepareMarket(d.bars, d.pairs, d.usd);
    const buf = new TradeBuffer(ser.reduce((a, s) => a + s.n, 0));
    const out = C.map((o) => {
      const x = process.cpuUsage();
      buf.n = 0;
      d.specs.forEach((s, i) => fastTrades(ser[i], s.pip, paramsOf(s.sym, o), buf, i));
      const tr: Trade[] = full ? range(0, buf.n).map((k) => materializeTrade(buf, k, ser[buf.sym[k]])) : [];
      const y = process.cpuUsage(x);
      e += (y.user + y.system) / 1000;
      const tb = tableFromBuffer(mk, buf, (k) => (2 * COSTS[d.specs[buf.sym[k]].sym] * d.specs[buf.sym[k]].pip) / buf.dist[k]);
      const smp = range(0, buf.n).map((k) => ({ r: buf.r[k], rpl: rpl[d.specs[buf.sym[k]].sym] }));
      return [fastPortfolio(mk, tb, cfg, full ? { trades: tr } : { noEquity: true }).challenges, fastRolling(d, mk, tb, cfg), fastSimulateChallenge(mcInput(smp, 21, 2), !full).pPass];
    });
    return { e, out };
  };
  const time = <T extends { e: number; out: unknown }>(f: () => T) => { const a = clock(); const r = f(); return { ...since(a), engineCpu: r.e, out: r.out }; };
  const load = [loadavg()[0]];
  const F = [time(() => fast(true)), time(() => fast(true)), time(() => fast(true))];
  const M = [time(() => fast(false)), time(() => fast(false)), time(() => fast(false))];
  const R = time(ref);
  load.push(loadavg()[0]);
  for (const x of [...F, ...M]) assert.deepStrictEqual(x.out, R.out);
  const med = (l: typeof F, k: "cpu" | "wall" | "engineCpu") => q(l.map((x) => x[k]), 0.5);
  const row = (l: typeof F) => ({ cpuMs: rd(med(l, "cpu"), 0), wallMs: rd(med(l, "wall"), 0), engineCpuMs: rd(med(l, "engineCpu"), 1), speedupCpu: rd(R.cpu / med(l, "cpu"), 1), speedupWall: rd(R.wall / med(l, "wall"), 1), speedupEngineCpu: rd(R.engineCpu / med(l, "engineCpu"), 1) });
  return { configs: C.length, resultsIdentical: true, reference: { cpuMs: rd(R.cpu, 0), wallMs: rd(R.wall, 0), engineCpuMs: rd(R.engineCpu, 1), runs: 1 }, fastFull: row(F), fastMetrics: row(M), loadAverage1m: load.map((x) => rd(x, 1)) };
}

// ── b) Look-ahead ───────────────────────────────────────────────────────────
function leak() {
  const r = rng(31337);
  const exits: [string, Over, ExitOpts][] = [["base", {}, {}], ...[5, 7, 8, 12].map((m): [string, Over, ExitOpts] => [`time ${m}`, { maxBars: m }, {}]), ...[4, 5, 9].map((m): [string, Over, ExitOpts] => [`SMA${m}`, { exitLen: m }, {}]),
    ...[1, 1.5, 2, 2.5].map((x): [string, Over, ExitOpts] => [`TP ${x}R`, {}, { tpR: x }]), ["partial+BE", {}, { partial: { atR: 1, frac: 0.5, be: true } }], ["partial", {}, { partial: { atR: 1, frac: 0.5, be: false } }], ...[1, 2].map((k): [string, Over, ExitOpts] => [`trail ${k}`, {}, { trail: { afterR: 1, atrMult: k } }])];
  const key = (t: object) => JSON.stringify(t);
  let runs = 0, trades = 0;
  const bad: string[] = [];
  // Replace everything after a random date by a different, violent future. Trades closed by then must not move.
  for (const s of ALL) {
    const B = BARS[s.sym];
    for (let c = 0; c < 4; c++) {
      const cut = 200 + Math.floor(r() * (B.length - 260));
      const fake = B.map((b, i) => { if (i <= cut) return b; const f = 1 + (r() - 0.5) * 0.3; return { d: b.d, o: b.o * f, h: Math.max(b.h, b.o, b.c) * f * (1 + r() * 0.05), l: Math.min(b.l, b.o, b.c) * f * (1 - r() * 0.05), c: b.c * f }; });
      const same = (name: string, f: (b: Bar[]) => { exitDate: string }[]) => {
        const lim = B[cut].d;
        const a = f(B).filter((t) => t.exitDate <= lim).map(key);
        const b = f(fake).filter((t) => t.exitDate <= lim).map(key);
        runs++;
        trades += a.length;
        if (a.join() !== b.join()) bad.push(`${s.sym} ${name} ${lim}`);
      };
      for (const [name, over, x] of exits) same(name, (b) => runExits(s.sym, b, s.pip, engineP(s.sym, NOMINAL, over), x));
      for (const v of VARIANTS) same(v.id, (b) => variantTrades(s, b, v, PIPS));
    }
  }
  // Entries must fill at the open of the bar AFTER the signal, and time order must hold
  let order = 0;
  for (const s of ALL) for (const t of runEngine(s.sym, BARS[s.sym], s.pip, engineP(s.sym, NOMINAL)).trades) {
    const i = BARS[s.sym].findIndex((b) => b.d === t.signalDate);
    if (BARS[s.sym][i + 1].d !== t.entryDate || BARS[s.sym][i + 1].o !== t.entryPx || t.exitDate < t.entryDate) order++;
  }
  // Data holes: more than four calendar days between two bars
  const holes = ALL.flatMap((s) => BARS[s.sym].flatMap((b, i) => { const p = BARS[s.sym][i - 1]; return p && Date.parse(b.d) - Date.parse(p.d) > 4 * 864e5 ? [{ sym: s.sym, lastBar: p.d, nextBar: b.d, lastClose: p.c, nextOpen: b.o }] : []; }));
  // How bad can one day be, in units of the C1 stop (2 ATR)? Any pair, any day, trade or no trade
  const shocks: { sym: string; d: string; openGapR: number; moveR: number }[] = [];
  for (const s of ALL) { const e = runEngine(s.sym, BARS[s.sym], s.pip, engineP(s.sym, NOMINAL)); BARS[s.sym].forEach((b, i) => { if (i < 130) return; const R1 = 2 * e.atr[i - 1]; const c = BARS[s.sym][i - 1].c; shocks.push({ sym: s.sym, d: b.d, openGapR: Math.abs(b.o - c) / R1, moveR: Math.max(c - b.l, b.h - c) / R1 }); }); }
  // Stops are filled at the stop price unless the OPEN is beyond it. How far did price go past the stop that day?
  const past = ALL.flatMap((s) => { const by = new Map(BARS[s.sym].map((b) => [b.d, b])); return runEngine(s.sym, BARS[s.sym], s.pip, engineP(s.sym, NOMINAL)).trades.filter((t) => t.reason === "stop").map((t) => { const b = by.get(t.exitDate)!; return { sym: t.sym, d: t.exitDate, r: t.r, beyondR: (t.side > 0 ? t.stop - b.l : b.h - t.stop) / t.dist, openBeyond: t.side > 0 ? b.o < t.stop : b.o > t.stop }; }); });
  const nzdFirst = BARS.NZDUSD[0].d;
  return {
    futureReplacedTest: { runs, tradesCompared: trades, changed: bad }, entryOrFillOrderErrors: order,
    nzdConversionBeforeData: { firstNZDUSD: nzdFirst, tradesAffected: ALL.filter((s) => s.quote === "NZD").flatMap((s) => runEngine(s.sym, BARS[s.sym], s.pip, engineP(s.sym, NOMINAL)).trades).filter((t) => t.entryDate <= nzdFirst).length },
    dataHoles: holes,
    shocks: { barsChecked: shocks.length, openGapOver1R: shocks.filter((x) => x.openGapR > 1).length, dayMoveOver2R: shocks.filter((x) => x.moveR > 2).length, worst: [...shocks].sort((a, b) => b.moveR - a.moveR).slice(0, 8).map((x) => ({ ...x, openGapR: rd(x.openGapR, 2), moveR: rd(x.moveR, 2) })) },
    stopFills: { stops: past.length, openedBeyondStop: past.filter((x) => x.openBeyond).length, pricePassedStopByHalfR: past.filter((x) => x.beyondR >= 0.5).length, pricePassedStopBy1R: past.filter((x) => x.beyondR >= 1).length, worst: [...past].sort((a, b) => b.beyondR - a.beyondR).slice(0, 5).map((x) => ({ ...x, r: rd(x.r), beyondR: rd(x.beyondR, 2) })), worstBookedR: rd(Math.min(...past.map((x) => x.r))) },
    selection: { variantsWorker2: VARIANTS.length - 1, candidatesWorker3: JSON.parse(readFileSync(join(ROOT, "research/swarm-exits-sizing.json"), "utf8")).candidates.length - 2 },
  };
}

// ── c) Stress ───────────────────────────────────────────────────────────────
function crossCheck() {
  // 1) against simulatePortfolio() with its own marking convention, 2) against worker 3's simulate() for the exact ceiling
  const m = market(LIVE_SYMBOLS, NOMINAL, {}, true);
  const pairs = Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, { base: s.base, quote: s.quote }]));
  let n1 = 0, n2 = 0;
  const starts = range(0, 19).map((k) => `${2021 + Math.floor(k / 4)}-${String((k % 4) * 3 + 1).padStart(2, "0")}-01`);
  for (const [rule, heat] of [[RULES.base, LIVE_CFG.heatCapPct], [RULES.fast, undefined]] as const) for (const gapR of [0, 1]) for (const st of starts) {
    const i = m.cal.findIndex((d) => d >= st);
    const a = attempt(m, range(i, m.cal.length), rule, { ...A100, gapR, legacy: true });
    const b = simulatePortfolio(m.all.map((p) => p.t).filter((t) => t.entryDate >= st), Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, BARS[s.sym].filter((x) => x.d >= st)])), pairs, usd,
      { ...LIVE_CFG, kCush: rule.k, capPct: rule.cap as number, heatCapPct: heat, gapStressR: gapR, priority: (t) => (2 * PIPS[t.sym] * LIVE_SYMBOLS.find((s) => s.sym === t.sym)!.pip) / t.dist }).challenges;
    const mine = [a.p1Step < Infinity ? m.cal[i + a.p1Step] : null, a.fundedStep < Infinity ? m.cal[i + a.fundedStep] : null];
    const ref = [b[0]?.result === "pass" ? b[0].end : null, b[0]?.result === "pass" && b[1]?.result === "pass" ? b[1].end : null];
    assert.deepStrictEqual(mine, ref, `${rule.id} gap ${gapR} ${st}`);
    const bad = (b[0]?.result === "pass" ? b[1] : b[0])?.result ?? "open";
    assert.equal({ pass: "pass", daily: "fail-daily", total: "fail-maxloss", dead: "dead", open: "open" }[a.end], bad, `${rule.id} gap ${gapR} ${st}`);
    n1++;
  }
  const mine = market(LIVE_SYMBOLS);
  const ex = LIVE_SYMBOLS.flatMap((s) => runExits(s.sym, BARS[s.sym], s.pip, engineP(s.sym, NOMINAL)));
  const w3 = buildStream(mine.cal, LIVE_SYMBOLS, BARS, ex, usd, (s) => engineP(s, NOMINAL));
  for (const rule of [RULES.exact25, RULES.exact33]) for (const gapR of [0, 1]) for (const p of bootPaths(daysIn(mine, OOS), 250, 700, 5)) {
    const a = attempt(mine, p, rule, { ...A100, gapR });
    const b = simulate(w3, p, { acct: 1e5, kCush: rule.k, capPct: 0.022, maxOpen: 1, ccy: "direction", exactGapCap: true, phases: [10, 5], gapR });
    const e = b.phases[b.phases.length - 1];
    assert.equal(a.p1Step, b.phases[0].end === "pass" ? b.phases[0].endStep : Infinity);
    assert.equal(a.end, { pass: "pass", daily: "daily", maxloss: "total", dead: "dead", open: "open" }[e.end]);
    assert.ok(Math.abs(a.dayDD - b.maxDayDD) < 1e-6 && Math.abs(a.totalDD - Math.max(0, b.maxTotalDD)) < 1e-6 && Math.abs(a.gapDay - b.gapDay) < 1e-6);
    n2++;
  }
  return { startsMatchedSimulatePortfolio: n1, pathsMatchedWorker3Simulator: n2 };
}
/** Extra slippage beyond the stop, in R, that takes a fresh account through the 5% daily limit */
function gapRoom(m: Market, w: Win, rule: Rule) {
  const g = m.all.filter((p) => p.t.entryDate >= w.from && p.t.entryDate <= w.to).map((p) => 5000 / (lotsFor(plannedRisk(rule, p, 1e5, 1e5), p) * p.rpl) - p.gapK - p.realCost);
  return { min: rd(Math.min(...g), 2), median: rd(q(g, 0.5), 2) };
}
function stress() {
  const check = crossCheck();
  const cells = (m: Market, w: Win, o: Partial<SimOpts> = {}, rules = MAIN) => Object.fromEntries(rules.map((r) => [r.id, { mc: mc(m, w, r, o), mcGap1R: mc(m, w, r, { ...o, gapR: 1 }) }]));
  const costs = Object.fromEntries([1, 1.5].flatMap((spreadMult) => [0, 0.5, 1].map((swap) => {
    const m = market(LIVE_SYMBOLS, { spreadMult, swap });
    return [`spread x${spreadMult}, swap ${swap}`, { ...slot(m, OOS, RULES.base), rules: cells(m, OOS) }];
  })));
  const base = market(LIVE_SYMBOLS);
  const periods = Object.fromEntries(Object.entries(PERIODS).map(([k, w]) => [k, { pairsWithData: new Set(base.all.filter((p) => p.t.entryDate >= w.from && p.t.entryDate <= w.to).map((p) => p.t.sym)).size, ...slot(base, w, RULES.base), rules: Object.fromEntries(MAIN.map((r) => [r.id, { ...cells(base, w, {}, [r])[r.id], replay: replay(base, w, r) }])) }]));
  // Uncertainty of the history itself: resample its quarters, then run the Monte Carlo on each resampled history
  const D = daysIn(base, OOS);
  const quarters = new Map<string, number[]>();
  for (const i of D) { const c = base.cal[i]; const k = `${c.slice(0, 4)}${Math.floor((Number(c.slice(5, 7)) - 1) / 3)}`; quarters.set(k, [...(quarters.get(k) ?? []), i]); }
  const Q = [...quarters.values()];
  const r = rng(777);
  const boot = Array.from({ length: 200 }, (_, b) => {
    const src = Array.from({ length: Q.length }, () => Q[Math.floor(r() * Q.length)]).flat();
    const P = bootPaths(src, 250, Math.round((HORIZON / 365.25) * (D.length / years(OOS))), 9000 + b);
    return MAIN.map((rule) => { const x = P.map((p) => attempt(base, p, rule, A100)); return { p: x.filter((y) => y.p1Step < Infinity).length / x.length, d: mean(x.map((y) => Math.min(y.p1Step, P[0].length))) * (HORIZON / P[0].length) }; });
  });
  const ci = (f: (b: { p: number; d: number }[]) => number) => [rd(q(boot.map(f), 0.05)), rd(q(boot.map(f), 0.95))];
  const uncertainty = Object.fromEntries(MAIN.map((x, i) => [x.id, { passP1_90: ci((b) => b[i].p), passP1MinusBase_90: ci((b) => b[i].p - b[0].p), meanDaysMinusBase_90: ci((b) => b[i].d - b[0].d) }]));
  // The same average risk with a flat cap: is "exact" smarter, or only bigger?
  const flat = slot(base, OOS, RULES.exact25).slot.meanRiskPct! / 100;
  const matched: Rule = { id: "flatMatched", name: "Flat cap with the same average risk as the exact ceiling", k: 0.25, cap: flat };
  const small = { ...A100, acct: 10000 };
  const expSlot = slot(base, OOS, RULES.base).slot.expR!;
  const expAll = slot(base, OOS, RULES.base).signals.expR!;
  const recRules: Rule[] = [RULES.base, RULES.exact25, RULES.exact33, { id: "k45", name: "45% of buffer, cap 2.2%", k: 0.45, cap: 0.022 }, RULES.fast, { id: "k67", name: "App 'recovery': 67% of buffer, cap 3%", k: 0.67, cap: 0.03 }];
  recRules.push(RULES.fastRec);
  const REC = { acct: 10000, start: DEFAULT_ACCOUNT.balance, phases: [5] };
  return {
    crossCheck: check, costs, periods, uncertainty,
    gapRoom: Object.fromEntries(MAIN.map((x) => [x.id, gapRoom(base, OOS, x)])),
    gapRoomWorstCosts: Object.fromEntries(MAIN.map((x) => [x.id, gapRoom(market(LIVE_SYMBOLS, { spreadMult: 1.5, swap: 1 }), OOS, x)])),
    riskMatched: { flatCapPct: rd(100 * flat), exact25: cells(base, OOS, {}, [RULES.exact25]).exact25, flat: cells(base, OOS, {}, [matched]).flatMatched },
    worstFill: Object.fromEntries(MAIN.map((x) => [x.id, { mc: mc(base, OOS, x, { worstFill: true }), replay: replay(base, OOS, x, { worstFill: true }) }])),
    account10k: cells(base, OOS, small),
    randomTies: Object.fromEntries(MAIN.map((x) => [x.id, mc(base, OOS, x, { randomTies: true })])),
    edge: Object.fromEntries([["tie-break luck removed", expSlot - expAll], ["half edge", expSlot / 2], ["zero edge", expSlot]].map(([k, sh]) => [k, Object.fromEntries(MAIN.map((x) => [x.id, mc(base, OOS, x, { shiftR: sh as number })]))])),
    recovery: { account: REC, bufferLeftPct: rd((100 * (REC.start - 9015)) / 985, 1), normal: Object.fromEntries(recRules.map((x) => [x.id, mc(base, OOS, x, REC)])), worstFill: Object.fromEntries(recRules.map((x) => [x.id, mc(base, OOS, x, { ...REC, worstFill: true })])), gap1R: Object.fromEntries(recRules.map((x) => [x.id, mc(base, OOS, x, { ...REC, gapR: 1 })])), tieLuckRemoved: Object.fromEntries(recRules.map((x) => [x.id, mc(base, OOS, x, { ...REC, shiftR: expSlot - expAll })])) },
  };
}

// ── Master table: every shortlisted candidate through ONE simulator ─────────
function master() {
  const base = market(LIVE_SYMBOLS);
  const entry = (id: string) => buildMarket(LIVE_SYMBOLS, BARS, LIVE_SYMBOLS.flatMap((s) => variantTrades(s, BARS[s.sym], VARIANTS.find((v) => v.id === id)!, PIPS)), usd, PIPS, DEFAULT_PARAMS, NOMINAL);
  const list: [string, Market, Rule][] = [
    ...MAIN.map((r): [string, Market, Rule] => [r.name, base, r]),
    ["33% of buffer, cap 2.2%", base, { ...RULES.base, k: 1 / 3 }], ["45% of buffer, cap 2.2%", base, { ...RULES.base, k: 0.45 }],
    ["Exit SMA9", market(LIVE_SYMBOLS, NOMINAL, { exitLen: 9 }), RULES.base], ["Time stop 5", market(LIVE_SYMBOLS, NOMINAL, { maxBars: 5 }), RULES.base],
    ["Regime 0.25", entry("H3-r25"), RULES.base], ["zIn 1.35", entry("H2-1.35"), RULES.base], ["Skip wild ATR", entry("H3-wild"), RULES.base], ["28 pairs", market(ALL), RULES.base],
  ];
  const fresh = market(FRESH_SYMBOLS);
  return {
    window: OOS, paths: PATHS, horizonDays: HORIZON,
    rows: list.map(([name, m, r]) => ({ name, ...slot(m, OOS, r), mc: mc(m, OOS, r), mcGap1R: mc(m, OOS, r, { gapR: 1 }), replay: replay(m, OOS, r), replayGap1R: replay(m, OOS, r, { gapR: 1 }) })),
    byYear: Object.fromEntries(range(2014, 2027).map((y) => { const x = slot(base, { from: `${y}-01-01`, to: y === 2026 ? OOS.to : `${y}-12-31` }, RULES.base); return [y, { signals: x.signals.n, signalMeanR: x.signals.expR, slotTrades: x.slot.n, slotMeanR: x.slot.expR }]; })),
    fresh8: Object.fromEntries(MAIN.map((r) => [r.id, { ...slot(fresh, OOS, r), mc: mc(fresh, OOS, r), mcGap1R: mc(fresh, OOS, r, { gapR: 1 }) }])),
    preOos2014_2020: Object.fromEntries(MAIN.map((r) => [r.id, mc(base, { from: "2014-01-01", to: "2020-12-31" }, r)])),
  };
}

// ── Run ─────────────────────────────────────────────────────────────────────
const SECTIONS: Record<string, () => unknown> = { parity, leak, stress, master, rules: () => speed("rules"), lengths: () => speed("lengths") };
async function all() {
  const dir = mkdtempSync(join(tmpdir(), "swarm-audit-"));
  const run = (s: string) => new Promise<unknown>((ok, bad) => {
    const t = Date.now();
    spawn(process.execPath, [...process.execArgv, import.meta.filename, s, join(dir, s)], { stdio: ["ignore", "ignore", "inherit"] })
      .on("exit", (c) => { if (c) return bad(new Error(`${s} failed`)); console.log(`${s} ok, ${((Date.now() - t) / 1000).toFixed(0)} s`); ok(JSON.parse(readFileSync(join(dir, s), "utf8"))); });
  });
  const [p, l, s, m] = await Promise.all(["parity", "leak", "stress", "master"].map(run));
  const rules = await run("rules");
  const lengths = await run("lengths");
  const out = { title: "Swarm worker 4: independent audit", generated: new Date().toISOString(), machine: `${cpus()[0].model}, Node ${process.version}, single thread per section`, parity: p, speed: { rules, lengths }, leak: l, stress: s, master: m };
  writeFileSync(join(ROOT, "research/swarm-audit.json"), JSON.stringify(out, null, 1) + "\n");
}
const [sec, file] = process.argv.slice(2);
if (!sec) all().catch((e) => { console.error(e); process.exit(1); });
else { const s = JSON.stringify(SECTIONS[sec](), null, 1); if (file) writeFileSync(file, s); else console.log(s); }

// Baseline of the unmodified live strategy (C1 = DEFAULT_PARAMS). Reference engine only.
// Run: npx tsx scripts/swarm/baseline-eval.ts          (writes research/swarm-baseline.json)
// The timed 100-config sweep is written to the same file by scripts/swarm/bench-fast-engine.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ACCOUNT, DEFAULT_PARAMS } from "../../src/lib/config";
import type { Trade } from "../../src/lib/quant/engine";
import { simulateChallenge, type McInput } from "../../src/lib/quant/montecarlo";
import { perf } from "../../src/lib/quant/stats";
import { simulatePortfolio, type PortfolioConfig } from "../../src/lib/research/portfolio";
import { ROOT } from "../round3-lib";
import { avg, barsFrom, CFG, costPriority, COSTS, currentRiskPerLot, loadDatasets, mcInput, median, outcome, refTrades, startMonths, type Dataset } from "./common";

const YEAR = 365.25;
const dayNo = (d: string) => Date.parse(d) / 86400000;

function tradeStats(d: Dataset, trades: Trade[]) {
  const s = [...trades].sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : 0));
  const p = perf(s);
  const sd = Math.sqrt(s.reduce((a, t) => a + (t.r - p.expR) ** 2, 0) / (s.length - 1));
  // Daily stream: all closed R booked on the exit day, every trading day from first entry to data end
  const first = trades.map((t) => t.entryDate).sort()[0];
  const cal = [...new Set(Object.values(d.bars).flatMap((b) => b.map((x) => x.d)))].filter((x) => x >= first).sort();
  const byDay = new Map<string, number>();
  for (const t of s) byDay.set(t.exitDate, (byDay.get(t.exitDate) ?? 0) + t.r);
  const x = cal.map((c) => byDay.get(c) ?? 0);
  const m = avg(x);
  const dsd = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (x.length - 1));
  const perYear = x.length / ((dayNo(d.end) - dayNo(first)) / YEAR);
  return {
    n: p.n,
    winPct: p.winPct,
    expR: p.expR,
    sdR: sd,
    tStat: p.tStat,
    profitFactor: p.pf,
    sumR: p.sumR,
    maxDrawdownR: p.maxDdR,
    tradesPerYear: p.tradesPerYear,
    sharpeDaily: (m / dsd) * Math.sqrt(perYear),
    sharpePerTrade: (p.expR / sd) * Math.sqrt(p.tradesPerYear),
    firstEntry: first,
    lastExit: s[s.length - 1].exitDate,
  };
}

function rollingMetrics(d: Dataset, trades: Trade[], cfg: PortfolioConfig) {
  const starts = startMonths(d.first, d.last);
  const rows = starts.map((s) => {
    const tr = trades.filter((t) => t.entryDate >= s);
    const full = simulatePortfolio(tr, barsFrom(d.bars, s), d.pairs, d.usd, cfg);
    const o = outcome(s, full);
    // simulatePortfolio keeps restarting; cut the data at the end of phase 1 to measure that attempt alone
    const one = o.p1End ? simulatePortfolio(tr, barsFrom(d.bars, s, o.p1End), d.pairs, d.usd, cfg) : full;
    return { ...o, trades: one.taken, worstDayPct: one.worstDayPct, worstDrawdownPct: one.worstDrawdownPct };
  });
  const n = rows.length;
  const pass = rows.filter((r) => r.p1 === "pass");
  const share = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length / n;
  const within = (y: number, key: "p1Days" | "fundedDays") => {
    const e = rows.filter((r) => dayNo(r.start) + y * YEAR <= dayNo(d.end));
    const hit = e.filter((r) => (key === "p1Days" ? r.p1 === "pass" : true) && r[key] <= y * YEAR).length;
    return { rate: e.length ? hit / e.length : null, hits: hit, starts: e.length };
  };
  const worst = rows.reduce((a, b) => (b.worstDayPct > a.worstDayPct ? b : a));
  // Date of the worst day: smallest cut-off that already shows the maximum
  const cal = [...new Set(Object.values(d.bars).flatMap((b) => b.map((x) => x.d)))].filter((x) => x >= worst.start && x <= (worst.p1End ?? d.end)).sort();
  let lo = 0;
  let hi = cal.length - 1;
  const cut = (i: number) => simulatePortfolio(trades.filter((t) => t.entryDate >= worst.start), barsFrom(d.bars, worst.start, cal[i]), d.pairs, d.usd, cfg);
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cut(mid).worstDayPct === worst.worstDayPct) hi = mid;
    else lo = mid + 1;
  }
  const t = cut(lo).takenList.filter((x) => x.entryDate <= cal[lo] && x.exitDate >= cal[lo]).at(-1);
  return {
    starts: n,
    firstStart: starts[0],
    lastStart: starts[n - 1],
    phase1: {
      passRate: pass.length / n,
      stillOpenRate: share((r) => r.p1 === "open"),
      within1y: within(1, "p1Days"),
      within2y: within(2, "p1Days"),
      within3y: within(3, "p1Days"),
      medianDaysToPass: median(pass.map((r) => r.p1Days)),
      meanDaysToPass: avg(pass.map((r) => r.p1Days)),
      medianTradesToPass: median(pass.map((r) => r.trades)),
      meanTradesToPass: avg(pass.map((r) => r.trades)),
      breachDailyRate: share((r) => r.p1 === "fail-daily"),
      breachTotalRate: share((r) => r.p1 === "fail-maxloss"),
      deadBufferRate: share((r) => r.p1 === "dead"),
    },
    phase1And2: { fundedRate: share((r) => r.fundedDays >= 0), within1y: within(1, "fundedDays"), within2y: within(2, "fundedDays"), within3y: within(3, "fundedDays"), breachRate: share((r) => r.breach2) },
    maxDailyDrawdownPct: worst.worstDayPct,
    maxTotalDrawdownPct: Math.max(...rows.map((r) => r.worstDrawdownPct)),
    worstDay: { date: cal[lo], pctOfAccount: worst.worstDayPct, start: worst.start, trade: t ? { sym: t.sym, side: t.side, entryDate: t.entryDate, exitDate: t.exitDate, reason: t.reason, modelR: t.r } : null },
  };
}

/** One-slot Monte Carlo pool, same rules as oneSlotTrades()/mcPool() in src/lib/derive.ts, with this dataset's costs */
function oneSlotPool(d: Dataset, trades: Trade[], rpl: Record<string, number>) {
  const cost = new Map(d.specs.map((s, i) => [s.sym, { c: (COSTS[s.sym] * s.pip) / rpl[s.sym] * d.usd(s.sym, d.end), i }]));
  const order = [...trades].sort((a, b) => (a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : cost.get(a.sym)!.c - cost.get(b.sym)!.c || cost.get(a.sym)!.i - cost.get(b.sym)!.i));
  const own: Trade[] = [];
  let busy = "";
  let stop = false;
  for (const t of order) {
    if (t.entryDate < busy || (stop && t.entryDate === busy)) continue;
    own.push(t);
    busy = t.exitDate;
    stop = t.reason === "stop";
  }
  const shift = avg(trades.map((t) => t.r)) - avg(own.map((t) => t.r));
  const from = `${Number(d.end.slice(0, 4)) - 5}${d.end.slice(4)}`;
  return { samples: own.map((t) => ({ r: t.r + shift, rpl: rpl[t.sym] })), tradesPerYear: own.filter((t) => t.entryDate >= from).length / 5 };
}

function monteCarlo(d: Dataset, trades: Trade[], stats: ReturnType<typeof tradeStats>) {
  const rpl = currentRiskPerLot(d);
  const pool = oneSlotPool(d, trades, rpl);
  const go = (inp: McInput) => {
    const r = simulateChallenge(inp);
    return { pPass: r.pPass, pDead: r.pDead, pOpen: r.pOpen, medTradesToPass: r.medTradesToPass, medYearsToPass: r.medYearsToPass, meanFinal: r.meanFinal, horizonTrades: r.horizon };
  };
  const shift = (dr: number) => pool.samples.map((s) => ({ ...s, r: s.r + dr }));
  const se = stats.sdR / Math.sqrt(stats.n);
  return {
    paths: 5000,
    block: 8,
    seed: 20261113,
    poolSize: pool.samples.length,
    tradesPerYear: pool.tradesPerYear,
    horizon1y: go(mcInput(pool.samples, pool.tradesPerYear, 1)),
    horizon2y: go(mcInput(pool.samples, pool.tradesPerYear, 2)),
    horizon3y: go(mcInput(pool.samples, pool.tradesPerYear, 3)),
    edgeSensitivity2y: {
      seOfMeanR: se,
      zeroEdge: go(mcInput(shift(-stats.expR), pool.tradesPerYear, 2)).pPass,
      minus1Se: go(mcInput(shift(-se), pool.tradesPerYear, 2)).pPass,
      plus1Se: go(mcInput(shift(se), pool.tradesPerYear, 2)).pPass,
    },
    configAccount2y: go(mcInput(pool.samples, pool.tradesPerYear, 2, { balance: DEFAULT_ACCOUNT.balance, targetPct: DEFAULT_ACCOUNT.targetPct })),
  };
}

const t0 = performance.now();
const results: Record<string, unknown> = {};
for (const d of loadDatasets()) {
  const trades = refTrades(d);
  const stats = tradeStats(d, trades);
  const live = { ...CFG, priority: costPriority(d) };
  results[d.id] = {
    data: { file: d.file, sha256: d.sha256, symbols: d.specs.map((s) => s.sym), firstBar: Object.values(d.bars).map((b) => b[0].d).sort()[0], lastBar: d.end },
    trades: stats,
    rolling: rollingMetrics(d, trades, live),
    rollingGapStress1R: rollingMetrics(d, trades, { ...live, gapStressR: 1 }),
    rollingWithoutCostPriority: rollingMetrics(d, trades, CFG),
    monteCarlo: monteCarlo(d, trades, stats),
  };
  console.log(`${d.id} done`);
}
const out = join(ROOT, "research", "swarm-baseline.json");
const old = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
writeFileSync(
  out,
  JSON.stringify(
    {
      strategy: "C1 = DEFAULT_PARAMS, unmodified",
      params: DEFAULT_PARAMS,
      costs: { spreadCommissionPipsPerSide: COSTS, swapPipsPerNight: 0.5, stopSlippagePips: 0.5, source: "protocol.json; the 8 fresh pairs from protocol-round3.json" },
      account: CFG,
      evaluationMs: performance.now() - t0,
      results,
      ...(old.speed ? { speed: old.speed } : {}),
    },
    null,
    1,
  ) + "\n",
);

// Round 4 — synthetic tests only (no real market data).
import assert from "node:assert/strict";
import { test } from "node:test";
import { c1Lagged, stopFill } from "../src/lib/quant/round4/c1";
import { nightsAfter, swapPerNight, type CostModel } from "../src/lib/quant/round4/costs";
import { clipExtremes, foldHolidays, foldWeekends, repairDefectYearly, type DBar } from "../src/lib/quant/round4/data";
import { FTMO, normalize, simulatePath } from "../src/lib/quant/round4/ftmo";
import { monthAdd, Rates, toMonthly } from "../src/lib/quant/round4/rates";
import { clusterByCorr, cpcvPaths, cpcvSplits, nwSe, pboCscv, rng, romanoWolf, sd, stationaryIdx } from "../src/lib/quant/round4/stats";
import { ccyPanel, combine, currencyStream, emptyStream, moreiraMuirWeights } from "../src/lib/quant/round4/stream";

const near = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
function weekdays(n: number, start = "2015-01-05"): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); out.length < n; t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const flatRates = (r: Record<string, number>) => {
  const m = (v: number) => new Map(Array.from({ length: 300 }, (_, k) => [monthAdd("2000-01", k), v]));
  return new Rates({ oecd: Object.fromEntries(Object.entries(r).map(([c, v]) => [c, m(v)])) as never, callMoney: {}, proxy: {} }, "2024-12");
};
const cm0 = (rates = flatRates({ USD: 0, EUR: 0, GBP: 0, JPY: 0, CHF: 0, AUD: 0, NZD: 0, CAD: 0 })): CostModel => ({ costPips: { EURUSD: 0.6, USDJPY: 0.6, GBPUSD: 0.8, AUDUSD: 0.8, NZDUSD: 0.8, USDCAD: 0.8, USDCHF: 0.8 }, stopSlipPips: 0.5, markup: 1.5, rates, signalLag: 2 });

test("R2c defect rule flags a close≈open year and repairs c := next open", () => {
  const ds = weekdays(260);
  const bars: DBar[] = ds.map((d, i) => ({ d, o: 1 + i * 0.001, h: 1 + i * 0.001 + 0.004, l: 1 + i * 0.001 - 0.004, c: 1 + i * 0.001 + 0.00001 }));
  const r = repairDefectYearly(bars);
  assert.ok(r.years.length >= 1);
  near(r.bars[0].c, bars[1].o, 1e-12);
  // a normal series is not flagged
  const ok = ds.map((d, i) => ({ d, o: 1 + i * 0.001, h: 1 + i * 0.001 + 0.004, l: 1 + i * 0.001 - 0.004, c: 1 + i * 0.001 + 0.003 * Math.sin(i) }));
  assert.equal(repairDefectYearly(ok).years.length, 0);
});

test("R2d weekend fold: Sat → Fri (close := Sat), Sun → Mon (open := Sun)", () => {
  const b = (d: string, o: number, h: number, l: number, c: number): DBar => ({ d, o, h, l, c });
  const f = foldWeekends([b("2025-07-04", 1, 2, 0.5, 1.5), b("2025-07-05", 1.5, 2.5, 1.4, 1.6), b("2025-07-06", 1.6, 1.7, 1.55, 1.65), b("2025-07-07", 1.65, 1.8, 1.6, 1.7)], "satToFriSunToMon");
  assert.equal(f.bars.length, 2);
  assert.deepEqual(f.bars[0], { d: "2025-07-04", o: 1, h: 2.5, l: 0.5, c: 1.6 });
  assert.deepEqual(f.bars[1], { d: "2025-07-07", o: 1.6, h: 1.8, l: 1.55, c: 1.7 });
  assert.equal(f.folded, 2);
});

test("R3 holidays fold into the next weekday", () => {
  const f = foldHolidays([
    { d: "2024-12-31", o: 1, h: 1.1, l: 0.9, c: 1 },
    { d: "2025-01-01", o: 1, h: 1.5, l: 1, c: 1.4 },
    { d: "2025-01-02", o: 1.4, h: 1.45, l: 1.2, c: 1.3 },
  ]);
  assert.equal(f.bars.length, 2);
  assert.deepEqual(f.bars[1], { d: "2025-01-02", o: 1, h: 1.5, l: 1, c: 1.3 });
});

test("R5 clips unconfirmed extremes and keeps confirmed ones", () => {
  const ds = weekdays(40);
  const mk = (spike: boolean): DBar[] => ds.map((d, i) => ({ d, o: 1, h: i === 30 && spike ? 1.5 : 1.002, l: 0.998, c: 1 }));
  const lone = clipExtremes({ EURUSD: mk(true), USDJPY: mk(false), AUDCAD: mk(false) });
  assert.equal(lone.counts.EURUSD, 1);
  assert.ok(lone.panel.EURUSD[30].h < 1.01);
  const conf = clipExtremes({ EURUSD: mk(true), EURJPY: mk(true) });
  assert.equal(conf.counts.EURUSD, 0);
});

test("rates: signal lag m−2, accrual m−1, extension via proxy", () => {
  const oecd = { USD: new Map([["2020-01", 1], ["2020-02", 2], ["2020-03", 3]]), EUR: new Map([["2020-01", 0.5]]) } as never;
  const r = new Rates({ oecd, callMoney: {}, proxy: { EUR: new Map([["2020-01", 0], ["2020-02", 0.25]]) } }, "2020-04");
  assert.equal(r.signal("USD", "2020-03-15"), 1);
  assert.equal(r.accrual("USD", "2020-03-15"), 2);
  assert.equal(r.accrual("EUR", "2020-03-15"), 0.75); // 0.5 + (0.25 − 0)
  assert.equal(r.signal("USD", "2020-03-15", 1), 2);
  assert.equal(toMonthly([["2020-01-02", 1], ["2020-01-03", 3]]).get("2020-01"), 2);
});

test("swap: Wednesday triple; long earns differential minus markup", () => {
  assert.equal(nightsAfter("2026-11-11"), 3); // Wednesday
  assert.equal(nightsAfter("2026-11-13"), 1); // Friday
  const cm = cm0(flatRates({ USD: 5, EUR: 1, GBP: 0, JPY: 0, CHF: 0, AUD: 0, NZD: 0, CAD: 0 }));
  near(swapPerNight(cm, "EURUSD", 1, 1.1, "2020-06-10"), (1.1 * (1 - 5 - 1.5)) / 100 / 365, 1e-15);
  near(swapPerNight(cm, "EURUSD", -1, 1.1, "2020-06-10"), (1.1 * (5 - 1 - 1.5)) / 100 / 365, 1e-15);
});

test("stop fill: gap at open, extreme-bar midpoint, normal stop", () => {
  const ds = weekdays(30);
  const bars: DBar[] = ds.map((d) => ({ d, o: 1, h: 1.001, l: 0.999, c: 1 }));
  bars[25] = { d: ds[25], o: 0.98, h: 1, l: 0.97, c: 0.99 };
  near(stopFill(bars, 25, 1, 0.99, 0.00005), 0.98 - 0.00005, 1e-12);
  bars[26] = { d: ds[26], o: 1, h: 1, l: 0.9, c: 0.95 };
  near(stopFill(bars, 26, 1, 0.99, 0), (0.99 + 0.9) / 2, 1e-12);
  bars[27] = { d: ds[27], o: 1, h: 1.001, l: 0.9985, c: 1 };
  near(stopFill(bars, 27, 1, 0.999, 0), 0.999, 1e-12);
});

test("C1 lagged: entry at the close after the signal, never before", () => {
  // up-trend with a deep pullback creates a long signal; check entry index = signal + 1
  const ds = weekdays(400);
  let p = 1;
  const bars: DBar[] = ds.map((d, i) => {
    p *= i > 300 && i < 306 ? 0.993 : 1.0012 + 0.0004 * Math.sin(i / 3);
    return { d, o: p, h: p * 1.002, l: p * 0.998, c: p };
  });
  const tr = c1Lagged("EURUSD", bars, cm0());
  assert.ok(tr.length > 0);
  for (const t of tr) {
    assert.equal(t.entryIdx, t.sigIdx + 1);
    assert.ok(t.exitIdx > t.entryIdx);
    near(t.entryPx, bars[t.entryIdx].c, 1e-12);
  }
});

test("currency stream: long EUR P&L and costs", () => {
  const ds = weekdays(5);
  const mk = (c: number[]) => c.map((v, i) => ({ d: ds[i], o: v, h: v, l: v, c: v }));
  const bars = { EURUSD: mk([1, 1, 1.1, 1.1, 1.1]), USDJPY: mk([100, 100, 100, 100, 100]), GBPUSD: mk([1, 1, 1, 1, 1]), AUDUSD: mk([1, 1, 1, 1, 1]), NZDUSD: mk([1, 1, 1, 1, 1]), USDCAD: mk([1, 1, 1, 1, 1]), USDCHF: mk([1, 1, 1, 1, 1]) };
  const cp = ccyPanel(ds, bars);
  const cm = { ...cm0(), markup: 0 };
  const s = currencyStream("t", cp, [{ exec: 1, w: { EUR: 1 } }], cm);
  near(s.ret[1], -0.00006, 1e-12); // entry cost 0.6 pip on notional 1
  near(s.ret[2], 0.1, 1e-12); // units 1 × (1.1 − 1)
  assert.equal(s.nTrades, 1);
});

test("combine + Moreira-Muir weights are lagged and capped at 2", () => {
  const ds = weekdays(400);
  const base = new Float64Array(400).map((_, i) => (i < 300 ? 0.01 * Math.sin(i) : 0.0001 * Math.sin(i)));
  const W = moreiraMuirWeights(ds, base);
  assert.ok(Math.max(...W) <= 2 + 1e-12);
  assert.equal(W[0], 0);
  const a = emptyStream("a", ds);
  a.ret.fill(0.001);
  const c = combine("c", [a], [new Float64Array(400).fill(2)]);
  near(c.ret[10], 0.002, 1e-15);
});

test("stats: stationary bootstrap determinism, NW ≈ iid SE, Romano-Wolf and clustering", () => {
  const u1 = rng(1);
  const u2 = rng(1);
  assert.deepEqual(stationaryIdx(50, 5, u1), stationaryIdx(50, 5, u2));
  const u = rng(3);
  const noise = Array.from({ length: 4000 }, () => u() - 0.5);
  near(nwSe(noise, 0), sd(noise) / Math.sqrt(4000) * Math.sqrt(3999 / 4000), 1e-4);
  const strong = noise.map((x) => x + 0.08);
  const rw = romanoWolf([strong, noise, noise.map((x) => -x)], 500);
  assert.ok(rw.p[0] < 0.01 && rw.p[1] > 0.05);
  const cl = clusterByCorr([noise, noise.map((x) => x * 2 + 0.001), strong.map((x, i) => x * (i % 2 ? 1 : -1))]);
  assert.equal(cl.length, 2);
});

test("PBO via CSCV: pure noise ≈ 0.5, one real edge ≈ 0", () => {
  // single noise draws scatter widely (a series with a lucky full-sample mean stays best), so average over seeds
  let acc = 0;
  let noise: number[][] = [];
  for (let seed = 1; seed <= 12; seed++) {
    const u = rng(seed);
    noise = Array.from({ length: 20 }, () => Array.from({ length: 800 }, () => u() - 0.5));
    acc += pboCscv(noise, 8).pbo;
  }
  const avg = acc / 12;
  assert.ok(avg > 0.35 && avg < 0.75, `${avg}`);
  const edge = [...noise.slice(1), noise[0].map((x) => x + 0.2)];
  assert.ok(pboCscv(edge, 8).pbo < 0.05);
});

test("CPCV: 45 splits and 9 paths for G=10, k=2; purge/embargo remove train days", () => {
  const sp = cpcvSplits(1000, 10, 2, 21, 21);
  assert.equal(sp.length, 45);
  assert.equal(cpcvPaths(10, 2).length, 9);
  const s = sp[0]; // test groups 0 and 1 → days 0..199 + embargo
  assert.equal(s.train[150], 0);
  assert.equal(s.train[215], 0);
  assert.equal(s.train[230], 1);
});

test("FTMO simulator: steady gains pass both phases; a crash breaches the daily limit", () => {
  const ds = weekdays(900);
  const st = emptyStream("x", ds);
  for (let t = 0; t < 900; t++) {
    st.ret[t] = t % 2 ? 0.004 : -0.002; // vol and drift
    st.worst[t] = -0.003;
    st.gross[t] = 1;
    st.active[t] = 1;
  }
  const ns = normalize(st);
  const path = Int32Array.from({ length: 600 }, (_, k) => 260 + k);
  const r = simulatePath(ns, path, { sigmaCap: 0.08, kappa: 0 }, (j) => (j + 1) % 21 === 0);
  assert.ok(r.p1 < Infinity && r.p2 > r.p1 && r.p2 < Infinity);
  assert.ok(r.payouts > 0);
  // crash day: intraday worst far beyond 5 %
  const crash = emptyStream("c", ds);
  for (let t = 0; t < 900; t++) {
    crash.ret[t] = t % 2 ? 0.001 : -0.001;
    crash.worst[t] = t === 400 ? -0.5 : -0.001;
    crash.gross[t] = 1;
    crash.active[t] = 1;
  }
  const nc = normalize(crash);
  const r2 = simulatePath(nc, Int32Array.from({ length: 200 }, (_, k) => 300 + k), { sigmaCap: 0.12, kappa: 0 }, () => false);
  assert.equal(r2.breach, "daily");
  assert.ok(FTMO.fee > 0);
});

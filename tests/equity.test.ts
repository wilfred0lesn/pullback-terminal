import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeStock, cleanBars, pcaPanel, sectorEtf, watchlistPca, type EquityBars } from "../src/lib/quant/equity";
import { annVol, fitGarch, forecastVar } from "../src/lib/quant/equity/garch";
import { fitHmm2, hmmUsable } from "../src/lib/quant/equity/hmm";
import { alignedReturns, regress } from "../src/lib/quant/equity/market";
import { eigSym, nelderMead, rng } from "../src/lib/quant/equity/math";
import { drawdowns, sharpe, shape, varEs, volYZ, ytd } from "../src/lib/quant/equity/risk";
import { varianceRatio } from "../src/lib/quant/equity/trend";

const near = (a: number, b: number, eps: number, msg = "") => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b} (±${eps})`);

function gauss(r: () => number): () => number {
  return () => {
    const u = Math.max(r(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  };
}

function dates(n: number, start = Date.UTC(2020, 0, 1)): string[] {
  const out: string[] = [];
  let t = start;
  while (out.length < n) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
    t += 86400000;
  }
  return out;
}

function barsFromReturns(sym: string, r: number[], d = dates(r.length + 1)): EquityBars {
  const c = [100];
  for (const x of r) c.push(c[c.length - 1] * Math.exp(x));
  return { sym, d, o: c.map((x, i) => (i ? c[i - 1] : x)), h: c.map((x, i) => Math.max(x, i ? c[i - 1] : x) * 1.002), l: c.map((x, i) => Math.min(x, i ? c[i - 1] : x) * 0.998), c, v: c.map(() => 1e6) };
}

function simGarch(n: number, omega: number, a: number, b: number, seed: number): number[] {
  const g = gauss(rng(seed));
  let s2 = omega / (1 - a - b);
  const r: number[] = [];
  for (let i = 0; i < n; i++) {
    const e = Math.sqrt(s2) * g();
    r.push(e);
    s2 = omega + a * e * e + b * s2;
  }
  return r;
}

test("Nelder-Mead finder minimum af Rosenbrock", () => {
  const f = (x: number[]) => (1 - x[0]) ** 2 + 100 * (x[1] - x[0] ** 2) ** 2;
  const res = nelderMead(f, [-1.2, 1], { maxIter: 5000, tol: 1e-14 });
  near(res.x[0], 1, 1e-3);
  near(res.x[1], 1, 2e-3);
});

test("Jacobi-egenværdier for kendt symmetrisk matrix", () => {
  const { values, vectors } = eigSym([
    [2, 1],
    [1, 2],
  ]);
  near(values[0], 3, 1e-10);
  near(values[1], 1, 1e-10);
  near(Math.abs(vectors[0][0]), Math.SQRT1_2, 1e-10);
});

test("drawdown, YTD og VaR/ES på kendte tal", () => {
  const dd = drawdowns([100, 120, 90, 110, 130, 117]);
  near(dd.maxDD, -0.25, 1e-12);
  near(dd.curDD, -0.1, 1e-12);
  assert.equal(dd.daysSinceHigh, 1);
  near(ytd(["2024-12-31", "2025-01-02", "2025-01-03"], [100, 105, 110])!, 0.1, 1e-12);
  const r = Array.from({ length: 1000 }, (_, i) => (i - 499.5) / 10000);
  const v = varEs(r, 0.95)!;
  near(v.var, 0.04495, 2e-4);
  assert.ok(v.es > v.var);
});

test("Jarque-Bera: normal ikke afvist, Student-t afvist", () => {
  const g = gauss(rng(1));
  const norm = Array.from({ length: 3000 }, g);
  assert.ok(shape(norm)!.jbP > 0.01);
  const u = rng(13);
  const fat = Array.from({ length: 3000 }, () => g() * (u() < 0.1 ? 4 : 1));
  assert.ok(shape(fat)!.jbP < 1e-6);
  assert.ok(shape(fat)!.exKurt > 1);
});

test("Sharpe: SE ≈ √(1/n) for normal og PSR i [0,1]", () => {
  const g = gauss(rng(2));
  const r = Array.from({ length: 2520 }, () => 0.0005 + 0.01 * g());
  const s = sharpe(r)!;
  near(s.value.se, Math.sqrt(252 / 2520) * Math.sqrt(1 + 0.5 * (0.05) ** 2), 0.02);
  assert.ok(s.psr0 > 0 && s.psr0 < 1);
  assert.ok(s.value.lo < s.value.value && s.value.value < s.value.hi);
  assert.equal(sharpe(r.slice(0, 100)), null);
});

test("Yang-Zhang ≈ sand vol for GBM med intradag-sti", () => {
  const g = gauss(rng(3));
  const sig = 0.2 / Math.sqrt(252);
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  let p = 100;
  for (let d = 0; d < 400; d++) {
    p *= Math.exp(sig * 0.3 * g()); // overnight
    const op = p;
    let hi = p;
    let lo = p;
    for (let k = 0; k < 78; k++) {
      p *= Math.exp(sig * Math.sqrt(0.91 / 78) * g());
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
    o.push(op);
    h.push(hi);
    l.push(lo);
    c.push(p);
  }
  near(volYZ(o, h, l, c, 252)!, 0.2, 0.025);
});

test("OLS + HC1: genfinder beta og CI dækker sand værdi", () => {
  const g = gauss(rng(4));
  const x = Array.from({ length: 500 }, () => 0.01 * g());
  const y = x.map((xi) => 0.0002 + 1.3 * xi + 0.01 * g());
  const reg = regress(y, x)!;
  near(reg.beta.value, 1.3, 0.15);
  assert.ok(reg.beta.lo < 1.3 && reg.beta.hi > 1.3);
  near(reg.beta.se, 0.01 / (0.01 * Math.sqrt(500)), 0.015);
  assert.equal(regress(y.slice(0, 10), x.slice(0, 10)), null);
});

test("alignedReturns parrer kun fælles datoer", () => {
  const a = alignedReturns(["d1", "d2", "d3", "d4"], [10, 11, 12, 13], ["d1", "d3", "d4"], [100, 110, 121]);
  assert.deepEqual(a.d, ["d3", "d4"]);
  near(a.y[0], 12 / 10 - 1, 1e-12);
  near(a.x[0], 0.1, 1e-12);
});

test("GARCH(1,1) genfinder parametre fra simuleret serie", () => {
  const r = simGarch(3000, 1e-6, 0.08, 0.9, 5);
  const f = fitGarch(r)!;
  assert.ok(f.converged);
  near(f.alpha, 0.08, 0.04, "alpha");
  near(f.persistence, 0.98, 0.02, "persistens");
  // prognosen konvergerer mod den ubetingede varians
  near(forecastVar(f, 5000), f.uncVar, f.uncVar * 0.02);
  assert.ok(annVol(f.uncVar) > 0);
});

test("GARCH på iid støj: ingen fit, der ligner klyngning (null eller ikke konvergeret / lav α)", () => {
  const g = gauss(rng(6));
  const r = Array.from({ length: 1500 }, () => 0.01 * g());
  const f = fitGarch(r);
  assert.ok(f === null || !f.converged || f.alpha < 0.05);
  assert.equal(fitGarch(r.slice(0, 200)), null);
});

test("Variance ratio: ≈1 for iid, >1 og signifikant for positivt autokorreleret", () => {
  const g = gauss(rng(7));
  const iid = Array.from({ length: 2000 }, () => 0.01 * g());
  const v0 = varianceRatio(iid, 5)!;
  near(v0.vr, 1, 0.15);
  const ar: number[] = [0];
  for (let i = 1; i < 2000; i++) ar.push(0.3 * ar[i - 1] + 0.01 * g());
  const v1 = varianceRatio(ar, 5)!;
  assert.ok(v1.vr > 1.3 && v1.p < 0.001);
});

test("HMM genfinder to vol-regimer", () => {
  const g = gauss(rng(8));
  const r: number[] = [];
  let s = 0;
  const u = rng(9);
  for (let i = 0; i < 2000; i++) {
    if (u() < (s === 0 ? 0.01 : 0.03)) s = 1 - s;
    r.push((s === 0 ? 0.007 : 0.025) * g());
  }
  const f = fitHmm2(r)!;
  assert.ok(hmmUsable(f));
  const hi = Math.sqrt(f.var[f.high]);
  const lo = Math.sqrt(f.var[1 - f.high]);
  near(hi, 0.025, 0.004);
  near(lo, 0.007, 0.0015);
});

test("PCA: én fælles faktor giver PC1 dominerende og 1 komponent over støj", () => {
  const g = gauss(rng(10));
  const n = 600;
  const mkt = Array.from({ length: n }, () => 0.01 * g());
  const series = ["A", "B", "C", "D", "E"].map((s) => barsFromReturns(s, mkt.map((m) => m + 0.006 * g())));
  const p = watchlistPca(series)!;
  assert.ok(p.explained[0] > 0.6);
  assert.equal(p.nSignal, 1);
  near(p.explained.reduce((a, b) => a + b, 0), 1, 1e-9);
  assert.equal(pcaPanel(series.slice(0, 2)).status, "insufficient");
  assert.equal(pcaPanel(series).status, "ok");
});

test("analyzeStock: fuld serie giver alle paneler, kort serie giver 'insufficient' uden exceptions", () => {
  const spyR = simGarch(1300, 1e-6, 0.08, 0.9, 11);
  const g = gauss(rng(12));
  const d = dates(1301);
  const spy = barsFromReturns("SPY", spyR, d);
  const stock = barsFromReturns("TEST", spyR.map((m) => 1.2 * m + 0.008 * g()), d);
  const res = analyzeStock(stock, spy);
  const ids = res.panels.map((p) => p.id);
  assert.deepEqual(ids, ["perf", "market", "vol", "dist", "sharpe", "trend", "regime"]);
  for (const p of res.panels) assert.ok(p.status !== "error", p.id);
  near(res.metrics.market!.beta.value, 1.2, 0.15);
  assert.ok(res.metrics.garch !== null);
  assert.ok(JSON.stringify(res).length < 400_000);
  // Determinisme
  assert.equal(JSON.stringify(analyzeStock(stock, spy)), JSON.stringify(res));

  const short = analyzeStock({ ...stock, d: stock.d.slice(0, 100), o: stock.o.slice(0, 100), h: stock.h.slice(0, 100), l: stock.l.slice(0, 100), c: stock.c.slice(0, 100), v: stock.v.slice(0, 100) }, spy);
  assert.ok(short.panels.every((p) => p.status === "insufficient"));
  const noBench = analyzeStock(stock, null);
  assert.equal(noBench.panels.find((p) => p.id === "market")!.status, "error");
});

test("cleanBars fjerner NaN, nul-kurser og dubletter", () => {
  const b: EquityBars = { sym: "X", d: ["a", "b", "b", "c", "d"], o: [1, 1, 1, NaN, 1], h: [1, 1, 1, 1, 1], l: [1, 1, 1, 1, 1], c: [1, 2, 2, 3, 0], v: [0, 0, 0, 0, 0] };
  assert.deepEqual(cleanBars(b).d, ["a", "b"]);
});

test("sektor-mapping inkl. ukendt", () => {
  assert.equal(sectorEtf("aapl"), "XLK");
  assert.equal(sectorEtf("NVO"), "XLV");
  assert.equal(sectorEtf("ZZZZ"), "ukendt");
});

test("minimumskrav er parametre, og PCA kan køre på udsnit med begrænset matrix", () => {
  const spyR = simGarch(520, 1e-6, 0.08, 0.9, 21);
  const d = dates(521);
  const spy = barsFromReturns("SPY", spyR, d);
  const res = analyzeStock(spy, spy);
  assert.equal(res.panels.find((p) => p.id === "vol")!.status, "ok");
  const strict = analyzeStock(spy, spy, { minModelBars: 1000 });
  assert.equal(strict.panels.find((p) => p.id === "vol")!.status, "insufficient");
  const g = gauss(rng(22));
  const many = Array.from({ length: 40 }, (_, i) => barsFromReturns(`S${i}`, spyR.map((m) => m + 0.01 * g()), d));
  const full = pcaPanel(many, undefined, 10);
  assert.equal((full.views[1] as { labels: string[] }).labels.length, 10);
  const sub = pcaPanel(many, ["S1", "S2", "S3", "S4"]);
  assert.deepEqual((sub.views[1] as { labels: string[] }).labels, ["S1", "S2", "S3", "S4"]);
});

test("ujusteret 10:1-split findes og justeres; normale data røres ikke", () => {
  const g = gauss(rng(31));
  const r = Array.from({ length: 600 }, () => 0.015 * g());
  const b = barsFromReturns("NVDA", r);
  const k = 300;
  const raw = { ...b, o: b.o.map((x, i) => (i < k ? x * 10 : x)), h: b.h.map((x, i) => (i < k ? x * 10 : x)), l: b.l.map((x, i) => (i < k ? x * 10 : x)), c: b.c.map((x, i) => (i < k ? x * 10 : x)) };
  const res = analyzeStock(raw, null);
  assert.deepEqual(res.metrics.splitsAdjusted, [{ d: b.d[k], ratio: 10 }]);
  assert.ok(res.metrics.perf.maxDD > -0.6);
  assert.deepEqual(analyzeStock(b, null).metrics.splitsAdjusted, []);
});

test("årsagskoder: kort historik, manglende benchmark og manglende konvergens skelnes", () => {
  const g = gauss(rng(41));
  const d = dates(601);
  const iid = barsFromReturns("IID", Array.from({ length: 600 }, () => 0.01 * g()), d);
  const res = analyzeStock(iid, null);
  assert.equal(res.panels.find((p) => p.id === "market")!.reason, "no-benchmark");
  for (const p of res.panels.filter((x) => x.status === "insufficient")) assert.ok(p.reason === "no-convergence" || p.reason === "short-history", p.id);
  const short = analyzeStock({ ...iid, d: iid.d.slice(0, 50), o: iid.o.slice(0, 50), h: iid.h.slice(0, 50), l: iid.l.slice(0, 50), c: iid.c.slice(0, 50), v: iid.v.slice(0, 50) }, iid);
  assert.ok(short.panels.every((p) => p.reason === "short-history"));
  assert.ok(res.panels.every((p) => !/\d,\d/.test((p.note ?? "").replace("GARCH(1,1)", ""))), "punktum som decimaltegn i noter");
});

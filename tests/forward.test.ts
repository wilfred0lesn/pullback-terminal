import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { expectedSampleSize, ksTwoSample, llrIncrement, meanEst, MONITOR, monitorPanels, runMonitor, sprtBounds, type FwdModelTrade } from "../src/lib/quant/forward/monitor";
import { OOS_BENCHMARK, OOS_BENCHMARK_HASH } from "../src/lib/quant/forward/oosBenchmark";

const ROOT = join(import.meta.dirname, "..");
const sha = (f: string) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex");

test("forseglingen er intakt, og koden bruger præcis de forseglede parametre", () => {
  assert.equal(sha("research/forward-monitor.json"), MONITOR.sealSha256);
  assert.ok(readFileSync(join(ROOT, "research/forward-monitor.sha256"), "utf8").startsWith(MONITOR.sealSha256));
  const p = JSON.parse(readFileSync(join(ROOT, "research/forward-monitor.json"), "utf8"));
  assert.equal(p.forwardSample.startDate, MONITOR.startDate);
  assert.equal(p.sprt.mu0, MONITOR.mu0);
  assert.equal(p.sprt.mu1, MONITOR.mu1);
  assert.equal(p.sprt.sigma, MONITOR.sigma);
  assert.equal(p.sprt.alpha, MONITOR.alpha);
  assert.equal(p.sprt.beta, MONITOR.beta);
  assert.equal(p.ks.level, MONITOR.ksLevel);
  assert.equal(p.ks.minN, MONITOR.ksMinN);
  assert.equal(p.benchmark.dataHash, OOS_BENCHMARK_HASH);
  const body = JSON.stringify(OOS_BENCHMARK);
  assert.equal(createHash("sha256").update(body).digest("hex"), OOS_BENCHMARK_HASH);
  assert.equal(OOS_BENCHMARK.length, p.benchmark.n);
  const cand = readFileSync(join(ROOT, "research/forward-candidates.sha256"), "utf8").split(" ")[0];
  assert.equal(sha("research/forward-candidates.json"), cand);
});

test("SPRT-grænser og forventet stikprøvestørrelse", () => {
  const { upper, lower } = sprtBounds();
  assert.ok(Math.abs(upper - Math.log(9)) < 1e-12 && Math.abs(lower + Math.log(9)) < 1e-12);
  const en = expectedSampleSize();
  // Δ²/(2σ²) = 0.0771²/(2·0.5037) ≈ 0.0059 → E[N] ≈ 0.8·ln9/0.0059 ≈ 298
  assert.ok(en.h0 > 250 && en.h0 < 350, `${en.h0}`);
  assert.ok(Math.abs(en.h0 - en.h1) < 1e-9);
  assert.ok(llrIncrement(MONITOR.mu0) < 0 && llrIncrement(MONITOR.mu1) > 0);
  assert.equal(llrIncrement(100), llrIncrement(5));
});

test("KS: samme fordeling høj p, forskudt fordeling lav p", () => {
  const a = Array.from({ length: 300 }, (_, i) => Math.sin(i * 12.9898) * 2);
  const b = Array.from({ length: 300 }, (_, i) => Math.sin(i * 78.233) * 2);
  assert.ok(ksTwoSample(a, b).p > 0.05);
  assert.ok(ksTwoSample(a, b.map((x) => x + 1.5)).p < 0.001);
});

function synth(n: number, mu: number, seed: number, start = "2026-11-16"): FwdModelTrade[] {
  let s = seed;
  const u = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out: FwdModelTrade[] = [];
  const t0 = Date.parse(start);
  for (let i = 0; i < n; i++) {
    const g = Math.sqrt(-2 * Math.log(Math.max(u(), 1e-12))) * Math.cos(2 * Math.PI * u());
    const d = new Date(t0 + i * 86400000 * 13).toISOString().slice(0, 10);
    out.push({ sym: "EURUSD", signalDate: d, exitDate: d, r: mu + MONITOR.sigma * g });
  }
  return out;
}

test("monitoren: ingen forward-data giver 'for tidligt', aldrig exceptions", () => {
  const hist = synth(80, 0.04, 3, "2023-12-01").map((t) => ({ ...t, signalDate: "2023-01-01" }));
  const m = runMonitor(hist, []);
  assert.equal(m.model.n, 0);
  assert.equal(m.sprt.status, "for-tidligt");
  assert.equal(m.ks, null);
  const panels = monitorPanels(m);
  assert.equal(panels[0].status, "ok");
  assert.equal(panels[1].status, "insufficient");
});

test("monitoren: tydeligt negativ edge udløser 'tabt edge', backtest-edge gør ikke", () => {
  const bad = runMonitor(synth(1500, -0.25, 5), []);
  assert.equal(bad.sprt.status, "tabt-edge");
  const good = runMonitor(synth(1500, 0.2, 7), []);
  assert.equal(good.sprt.status, "forenelig");
  assert.ok(good.ks !== null);
});

test("journal og eksekveringsafvigelse matches på symbol + signaldato", () => {
  const model = synth(5, 0.1, 9);
  const journal = model.map((t) => ({ sym: t.sym, signalDate: t.signalDate, openedDate: t.signalDate, r: t.r - 0.05 }));
  const m = runMonitor(model, journal);
  assert.equal(m.execution.matched, 5);
  assert.ok(Math.abs(m.execution.mean! + 0.05) < 1e-12);
  assert.equal(meanEst([]).mean, null);
});

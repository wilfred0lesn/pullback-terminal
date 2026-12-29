import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrapCI, fxVolContext, fxVolPanel, kellyFraction, kellyPanel, kellyRef, passSensitivity, passSensitivityPanel, rStatsCI, rStatsRows, wilson } from "../src/lib/quant/riskref";
import type { McInput } from "../src/lib/quant/montecarlo";

const near = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test("Wilson-interval matcher kendt værdi (8/10)", () => {
  const [lo, hi] = wilson(8, 10)!;
  near(lo, 0.4902, 1e-3);
  near(hi, 0.9433, 1e-3);
  assert.equal(wilson(0, 0), null);
});

test("rStatsCI: CI'er omslutter estimaterne", () => {
  const r = Array.from({ length: 200 }, (_, i) => (i % 3 === 0 ? -1 : 0.6) + 0.001 * i);
  const s = rStatsCI(r)!;
  assert.ok(s.expCI[0] < s.expR && s.expR < s.expCI[1]);
  assert.ok(s.winCI[0] < s.win && s.win < s.winCI[1]);
  assert.ok(s.pfCI![0] < s.pf && s.pf < s.pfCI![1]);
  assert.equal(rStatsRows(s).length, 4);
  assert.equal(rStatsCI([1, 2]), null);
  assert.equal(bootstrapCI([1, 2, 3], (x) => x[0]), null);
});

test("Kelly: binær p=0.6, 1:1 giver f* = 0.2; negativ edge giver 0", () => {
  const r = [...Array(60).fill(1), ...Array(40).fill(-1)];
  near(kellyFraction(r), 0.2, 1e-6);
  assert.equal(kellyFraction([...Array(40).fill(1), ...Array(60).fill(-1)]), 0);
  const k = kellyRef(r, 64, 95, 9110)!;
  assert.ok(k.ci && k.ci[0] < 0.2 && k.ci[1] > 0.2);
  const p = kellyPanel(k);
  assert.equal(p.status, "ok");
  assert.match(p.note!, /long-term growth.*does not maximise the chance to pass/);
  assert.equal(kellyPanel(kellyRef(r.slice(0, 10), 1, 1, 1)).status, "insufficient");
});

test("F2: P(pass) stiger monotont med E[R] i CPPI-simulatoren", () => {
  const samples = Array.from({ length: 300 }, (_, i) => ({ r: [-1, -1, 1.2, 0.4, -0.3, 0.8][i % 6], rpl: 100 }));
  const base: McInput = { balance: 100000, acctSize: 100000, targetPct: 10, maxLossPct: 10, safetyUsd: 300, kCush: 0.25, capPct: 0.022, lotStep: 0.01, samples, tradesPerYear: 27, horizon: 54, paths: 1500, block: 5, seed: 1, keep: 0 };
  const s = passSensitivity(base, 0.04, 0.04, 9);
  for (let i = 1; i < s.points.length; i++) assert.ok(s.points[i].pPass >= s.points[i - 1].pPass - 0.01, `ikke monoton ved ${i}`);
  assert.ok(s.points[s.points.length - 1].pPass > s.points[0].pPass + 0.05);
  const p = passSensitivityPanel(s, 0.04, 2);
  assert.equal(p.status, "ok");
});

test("F4: GARCH-vol-kontekst på simuleret FX-serie", () => {
  let s2 = 0.00004;
  let seed = 3;
  const u = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const c = [1.1];
  for (let i = 0; i < 1300; i++) {
    const z = Math.sqrt(-2 * Math.log(Math.max(u(), 1e-12))) * Math.cos(2 * Math.PI * u());
    const e = Math.sqrt(s2) * z;
    c.push(c[c.length - 1] * Math.exp(e));
    s2 = 0.0000004 + 0.05 * e * e + 0.94 * s2;
  }
  const v = fxVolContext("EURUSD", c)!;
  assert.ok(v.vol21Lo < v.vol21 && v.vol21 < v.vol21Hi);
  assert.ok(v.volNow > 0.03 && v.volNow < 0.3);
  assert.equal(fxVolContext("X", c.slice(0, 100)), null);
  assert.equal(fxVolPanel([v, null], ["EURUSD", "X"]).status, "ok");
});

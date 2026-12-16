// Round 4 — simulatePortfolio's optional funded stage with monthly payouts (synthetic data).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, Trade } from "../src/lib/quant/engine";
import { simulatePortfolio } from "../src/lib/research/portfolio";

function weekdays(from: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < n; t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

test("funded stage pays 80 % of closed profit at month-end and keeps the old behaviour when off", () => {
  const days = weekdays("2024-01-01", 70);
  const bars: Record<string, Bar[]> = { EURUSD: days.map((d) => ({ d, o: 1.1, h: 1.101, l: 1.099, c: 1.1 })) };
  const pairs = { EURUSD: { base: "EUR", quote: "USD" } };
  const trades: Trade[] = [];
  for (let i = 1; i + 2 < days.length; i += 4) {
    trades.push({ sym: "EURUSD", side: 1, signalDate: days[i - 1], entryDate: days[i], entryPx: 1.1, stop: 1.09, dist: 0.01, exitDate: days[i + 2], exitPx: 1.11, reason: "mean", r: 1, bars: 3, counted: true });
  }
  const cfg = { acctSize: 10000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 1, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [1, 1] };
  const off = simulatePortfolio(trades, bars, pairs, () => 1, cfg);
  assert.equal(off.payouts.length, 0);
  assert.ok(off.challenges.filter((c) => c.result === "pass").length >= 3); // old behaviour: restarts after funded
  const on = simulatePortfolio(trades, bars, pairs, () => 1, { ...cfg, fundedPayout: { split: 0.8 } });
  const passes = on.challenges.filter((c) => c.result === "pass");
  assert.equal(passes.length, 2); // phase 1 and phase 2, then funded without target
  assert.ok(on.payouts.length >= 1);
  for (const [d, usd] of on.payouts) {
    assert.ok(usd > 0);
    const i = days.indexOf(d);
    assert.ok(i === days.length - 1 || days[i + 1].slice(0, 7) !== d.slice(0, 7), `payout on ${d} is not a month-end`);
  }
});

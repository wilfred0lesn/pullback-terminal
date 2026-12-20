import assert from "node:assert/strict";
import { test } from "node:test";
import { mcPool, oneSlotTrades } from "../src/lib/derive";
import type { ModelTrade, Snapshot } from "../src/lib/snapshot";

const t = (sym: number, entry: string, exit: string, r: number, reason = 0): ModelTrade => [sym, 1, entry, entry, exit, 1, 1, r, reason, 1];
function snapOf(trades: ModelTrade[]): Snapshot {
  const mean = trades.reduce((s, x) => s + x[7], 0) / trades.length;
  return {
    lastClosed: "2026-12-18",
    syms: [
      { sym: "EURUSD", stopDistNext: 0.01, pip: 0.0001, usdPerUnit: 1 },
      { sym: "GBPAUD", stopDistNext: 0.01, pip: 0.0001, usdPerUnit: 0.65 },
    ],
    model: { syms: ["EURUSD", "GBPAUD"], trades },
    mc: trades.map((x) => [x[7], x[0]]),
    portfolio: { all: { tradesPerYear: 40, expR: mean } },
  } as unknown as Snapshot;
}

test("én plads: overlap springes over, exit frigør samme dag, stop først dagen efter", () => {
  const s = snapOf([
    t(1, "2026-01-05", "2026-01-08", 0.1), // dyrere end EURUSD samme dag
    t(0, "2026-01-05", "2026-01-07", 0.2),
    t(1, "2026-01-06", "2026-01-09", 0.3), // overlapper
    t(1, "2026-01-07", "2026-01-12", -1, 2), // pladsen er fri samme dag
    t(0, "2026-01-12", "2026-01-13", 0.4), // stop samme dag: ikke fri endnu
    t(0, "2026-01-13", "2026-01-14", 0.5),
  ]);
  assert.deepEqual(oneSlotTrades(s), [1, 3, 5]);
});

test("puljen: kun ved én plads, samme gennemsnit og takt efter egne handler", () => {
  const trades: ModelTrade[] = [];
  for (let i = 0; i < 100; i++) {
    const d = (k: number) => new Date(Date.UTC(2022, 0, 3 + i * 14 + k)).toISOString().slice(0, 10);
    trades.push(t(0, d(0), d(3), i % 2 ? 0.8 : -0.4), t(1, d(1), d(4), i % 2 ? 0.2 : -0.6));
  }
  const s = snapOf(trades);
  const one = mcPool(s, { lotUnits: 1e5, maxOpen: 1 });
  const two = mcPool(s, { lotUnits: 1e5, maxOpen: 2 });
  const mean = (l: { r: number }[]) => l.reduce((a, x) => a + x.r, 0) / l.length;
  assert.equal(one.oneSlot, true);
  assert.equal(one.samples.length, 100);
  assert.equal(one.tradesPerYear, 20);
  assert.ok(Math.abs(mean(one.samples) - mean(two.samples)) < 1e-12);
  assert.deepEqual([two.oneSlot, two.samples.length, two.tradesPerYear], [false, 200, 40]);
  // Ældre snapshot uden modelhandler: uændret pulje i stedet for en fejl
  assert.equal(mcPool({ ...s, model: undefined } as unknown as Snapshot, { lotUnits: 1e5, maxOpen: 1 }).oneSlot, false);
});

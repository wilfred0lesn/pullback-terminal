import assert from "node:assert/strict";
import { test } from "node:test";
import { atrPercentile, kmMedian, oneSlot, priorityOf, rng, variantTrades, VARIANTS, type STrade } from "../scripts/swarm/eval-entries";
import { DEFAULT_PARAMS, SYMBOLS } from "../src/lib/config";
import { runEngine, type Bar } from "../src/lib/quant/engine";

function fakeBars(n: number, seed: number): Bar[] {
  const r = rng(seed);
  const out: Bar[] = [];
  let c = 1.1;
  for (let i = 0; out.length < n; i++) {
    const day = new Date(Date.UTC(2015, 0, 1 + i));
    if (day.getUTCDay() % 6 === 0) continue;
    const o = c;
    c = o * (1 + (r() - 0.5) * 0.014 + 0.002 * Math.sin(out.length / 90));
    out.push({ d: day.toISOString().slice(0, 10), o, h: Math.max(o, c) * (1 + r() * 0.003), l: Math.min(o, c) * (1 - r() * 0.003), c });
  }
  return out;
}
const spec = SYMBOLS[0];
const costs = { [spec.sym]: 0.6 };
const strip = (l: { signalDate: string; exitDate: string; reason: string; r: number }[]) => l.map((t) => [t.signalDate, t.exitDate, t.reason, t.r.toFixed(9)]);

test("swarm-entries: H0 giver samme handler som runEngine", () => {
  const bars = fakeBars(9000, 5);
  const eng = runEngine(spec.sym, bars, spec.pip, { ...DEFAULT_PARAMS, costPips: 0.6, swapPipsPerNight: 0.5, stopSlipPips: 0.5 }).trades;
  assert.ok(eng.length > 20);
  assert.deepEqual(strip(variantTrades(spec, bars, VARIANTS[0], costs)), strip(eng));
});

test("swarm-entries: ingen variant bruger fremtidige bars", () => {
  const bars = fakeBars(2000, 9);
  const to = bars[1400].d;
  for (const v of VARIANTS)
    assert.deepEqual(strip(variantTrades(spec, bars.slice(0, 1401), v, costs)), strip(variantTrades(spec, bars, v, costs).filter((t) => t.exitDate <= to)), v.id);
});

test("swarm-entries: ATR-percentil, én plads og Kaplan-Meier", () => {
  assert.equal(atrPercentile([1, 2, 3, 4], 4, 2)[3], 1);
  assert.equal(atrPercentile([4, 3, 2, 1], 4, 2)[3], 0.25);
  const t = (sym: string, entryDate: string, exitDate: string, reason: string, costR: number) => ({ sym, entryDate, exitDate, reason, costR }) as STrade;
  const got = oneSlot([t("EURUSD", "2024-01-02", "2024-01-05", "mean", 0.02), t("GBPUSD", "2024-01-02", "2024-01-04", "stop", 0.01), t("USDJPY", "2024-01-04", "2024-01-08", "mean", 0.01), t("AUDUSD", "2024-01-05", "2024-01-09", "mean", 0.01)], priorityOf());
  assert.deepEqual(got.map((x) => x.sym), ["GBPUSD", "AUDUSD"]);
  assert.equal(kmMedian([{ t: 1, event: true }, { t: 2, event: true }, { t: 9, event: false }, { t: 9, event: false }]), 2);
  assert.equal(kmMedian([{ t: 1, event: true }, { t: 9, event: false }, { t: 9, event: false }]), null);
});

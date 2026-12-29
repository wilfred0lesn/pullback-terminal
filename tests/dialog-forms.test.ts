import assert from "node:assert/strict";
import { test } from "node:test";
import { closeStart, settingsPatch, settingsText } from "../src/components/calc/forms";
import { parseMoney, parseNumber } from "../src/components/calc/parse";
import { bare, waitsFor, whyOf } from "../src/components/terminal/model";
import { newAccountSettings } from "../src/lib/config";
import type { OpenPosition } from "../src/lib/derive";

const account = () => newAccountSettings({ acctSize: 10000, phase: "Challenge", accType: "Swing", capPct: 0.022 });
const pos = (side: 1 | -1, stop: number, status: OpenPosition["status"], why = "") =>
  ({ t: { side, stop_px: stop, entry_px: 1.1, lots: 0.1, risk_usd: 50, symbol: "EURUSD" }, nowPx: 1.105, status, why }) as unknown as OpenPosition;

test("beløb i dialogerne: tusinder, minustegn og plus, som skærmen og MT5 skriver dem", () => {
  assert.equal(parseMoney("1,250"), 1250);
  assert.equal(parseMoney("100,000"), 100000);
  assert.equal(parseMoney("−$130.06"), -130.06);
  assert.equal(parseMoney("−1,250.50"), -1250.5);
  assert.equal(parseMoney("+$15.12"), 15.12);
  assert.equal(parseNumber("−0,83%"), -0.83);
  for (const s of ["+", "−", "+-5", "−−5", "5−"]) assert.ok(Number.isNaN(parseMoney(s)), s);
});

test("lukning uden stop får kursen nu og aldrig 0", () => {
  // Et stop på 0 er altid under kursen, så et salg står som stoppet ud i derive()
  const p = pos(-1, 0, "stop", "The stop appears to have been hit. Check MT5.");
  assert.ok(bare(p));
  assert.deepEqual(closeStart(p), { px: 1.105, stopHit: false, reason: "Manuel" });
  assert.doesNotMatch(whyOf(p), /hit/);
});

test("lukning med stop: stoppet, når det er ramt, ellers kursen nu", () => {
  assert.deepEqual(closeStart(pos(-1, 1.12, "stop")), { px: 1.12, stopHit: true, reason: "Stop-loss" });
  assert.deepEqual(closeStart(pos(1, 1.09, "exit", "Time stop (10 bars)")), { px: 1.105, stopHit: false, reason: "Tidsstop" });
  assert.equal(closeStart(pos(1, 1.09, "exit", "The price closed")).reason, "Model-exit");
});

test("kontoens felter: kun de rettede sendes, og tusinder er tusinder", () => {
  const a = { ...account(), balance: 10545.44, kCush: 0.0667, safetyUsd: 12.345 };
  const t = settingsText(a);
  assert.deepEqual(settingsPatch(t, t), {});
  assert.deepEqual(settingsPatch(t, { ...t, balance: "11,250", acctSize: "100,000", safetyUsd: "1,250", capPct: "1,5", kCush: "25" }), { balance: 11250, acctSize: 100000, safetyUsd: 1250, kCush: 0.25, capPct: 0.015 });
  assert.equal(settingsPatch(t, { ...t, balance: "" }), null);
  assert.equal(settingsPatch(t, { ...t, maxOpen: "two" }), null);
});

test("en konto med en brudt grænse er aldrig klar", () => {
  const r = { a: { id: "x" }, full: false, t: { taken: false, clash: null, sizing: { ok: true } } } as unknown as Parameters<typeof waitsFor>[0];
  const src = (floorRoom: number) => ({ dash: null, cols: [{ id: "x", floorRoom }] }) as unknown as Parameters<typeof waitsFor>[1];
  assert.equal(waitsFor(r, src(-1)), "limit broken");
  assert.equal(waitsFor(r, src(100)), null);
});

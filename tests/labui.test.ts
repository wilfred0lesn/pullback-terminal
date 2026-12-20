// /lab-ui: view-model, MT5-statuslogik og at de syntetiske data hænger sammen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PARAMS, LIVE_SYMBOLS } from "../src/lib/config";
import { demoData } from "../src/lib/labui/fixtures";
import { corrLinks, currencyExposure, gapStress, structure } from "../src/lib/labui/model";
import { demoHeartbeat, mt5Status, OFFLINE_MS, STALE_MS } from "../src/lib/labui/mt5";

test("mt5: uden kilde er terminalen SIGNAL-ONLY, aldrig LIVE", () => {
  const s = mt5Status(null, 1000);
  assert.equal(s.label, "SIGNAL-ONLY");
  assert.equal(s.ageMs, null);
});

test("mt5: demo-tilstande og alder", () => {
  const now = 1_800_000_000_000;
  const of = (m: Parameters<typeof demoHeartbeat>[0]) => mt5Status(demoHeartbeat(m, now), now);
  assert.equal(of("live").label, "LIVE");
  assert.equal(of("signal").label, "SIGNAL-ONLY");
  assert.equal(of("stale").label, "STALE");
  assert.equal(of("offline").label, "OFFLINE");
  assert.equal(of("halted").halted, true);
  const hb = demoHeartbeat("live", now)!;
  assert.equal(mt5Status({ ...hb, at: now - STALE_MS }, now).label, "STALE");
  assert.equal(mt5Status({ ...hb, at: now - OFFLINE_MS }, now).label, "OFFLINE");
  assert.equal(mt5Status({ ...hb, allowLive: false }, now).label, "SIGNAL-ONLY");
});

test("demo: deterministisk, alle 20 par, højst max open klar/aktive", () => {
  const a = demoData();
  assert.deepEqual(demoData().view, a.view);
  assert.equal(a.view.pairs.length, LIVE_SYMBOLS.length);
  assert.equal(a.snapshot.params, DEFAULT_PARAMS);
  const busy = a.view.pairs.filter((p) => p.stage === "ready" || p.stage === "active").length;
  assert.ok(busy <= a.view.guard.maxOpen);
  assert.equal(a.view.pairs.filter((p) => p.stage === "active").length, 1);
  assert.ok(a.view.pairs.some((p) => p.stage === "blocked"));
  const flat = demoData(false).view;
  assert.equal(flat.positions.length, 0);
  assert.equal(flat.pairs.filter((p) => p.stage === "ready").length, 1);
});

test("eksponering netter ud pr. valuta, og gap-stress ganger med 2,2R", () => {
  const e = new Map(
    currencyExposure([
      { sym: "EURUSD", side: 1, lots: 0.1, riskUsd: 100, pnlUsd: null },
      { sym: "USDJPY", side: 1, lots: 0.1, riskUsd: 60, pnlUsd: null },
    ]).map((x) => [x.ccy, x.netUsd]),
  );
  assert.equal(e.get("EUR"), 100);
  assert.equal(e.get("USD"), -40);
  assert.equal(e.get("JPY"), -60);
  const g = gapStress({ openRiskUsd: 100, dayLossLimitUsd: 500, acctSize: 10000 });
  assert.ok(Math.abs(g.lossUsd - 220) < 1e-9);
  assert.ok(Math.abs(g.ofDayLimit! - 0.44) < 1e-9);
});

test("korrelationer: kun over tærsklen, stærkeste først, NaN springes over", () => {
  const links = corrLinks({ syms: ["A", "B", "C"], m: [[1, 0.5, -0.9], [0.5, 1, NaN], [-0.9, NaN, 1]] }, 0.4);
  assert.deepEqual(links.map((l) => l.rho), [-0.9, 0.5]);
});

test("struktur: brud op giver BOS, efterfølgende brud ned giver CHOCH", () => {
  const c = [1, 2, 3, 5, 3, 2, 3, 4, 6, 7, 6, 5, 6, 8, 9, 8, 7, 4, 2, 1];
  const s = structure({ h: c.map((x) => x + 0.1), l: c.map((x) => x - 0.1), c }, 2, 10);
  assert.ok(s.lines.some((l) => l.kind === "BOS" && l.dir === 1));
  assert.ok(s.lines.some((l) => l.kind === "CHOCH" && l.dir === -1));
  for (const l of s.lines) assert.ok(l.from < l.to);
});

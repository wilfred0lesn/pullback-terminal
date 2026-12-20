import assert from "node:assert/strict";
import { test } from "node:test";
import { calcLots, parseQuotes, usdPerUnitFromPrice, type LotInput } from "../src/lib/lotcalc";

const base: LotInput = { sym: "EURUSD", side: 1, entry: 1.1, stopPips: 50, riskUsd: 50, usdPerUnit: 1, balance: 10000, acctSize: 10000, dayLossPct: 5, maxLossPct: 10, lostToday: 0, lotUnits: 100000, lotStep: 0.01 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test("lots: EURUSD 50 pips og $50 giver 0,10 lot med stop på den rigtige side", () => {
  const r = calcLots(base)!;
  assert.equal(r.lots, 0.1);
  near(r.riskUsd, 50);
  near(r.pipUsd, 1);
  near(r.stopPx, 1.095);
  near(calcLots({ ...base, side: -1 })!.stopPx, 1.105);
  assert.equal(r.status, "ok");
});

test("lots: JPY-par bruger pip 0,01 og omregner til USD; risikoen rundes altid ned", () => {
  const r = calcLots({ ...base, sym: "CADJPY", side: -1, entry: 112.692, stopPips: 133, riskUsd: 64, usdPerUnit: 1 / 156 })!;
  near(r.stopPx, 114.022);
  assert.equal(r.lots, 0.07);
  assert.ok(r.riskUsd <= 64);
});

test("lofter: dagens tab, samlet gulv, gap og for lille lot giver hver sin status", () => {
  assert.equal(calcLots({ ...base, lostToday: 460 })!.status, "breach");
  assert.equal(calcLots({ ...base, lostToday: 450 })!.status, "breach"); // rammer grænsen præcis
  assert.equal(calcLots({ ...base, balance: 9040 })!.status, "breach");
  assert.equal(calcLots({ ...base, balance: 9100 })!.status, "gap");
  assert.equal(calcLots({ ...base, riskUsd: 200 })!.status, "ok");
  assert.equal(calcLots({ ...base, riskUsd: 200, dayLossPct: 3 })!.status, "gap");
  assert.equal(calcLots({ ...base, riskUsd: 2 })!.status, "too-small");
});

test("ugyldige tal giver intet resultat", () => {
  for (const p of [{ entry: NaN }, { stopPips: 0 }, { riskUsd: -1 }, { usdPerUnit: NaN }, { lostToday: -5 }, { sym: "XXX" }, { stopPips: 20000 }]) assert.equal(calcLots({ ...base, ...p }), null);
});

test("kurser: USD-værdi udledes kun, når parret selv indeholder USD, og gemt indhold valideres", () => {
  assert.equal(usdPerUnitFromPrice("EURUSD", 1.1), 1);
  near(usdPerUnitFromPrice("USDJPY", 150), 1 / 150);
  assert.ok(Number.isNaN(usdPerUnitFromPrice("EURJPY", 160)));
  const q = { sym: "EURUSD", px: 1.1, usdPerUnit: 1, stopDist: null, asof: 1 };
  assert.deepEqual(parseQuotes(JSON.stringify([q, { ...q, px: "1" }, { ...q, sym: "NOPE" }, null])), [q]);
  assert.deepEqual(parseQuotes("{"), []);
});

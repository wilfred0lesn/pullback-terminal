import assert from "node:assert/strict";
import { test } from "node:test";
import { composeMt5Alert, isTradingDay, parseWatch, QUOTE_FRESH_MS, watchStatus, withLive, type Mt5Watch } from "../src/lib/mt5watch";
import type { TradeRow } from "../src/lib/store";

const MON = Date.UTC(2026, 11, 21, 7);
const ok: Mt5Watch = { v: 1, at: MON - 120_000, running: true, algo: true, ea: true };

test("notifikation: kun når noget mangler, og med det rigtige råd", () => {
  assert.equal(composeMt5Alert(ok, MON), null);
  assert.match(composeMt5Alert({ ...ok, algo: false }, MON)!.body, /Algo Trading is off/);
  assert.match(composeMt5Alert({ ...ok, running: false, algo: false }, MON)!.body, /MT5 is not running/);
  assert.match(composeMt5Alert({ ...ok, ea: false }, MON)!.body, /not on a chart/);
  // Mac'en sover: gammel eller ingen melding
  assert.match(composeMt5Alert({ ...ok, at: MON - 31 * 60_000 }, MON)!.body, /has not checked in/);
  assert.match(composeMt5Alert(null, MON)!.body, /has not checked in/);
  // Kunne ikke aflæses er ikke det samme som slået fra
  assert.equal(composeMt5Alert({ ...ok, algo: null }, MON), null);
});

test("handelsdage: ikke weekend, 25/12 eller 1/1, og efter dansk tid", () => {
  assert.equal(isTradingDay(MON), true);
  assert.equal(isTradingDay(Date.UTC(2026, 11, 20, 12)), false);
  assert.equal(isTradingDay(Date.UTC(2026, 11, 20, 23, 30)), true); // mandag 00:30 i Danmark
  assert.equal(isTradingDay(Date.UTC(2026, 11, 25, 12)), false);
  assert.equal(isTradingDay(Date.UTC(2027, 0, 1, 12)), false);
  assert.equal(composeMt5Alert(null, Date.UTC(2026, 11, 20, 12)), null);
});

test("statuslinjen: LIVE kræver frisk melding og at alt er til", () => {
  assert.equal(watchStatus(ok, MON).label, "LIVE");
  assert.equal(watchStatus({ ...ok, algo: null }, MON).label, "STALE");
  assert.equal(watchStatus({ ...ok, algo: false }, MON).label, "SIGNAL-ONLY");
  assert.equal(watchStatus({ ...ok, running: false }, MON).label, "OFFLINE");
  assert.equal(watchStatus(ok, MON + 3_600_000).label, "OFFLINE");
  assert.equal(parseWatch({ ...ok, running: "ja" }), null);
  assert.deepEqual(parseWatch(ok), ok);
});

test("MT5's kurs og gevinst bruges kun på åbne handler, og kun når de er friske", () => {
  const trades = [{ id: "a", status: "open" }, { id: "b", status: "closed" }, { id: "c", status: "open" }] as TradeRow[];
  const w: Mt5Watch = { ...ok, quotes: { at: MON - 60_000, rows: [{ id: "a", px: 1.9629, pnl: -0.66 }, { id: "b", px: 1, pnl: 1 }] } };
  const out = withLive(trades, w, MON);
  assert.deepEqual(out[0].live, { px: 1.9629, pnl: -0.66 });
  assert.equal(out[1].live, undefined);
  assert.equal(out[2].live, undefined);
  assert.equal(withLive(trades, w, MON + QUOTE_FRESH_MS), trades);
  assert.equal(withLive(trades, ok, MON), trades);
  assert.equal(withLive(trades, null, MON), trades);
});

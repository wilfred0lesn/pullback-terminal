// Udførelse i MT5: rollover-timen og exit ved close.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PARAMS, newAccountSettings } from "../src/lib/config";
import { derive } from "../src/lib/derive";
import type { Snapshot, SymSnap } from "../src/lib/snapshot";
import type { TradeRow } from "../src/lib/store";
import { execAdvice, execWindow } from "../src/lib/time";

test("rollover: 17:11 New York er rollover, 16:xx er sidste time før close, 18:xx er fint", () => {
  // 7. dec. 2026 (vintertid begge steder): 22:11 UTC = 17:11 NY = 23.11 dansk tid
  const roll = execWindow(Date.UTC(2026, 11, 7, 22, 11, 50));
  assert.equal(roll.rollover, true);
  assert.equal(roll.preClose, false);
  assert.equal(roll.closeDk, "23.00");
  assert.equal(roll.reopenDk, "00.00");
  assert.match(execAdvice(Date.UTC(2026, 11, 7, 22, 11)) ?? "", /Vent til efter kl\. 00\.00/);

  const pre = execWindow(Date.UTC(2026, 11, 7, 21, 40));
  assert.equal(pre.preClose, true);
  assert.equal(pre.rollover, false);

  assert.equal(execAdvice(Date.UTC(2026, 11, 7, 23, 5)), null);
  assert.equal(execAdvice(Date.UTC(2026, 11, 8, 6, 42)), null);
});

test("rollover følger sommertid: 17:00 NY er 23.00 dansk tid det meste af året, 22.00 i ugerne hvor kun USA har skiftet", () => {
  // 20. mar. 2026: USA på sommertid (fra 8. mar.), Danmark endnu ikke (29. mar.) → 17:00 NY = 21:00 UTC = 22.00 dansk
  const w = execWindow(Date.UTC(2026, 2, 20, 21, 30));
  assert.equal(w.rollover, true);
  assert.equal(w.closeDk, "22.00");
  // 15. jun. 2026: begge på sommertid → 17:00 NY = 21:00 UTC = 23.00 dansk
  assert.equal(execWindow(Date.UTC(2026, 5, 15, 21, 5)).closeDk, "23.00");
});

test("åben short får exitAtClose, når live-baren giver exit-signal", () => {
  const sym = {
    sym: "CADJPY", base: "CAD", quote: "JPY", pip: 0.01, digits: 3, day: "2026-12-04", close: 112.912, chgPct: 0, atr: 0.68,
    sma10: 112.1, sma5: 112.4, z: 1.157, regime: 0.05, score: 0.1, sig: 0, pos: -1, stop: 114.022, dist: 1.33,
    signalDate: "2026-12-01", entryPx: 112.683, barsIn: 3, timeStopDay: null, pendingExit: 0, pendingReason: null,
    stoppedOut: false, longTrig: null, shortTrig: null, exitTrig: 112.614, usdPerUnit: 0.00624, stopDistNext: 1.36,
    live: { day: "2026-12-07", o: 112.995, h: 113.094, l: 112.425, c: 112.521, t: 0, z: 0.3, wouldSig: -2, stopHit: false },
    bt: { n: 0, winPct: 0, expR: 0, pf: 0, sumR: 0, avgBars: 0 }, spark: [],
    chart: { d: ["2026-12-04"], o: [112.756], h: [113.295], l: [112.574], c: [112.912] },
  } as unknown as SymSnap;
  const snap = { lastClosed: "2026-12-04", params: DEFAULT_PARAMS, syms: [sym] } as unknown as Snapshot;
  const acct = newAccountSettings({ acctSize: 10000, phase: "Verification", accType: "Swing", capPct: 0.022 });
  const trade = {
    id: "t1", account_id: "a", symbol: "CADJPY", side: -1, lots: 0.10, entry_px: 112.700, stop_px: 114.022, risk_usd: 50,
    signal_date: "2026-12-01", opened_at: "2026-12-02T06:00:00Z", status: "open",
  } as unknown as TradeRow;

  const p = derive(snap, acct, [trade]).open[0];
  assert.equal(p.status, "hold");
  assert.equal(p.exitAtClose, true);
  assert.match(p.why, /udløses ved dagens close/);

  // Ingen exit på live-baren → intet varsel
  const calm = { ...snap, syms: [{ ...sym, live: { ...sym.live!, wouldSig: 0 } }] } as unknown as Snapshot;
  assert.equal(derive(calm, acct, [trade]).open[0].exitAtClose, false);
});

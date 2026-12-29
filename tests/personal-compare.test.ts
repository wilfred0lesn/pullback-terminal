// SAMMENLIGN på /kant: regnestykker og talformat. Tallene fra fixturen er de samme, som appens DeskTests forventer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { byPair, curve, defaultAccount, drawdown, ticks } from "../src/components/personal/edgeStats";
import { f, money, period, sgnR, signed } from "../src/components/personal/format";
import type { AnalyzedTrade, PersonalResp } from "../src/components/personal/types";

const t = (o: Partial<AnalyzedTrade> = {}) => ({ symbol: "EURUSD", inR: true, r: 1, profitUsd: 10, closeTime: "2026-01-01T00:00:00Z", ...o }) as AnalyzedTrade;

test("kurven følger lukketid, og R springer handler uden R over", () => {
  const x = [t({ closeTime: "2026-01-03T00:00:00Z", r: 2, profitUsd: 20 }), t({ r: -1, profitUsd: -10 }), t({ closeTime: "2026-01-02T00:00:00Z", inR: false, r: null, profitUsd: -5 })];
  assert.deepEqual(curve(x, "R"), [-1, 1]);
  assert.deepEqual(curve(x, "$"), [-10, -15, 5]);
});

test("drawdown regnes fra en top, der starter i 0", () => {
  assert.deepEqual([[1, 3, 0.5, 2, -1], [-2], [1, 2], []].map(drawdown), [4, 2, 0, null]);
});

test("par samles uden forskel på store og små bogstaver", () => {
  const p = byPair([t({ symbol: "US100.CASH" }), t()], [t({ symbol: "US100.cash", inR: false, r: null, profitUsd: -5 })]);
  assert.deepEqual(p.map((x) => x.symbol), ["US100.CASH", "EURUSD"]);
  assert.deepEqual(p[0], { symbol: "US100.CASH", journal: { n: 1, win: 1, netUsd: 10, avgR: 1 }, now: { n: 1, win: 0, netUsd: -5, avgR: null } });
  assert.equal(p[1].now, null);
});

test("akserne dækker kurven, også når den er flad", () => {
  assert.deepEqual(ticks(-2.3, 6.7), [-5, 0, 5, 10]);
  assert.ok(ticks(0, 0).length > 1);
});

test("fortegn vælges efter afrunding, og beløb skrives som i appen", () => {
  assert.deepEqual([sgnR(-0.004), sgnR(0.388), sgnR(-0.6), f(-0.3, 0)], ["+0.00 R", "+0.39 R", "−0.60 R", "0"]);
  assert.deepEqual([signed(0.3, 0), signed(-0.3, 0), signed(5, 0), signed(-0.12, 2)], ["0", "0", "+5", "−0.12"]);
  assert.deepEqual([money(0.001, true), money(-0.004), money(-0.49), money(1106.09, true), money(-256.99), money(-50000), money(25000)], ["$0", "$0", "−$0.49", "+$1,106.09", "−$256.99", "−$50,000", "$25,000"]);
  assert.equal(period(null, null), null);
  assert.match(period("2025-11-28T23:30:00Z", "2026-02-09T12:00:00Z")!, /^29 Nov 2025 – 9 Feb 2026$/, "dansk tid");
});

test("fixturen: samme tal som appen", () => {
  const p = JSON.parse(readFileSync(join(__dirname, "../apple/Tests/fixtures/desk-personal.json"), "utf8")) as PersonalResp;
  const old = p.report!, accounts = p.current!.accounts, a = accounts[0];
  assert.equal(defaultAccount(accounts)?.id, "a");
  assert.equal(defaultAccount([accounts[2], accounts[1]])?.id, "b", "tomme konti springes over");
  assert.equal(money(a.summary.netUsd - old.summary.netUsd, true), "+$607.13");
  assert.equal(sgnR(a.diff.expR!.value), "+0.02 R");
  assert.deepEqual([old.trades, a.trades].map((x) => money(-drawdown(curve(x, "$"))!)), ["−$256.99", "−$244.95"]);
  for (const x of accounts) {
    const usd = curve(x.trades, "$"), r = curve(x.trades, "R"), pairs = byPair(old.trades, x.trades);
    assert.ok(Math.abs((usd.at(-1) ?? 0) - x.summary.netUsd) < 1e-6);
    assert.equal(r.length, x.summary.nWithR);
    if (x.summary.expR) assert.ok(Math.abs(r.at(-1)! / r.length - x.summary.expR.value) < 1e-9);
    assert.equal(pairs.reduce((s, q) => s + (q.journal?.n ?? 0), 0), 44);
    assert.equal(pairs.reduce((s, q) => s + (q.now?.n ?? 0), 0), x.summary.n);
  }
});

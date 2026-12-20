import assert from "node:assert/strict";
import { test } from "node:test";
import { compact, danishDay, isoWeek, mondayOf, parseUsage, usageView, type TokenUsage } from "../src/lib/tokens/usage";

// Ons 9/12 til tor 17/12 2026; cache læst er 10× resten
const u: TokenUsage = {
  v: 1,
  asOf: Date.UTC(2026, 11, 17, 12),
  days: [
    ["2026-12-09", 10, 20, 70, 1000, 3],
    ["2026-12-12", 0, 100, 200, 3000, 5],
    ["2026-12-16", 50, 50, 100, 2000, 4],
  ],
};

test("dage: huller fyldes med 0, så dagen før altid er kalenderdagen før", () => {
  const v = usageView(u, false);
  assert.equal(v.total, 600);
  assert.equal(v.activeDays, 3);
  assert.equal(v.days.length, 9);
  assert.deepEqual(v.days[0], { from: "2026-12-09", tokens: 100, prev: null, change: null });
  assert.deepEqual(v.days[1], { from: "2026-12-10", tokens: 0, prev: 100, change: -100 });
  assert.deepEqual(v.days[3], { from: "2026-12-12", tokens: 300, prev: 0, change: null });
  assert.equal(usageView(u, true).total, 6600);
});

test("uger: den igangværende uge sammenlignes kun med de samme ugedage", () => {
  const [a, b] = usageView(u, false).weeks;
  assert.deepEqual(a, { from: "2026-12-07", tokens: 400, prev: null, change: null });
  // man–tor: ugen før har kun onsdagens 100, ikke lørdagens 300
  assert.deepEqual(b, { from: "2026-12-14", tokens: 200, prev: 100, change: 100 });
});

test("datoer: dansk døgn, mandag og ISO-uge over årsskiftet", () => {
  assert.equal(danishDay(Date.UTC(2026, 11, 19, 23, 30)), "2026-12-20");
  assert.equal(mondayOf("2026-12-20"), "2026-12-14");
  assert.equal(isoWeek("2026-12-20"), 51);
  assert.equal(isoWeek("2027-01-01"), 53);
  assert.equal(isoWeek("2027-01-04"), 1);
});

test("validering: forkert rækkefølge, negative tal og gammelt format afvises", () => {
  assert.equal(parseUsage(u), u);
  for (const bad of [null, {}, { ...u, v: 2 }, { ...u, days: [...u.days].reverse() }, { ...u, days: [["2026-12-09", -1, 0, 0, 0, 1]] }]) assert.equal(parseUsage(bad), null);
  assert.deepEqual([compact(950), compact(12_345), compact(412_345_678), compact(1_250_000_000)], ["950", "12k", "412.3M", "1.25B"]);
});

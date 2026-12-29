import assert from "node:assert/strict";
import { test } from "node:test";
import { closesFrom, loadMarket, priceFrom } from "../src/lib/crypto/trend-feed";
import { closedDay, composeTrend, COST, DAY, equity, fresh, parseTrend, step } from "../src/lib/crypto/trend-paper";

const NOW = Date.UTC(2026, 11, 24, 0, 12);
const up = Array.from({ length: 500 }, (_, i) => 100 * 1.002 ** i * (1 + 0.01 * (i % 2)));
const down = [...up].reverse();
const all = <T,>(x: T) => ({ BTC: x, ETH: x, SOL: x });
const last = (c: number[]) => c[c.length - 1];

test("optrend køber, bogholderiet stemmer, og samme dag to gange ændrer intet", () => {
  const s = step(fresh(NOW), all(up), all(last(up)), NOW);
  assert.equal(s.fills.length, 3);
  assert.equal(s.day, "2026-12-23");
  const paid = s.fills.reduce((a, f) => a + f.usd + f.cost, 0);
  assert.ok(Math.abs(s.cash + paid - 1000) < 1e-9);
  assert.ok(Math.abs(s.fills[0].cost - s.fills[0].usd * COST) < 1e-12);
  assert.ok(s.cash >= -1e-9);
  assert.equal(step(s, all(up), all(last(up)), NOW + 6 * 36e5), s);
});

test("nedtrend sælger alt", () => {
  const a = step(fresh(NOW), all(up), all(last(up)), NOW);
  const b = step(a, all(down), all(last(down)), NOW + DAY);
  assert.deepEqual(b.qty, all(0));
  assert.equal(b.fills.length, 6);
  assert.equal(b.clean, 2);
});

test("missede dage tælles og nulstiller rækken", () => {
  const a = step(fresh(NOW), all(up), all(last(up)), NOW);
  const b = step(a, all(up), all(last(up)), NOW + 4 * DAY);
  assert.deepEqual([b.clean, b.missed], [1, 3]);
});

test("nødstop sælger alt og køber aldrig igen", () => {
  const a = { ...step(fresh(NOW), all(up), all(last(up)), NOW), cash: 0 };
  const px = all(1);
  assert.ok(equity(a, px) < 800);
  const b = step(a, all(up), px, NOW + DAY);
  assert.equal(b.halted, true);
  assert.deepEqual(b.qty, all(0));
  assert.equal(step(b, all(up), all(last(up)), NOW + 2 * DAY).fills.length, b.fills.length);
});

test("besked kun ved nye handler, og kun til den er leveret", () => {
  const s = step(fresh(NOW), all(up), all(last(up)), NOW);
  assert.match(composeTrend(s)!.body, /Buy BTC for \$[\s\S]*No real money/);
  assert.equal(composeTrend({ ...s, pushed: s.day }), null);
  assert.equal(composeTrend(step(s, all(up), all(last(up)), NOW + DAY)), null);
});

test("gemt konto: tur-retur, og ødelagt form afvises", () => {
  const s = step(fresh(NOW), all(up), all(last(up)), NOW);
  assert.deepEqual(parseTrend(JSON.parse(JSON.stringify(s))), s);
  assert.equal(parseTrend({ ...s, cash: null }), null);
  assert.equal(parseTrend({ ...s, qty: { BTC: 1 } }), null);
});

const T0 = Math.floor(NOW / DAY) * DAY;
const row = (t: number, c: number) => [t / 1000, c * 0.9, c * 1.1, c, c, 1];
test("lys: åben dag udelades, huller fyldes, og manglende gårsdag afvises", () => {
  const rows = Array.from({ length: 450 }, (_, i) => row(T0 - i * DAY, 100 + i));
  const c = closesFrom(rows.filter((_, i) => i !== 5), NOW);
  assert.equal(c.length, 449);
  assert.equal(last(c), 101);
  assert.equal(c[c.length - 5], 106);
  assert.throws(() => closesFrom(rows.filter((_, i) => i !== 1), NOW), /yesterday/);
  assert.throws(() => closesFrom(rows.slice(0, 100), NOW), /history/);
});

test("kurs: gammel, skæv eller vild kurs afvises", () => {
  const q = (bid: string, ask: string, time = new Date(NOW).toISOString()) => ({ bid, ask, time });
  assert.equal(priceFrom(q("99", "99.5"), 100, NOW), 99.25);
  assert.throws(() => priceFrom(q("99", "99.5", "2026-12-20T00:00:00Z"), 100, NOW), /too old/);
  assert.throws(() => priceFrom(q("90", "99"), 100, NOW), /invalid/);
  assert.throws(() => priceFrom(q("50", "50.1"), 100, NOW), /40%/);
  assert.throws(() => priceFrom({}, 100, NOW), /invalid/);
});

test("henter 1.200 dage pr. mønt uden overlap", async () => {
  const urls: string[] = [];
  const m = await loadMarket(async (u) => {
    urls.push(u);
    if (u.endsWith("ticker")) return { bid: "100", ask: "100", time: new Date(NOW).toISOString() };
    const q = new URL(u).searchParams;
    const out = [];
    for (let t = Date.parse(q.get("end")!); t >= Date.parse(q.get("start")!); t -= DAY) out.push(row(t, 100));
    return out;
  }, NOW);
  assert.equal(urls.length, 15);
  assert.equal(m.closes.SOL.length, 1200);
  assert.equal(closedDay(NOW), "2026-12-23");
});

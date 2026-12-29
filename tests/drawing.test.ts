// Tegneredskaberne: skalaer, mål, henvisninger og valg af vindue. Ren regning.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrowPoints, breakPath, chartGeo, chooseDays, dimH, dimV, hits, niceStep, placeLeader, placeLeaders, priceRange, scale, sma, snap, spread, stepPath, textWidth, ticks, zoomDays, type Ohlc } from "../src/lib/drawing";
import { axisDays, axisLabels, axisText, freeY } from "../src/components/drawing/axis";
import { scaleOf, tradeCase, weekdaysTo } from "../src/lib/tradeCase";
import type { OpenPosition } from "../src/lib/derive";
import type { SymSnap } from "../src/lib/snapshot";

const bars = (n: number, f: (i: number) => number, range = 0.002): Ohlc[] =>
  Array.from({ length: n }, (_, i) => ({ d: `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, o: f(i), c: f(i) + range / 4, h: f(i) + range, l: f(i) - range }));

test("skala går begge veje, og ens værdier deler ikke med nul", () => {
  const y = scale(1, 3, 200, 0);
  assert.equal(y(2), 100);
  assert.equal(y.inv(50), 2.5);
  assert.equal(scale(1, 1, 0, 10)(1), 5);
  assert.deepEqual([snap(10.2), snap(10.8), snap(10.4, 2)], [10.5, 10.5, 10]);
});

test("mærker er runde tal uden regnefejl", () => {
  assert.equal(niceStep(0.05, 9), 0.005);
  assert.deepEqual(ticks(0.05, 0.45, 0.1), [0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(ticks(-1, 1, 1), [-1, 0, 1]);
  assert.deepEqual(ticks(0, 1, 0), []);
});

test("mærker på skalaen dækker aldrig hinanden og bliver inden for kanten", () => {
  const out = spread([100, 102, 101, 300], 18, 0, 400);
  const sorted = [...out].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 18 - 1e-6);
  assert.ok(out[0] < out[2] && out[2] < out[1], "rækkefølgen holder");
  assert.equal(out[3], 300);
  assert.ok(spread([0, 0, 0], 18, 0, 400).every((y) => y >= 0));
});

test("et langt mål har tallet på stregen, og et kort har pilene udefra", () => {
  const long = dimV(10, 200, 20, 2, 13);
  assert.ok(long.inside);
  assert.deepEqual(long.arrows.map((a) => [a.y, a.dir]), [[20, "up"], [200, "down"]]);
  assert.equal(long.text.y, 110);
  assert.ok(long.segs[0][1] < 110 && long.segs[1][1] > 110, "stregen er brudt om tallet");
  const short = dimV(10, 100, 112, 1, 13);
  assert.ok(!short.inside && short.text.y < 100);
  assert.deepEqual(short.arrows.map((a) => a.dir), ["down", "up"]);
  assert.ok(dimV(10, 100, 112, 1, 13, true).text.y > 112);
  assert.ok(dimH(0, 0, 200, "11 dage", 12).inside);
  assert.equal(dimH(0, 0, 40, "11 dage", 12).text.anchor, "start");
  assert.equal(arrowPoints(5, 5, "right"), "5,5 -3,2.5 -3,7.5");
});

test("brudt kant og trappe begynder og slutter det rigtige sted", () => {
  assert.match(breakPath(10, 90, 10), /^M10,10V.*V90$/);
  assert.equal(stepPath([[0, 10], [5, 4], [10, 6]], 15), "M0,10H5V4H10V6H15");
  assert.equal(stepPath([]), "");
});

test("en henvisning rører hverken kurser, mål eller sig selv", () => {
  const b = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i * 10, top: 100 + i, bottom: 130 + i }));
  const field = { x: 0, y: 0, w: 400, h: 300 };
  const zone = { x: 200, y: 180, w: 150, h: 90 };
  const item = { anchors: [[300, 160] as [number, number]], w: 120, h: 32, line: 13 };
  const p = placeLeader({ ...item, field, bars: b, zones: [zone] });
  assert.ok(p);
  assert.ok(!hits(p, zone));
  for (const x of b) assert.ok(!(x.x > p.x && x.x < p.x + p.w && x.bottom > p.y && x.top < p.y + p.h));
  const { placed, rest } = placeLeaders([item, item, item], { field, bars: b, zones: [zone] });
  assert.ok(placed.length <= 2 && placed.length + rest.length === 3);
  if (placed.length === 2) assert.ok(!hits(placed[0].box, placed[1].box));
  assert.equal(placeLeader({ ...item, field, bars: b, zones: [{ x: -50, y: -50, w: 500, h: 400 }] }), null, "ingen plads: teksten skal stå under tegningen");
});

test("vinduet bliver kortere, til handlen fylder en sjettedel, og er aldrig under 25 dage", () => {
  const flat = bars(130, () => 1);
  assert.equal(chooseDays(flat, 1, 0.998), 60);
  // Et stort fald for 45 dage siden gør handlen lille i det lange vindue
  const fall = bars(130, (i) => (i < 85 ? 1.05 : 1));
  assert.equal(chooseDays(fall, 1, 0.997), 40);
  const wild = bars(130, (i) => 1 + (i % 2) * 0.1);
  assert.equal(chooseDays(wild, 1, 0.999), 25);
  assert.equal(chooseDays(wild, null, null), 60);
  assert.deepEqual([zoomDays(60, 1), zoomDays(60, -1), zoomDays(25, 1)], [40, 90, 25]);
});

test("bredden er den samme for alle par, og musen finder dagen", () => {
  const o = { days: 60, ahead: 11, levels: [], x0: 10, x1: 720, y0: 20, y1: 420 };
  const a = chartGeo({ ...o, bars: bars(130, () => 1) });
  const b = chartGeo({ ...o, bars: bars(130, (i) => 150 + i / 10) });
  assert.equal(a.slot, b.slot);
  assert.equal(a.slot, 10);
  assert.equal(a.first, 70);
  assert.equal(a.dayAt(a.X(100)), 100);
  assert.equal(a.dayAt(a.X(131)), null);
  const [lo, hi] = priceRange(bars(30, () => 1), 25, [0.9, null]);
  assert.ok(lo < 0.9 && hi > 1.002);
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  assert.equal(textWidth("0,71728", 12), 42);
});

const sym = (o: Partial<SymSnap>) => ({ sym: "EURUSD", pip: 0.0001, digits: 5, close: 1.1, score: 0, sig: 0, pos: 0, stop: null, exitTrig: null, longTrig: 1.09, shortTrig: 1.12, stopDistNext: 0.01, barsIn: 0, entryPx: null, timeStopDay: null, chart: { d: ["2026-12-21", "2026-12-22", "2026-12-23"] }, ...o }) as unknown as SymSnap;

test("handlen, der tegnes: din egen vinder over signalet, og målestokken følger den", () => {
  const signal = sym({ sig: 1, stop: 1.08, timeStopDay: "2026-12-30" });
  const c = tradeCase(signal, "2026-12-23", 0.3);
  assert.deepEqual([c.kind, c.side, c.entry, c.ahead], ["signal", 1, 1.1, 5]);
  assert.ok(Math.abs(scaleOf(signal, c)! - 200) < 1e-6);
  const mine = { t: { side: -1, entry_px: 1.11, stop_px: 1.12, opened_at: "2026-12-22T09:00:00Z" }, status: "flat" } as unknown as OpenPosition;
  const m = tradeCase(signal, "2026-12-23", 0.3, mine);
  assert.deepEqual([m.kind, m.side, m.from, m.closeNow, m.exit, m.until], ["open", -1, 1, true, 1.1, null]);
  const bare = tradeCase(signal, "2026-12-23", 0.3, { ...mine, t: { ...mine.t, stop_px: 0 } });
  assert.equal(bare.stop, null);
  assert.equal(scaleOf(signal, bare), null, "en handel uden stop har ingen 1 R");
  const wait = tradeCase(sym({ score: 0.5 }), "2026-12-23", 0.3);
  assert.deepEqual([wait.kind, wait.entry], ["wait", 1.09]);
  assert.equal(tradeCase(sym({ score: 0.3 }), "2026-12-23", 0.3).kind, "none");
  assert.equal(weekdaysTo("2026-12-24", "2026-12-28"), 2);
});

const daysFrom = (d: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(d) + i * 864e5).toISOString().slice(0, 10));

test("tidsaksen: dage på en kort periode, måneder med helt årstal på en lang, og ingen tekster oven i hinanden", () => {
  assert.equal(axisText(daysFrom("2026-12-01", 30))[25], "26 Dec 2026");
  assert.deepEqual(axisText(["2026-01", "2026-12"]), ["Jan 2026", "Dec 2026"]);
  assert.equal(axisText(daysFrom("2025-12-26", 300))[0], "Dec 2025");
  assert.deepEqual(axisDays(["1", "2", "3"]), ["1", "2", "3"]);
  for (const [n, w] of [[300, 300], [300, 900], [30, 260], [700, 1100], [2, 90]] as const) {
    const x = daysFrom("2025-12-26", n);
    const text = axisText(x);
    const got = axisLabels(text, (i) => (i / (n - 1)) * w, 0, w);
    assert.ok(got.length >= 1);
    for (let k = 1; k < got.length; k++) {
      assert.ok(got[k].x - got[k - 1].x >= textWidth(text[got[k].i], 12) / 2 + textWidth(text[got[k - 1].i], 12) / 2);
      assert.notEqual(text[got[k].i], text[got[k].i - 1], "måneden begynder ved mærket");
    }
  }
});

test("navnet på en serie, der slutter før de andre, står uden for hovedkurven", () => {
  const flat: [number, number][] = [[0, 50], [200, 50]];
  assert.equal(freeY(100, 60, 100, 0, 160, [flat]), 100);
  assert.ok(Math.abs(freeY(50, 60, 100, 0, 160, [flat]) - 50) > 9);
  const at = freeY(10, 60, 100, 0, 160, [[[0, 10], [200, 10]]]);
  assert.ok(at > 19 && at <= 160);
});

// BLIND: intet kig i fremtiden, spejlvendte par i bunken, og en dom der ikke lover mere end tallene.
import assert from "node:assert/strict";
import { test } from "node:test";
import { agreeP, buildDeck, groupR, LOOKBACK, parseAnswers, score, settle, setupsFromSnapshot, toAnswers, type Answer } from "../src/lib/blind";
import { LIVE_SYMBOLS, realisticParams } from "../src/lib/config";
import { parseCommand } from "../src/lib/functions";
import { DEMO_NOW, demoSeries } from "../src/lib/labui/fixtures";
import { runEngine, type Bar } from "../src/lib/quant/engine";
import { buildSnapshot } from "../src/lib/snapshot";

const series = demoSeries();
const snapAt = (s: Record<string, Bar[]>, nowMs: number) => buildSnapshot({ series: s, forming: {}, nowMs, source: "SYNTHETIC" });
const snap = snapAt(series, DEMO_NOW);
const setups = setupsFromSnapshot(snap);
const past = setups.filter((s) => s.out);

test("intet kig i fremtiden: kortet er identisk, når alle senere bars er slettet", () => {
  assert.ok(past.length >= 30, `${past.length} signaler`);
  for (const day of new Set(past.map((s) => s.day))) {
    // Terminalen, som den så ud lige efter close den dag: samme motor, kun bars til og med dagen
    const cut = Object.fromEntries(Object.entries(series).map(([k, b]) => [k, b.filter((x) => x.d <= day)]));
    const then = setupsFromSnapshot(snapAt(cut, Date.parse(`${day}T23:00:00Z`)));
    for (const s of past.filter((x) => x.day === day)) {
      const t = then.find((x) => x.id === s.id);
      assert.ok(t, `${s.id} var et signal den dag`);
      assert.equal(t.out, null, "udfaldet fandtes ikke");
      assert.deepEqual(t.q, s.q, s.id);
    }
  }
});

test("intet kig i fremtiden: andre kurser efter signalet ændrer udfaldet, men ikke kortet", () => {
  const s = past[Math.floor(past.length / 2)];
  const crash = Object.fromEntries(Object.entries(series).map(([k, b]) => [k, b.map((x) => (x.d > s.day ? { d: x.d, o: x.o * 1.2, h: x.h * 1.3, l: x.l * 0.7, c: x.c * 1.1 } : x))]));
  const t = setupsFromSnapshot(snapAt(crash, DEMO_NOW)).find((x) => x.id === s.id)!;
  assert.deepEqual(t.q, s.q);
  assert.notDeepEqual(t.out, s.out);
});

test("kortet følger motoren: stop, R og exit er modellens egne", () => {
  for (const s of past) {
    const spec = LIVE_SYMBOLS.find((x) => x.sym === s.sym)!;
    const bars = series[s.sym];
    const t = runEngine(s.sym, bars, spec.pip, realisticParams(snap.params, s.sym)).trades.find((x) => x.signalDate === s.day)!;
    const close = bars.find((b) => b.d === s.day)!.c;
    const atr = t.dist / snap.params.stopAtr;
    assert.equal(s.q.bars.length, LOOKBACK);
    assert.equal(s.q.side, t.side);
    assert.ok(Math.abs(s.out!.r - t.r) < 1e-3);
    assert.ok(Math.abs(s.q.stop - (t.stop - close) / atr) < 0.02, `${s.id} stop`);
    assert.ok(Math.abs(s.out!.exit - (t.exitPx - close) / atr) < 0.02, `${s.id} exit`);
    assert.equal(s.out!.after.length, bars.findIndex((b) => b.d === t.exitDate) - bars.findIndex((b) => b.d === s.day));
  }
});

test("bunken: hvert signal to gange, hver sin vej, mindst tre kort imellem, og dagens signal er med", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const deck = buildDeck(setups, new Set(), seed);
    assert.equal(deck.length, 12);
    const ids = new Set(deck.map((c) => c.id));
    assert.equal(ids.size, 6);
    for (const id of ids) {
      const at = deck.flatMap((c, i) => (c.id === id ? [i] : []));
      assert.notEqual(deck[at[0]].mirror, deck[at[1]].mirror);
      assert.ok(at[1] - at[0] > 3, `seed ${seed}: ${at}`);
    }
    assert.equal([...ids].filter((id) => !setups.find((s) => s.id === id)!.out).length, 1);
  }
  const a = buildDeck(setups, new Set(), 5);
  assert.deepEqual(buildDeck(setups, new Set(), 5), a);
  const next = buildDeck(setups, new Set(a.map((c) => c.id)), 6);
  assert.ok(next.every((c) => !a.some((x) => x.id === c.id)), "sete signaler kommer ikke igen");
  assert.deepEqual(buildDeck(setups, new Set(setups.map((s) => s.id)), 1), []);
});

test("bunken er ikke valgt efter udfald: gennemsnits-R i mange runder ligger på alle signalers", () => {
  const r = new Map(past.map((s) => [s.id, s.out!.r]));
  const all = past.reduce((s, x) => s + x.out!.r, 0) / past.length;
  const drawn: number[] = [];
  for (let seed = 1; seed <= 1500; seed++) for (const c of buildDeck(setups, new Set(), seed)) if (!c.mirror && r.has(c.id)) drawn.push(r.get(c.id)!);
  assert.ok(Math.abs(drawn.reduce((a, b) => a + b, 0) / drawn.length - all) < 0.1);
});

test("svar: samles pr. signal, og dagens får R, når modellen har lukket handlen", () => {
  const deck = buildDeck(setups, new Set(), 3);
  const ans = toAnswers(deck, deck.map((c) => !c.mirror), setups);
  assert.equal(ans.length, 6);
  assert.ok(ans.every((a) => a.real && !a.mirror));
  const live = ans.find((a) => a.live)!;
  assert.equal(live.r, null);
  assert.equal(settle(ans, snap).find((a) => a.live)!.r, null);
  const [sym, day] = live.id.split("|");
  const closed = { model: { syms: [sym], trades: [[0, live.side, day, day, day, 1, 1, -1.02, 2, 1] as (typeof snap.model.trades)[number]] } };
  assert.equal(settle(ans, closed).find((a) => a.live)!.r, -1.02);
  assert.deepEqual(parseAnswers(JSON.stringify(ans)), ans);
  assert.deepEqual(parseAnswers("{"), []);
  assert.deepEqual(parseAnswers('[{"id":"<b>","side":1}]'), []);
});

const mk = (n: number, f: (i: number) => Partial<Answer>): Answer[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `EURUSD|${new Date(Date.UTC(2026, 0, 5 + i * 7)).toISOString().slice(0, 10)}`,
    side: 1, real: true, mirror: true, r: 0, live: false, ...f(i),
  }));

test("Fishers test: kendte værdier", () => {
  assert.ok(Math.abs(agreeP(3, 4, 4, 8) - 17 / 70) < 1e-12);
  assert.equal(agreeP(0, 0, 0, 5), 1);
  assert.equal(agreeP(5, 5, 5, 5), 1);
});

test("dommen: få svar, samme svar og gæt giver aldrig medhold", () => {
  assert.equal(score([]).verdict, "early");
  assert.equal(score(mk(11, (i) => ({ real: i % 2 === 0, mirror: i % 2 === 0 }))).verdict, "early");
  assert.equal(score(mk(40, () => ({}))).verdict, "same");
  assert.equal(score(mk(40, (i) => ({ real: i % 2 === 0, mirror: i % 4 < 2, r: i % 2 ? -1 : 1 }))).verdict, "guess");
});

test("dommen: konsekvente nej'er skal have 30 signaler og et interval under nul", () => {
  const steady = (n: number, noR: (i: number) => number) => score(mk(n, (i) => ({ real: i % 2 === 0, mirror: i % 2 === 0, r: i % 2 ? noR(i) : 0.1 })));
  assert.equal(steady(40, () => -0.5).verdict, "steady", "kun 20 nej'er");
  assert.equal(steady(80, (i) => (i % 3 ? -0.8 : 0.2)).verdict, "saved");
  assert.equal(steady(80, (i) => (i % 3 ? 0.8 : -0.2)).verdict, "cost");
  assert.equal(steady(80, (i) => (i % 4 === 1 ? -1 : 1)).verdict, "steady", "intervallet krydser nul");
});

test("hældning: kun lyst til at købe ses, selv om kurverne er ens", () => {
  const s = score(mk(20, (i) => (i % 2 ? { side: 1, real: true, mirror: false } : { side: -1, real: false, mirror: true })));
  assert.deepEqual([s.buyYes, s.sellYes, s.clash], [20, 0, 20]);
});

test("interval: samme uge tæller som én klump", () => {
  const week = Array.from({ length: 40 }, (_, i) => ({ id: "EURUSD|2026-03-0" + (2 + (i % 5)), r: i % 2 }));
  assert.equal(groupR(week).ci, null);
});

test("BLIND kan åbnes fra kommandolinjen", () => {
  assert.equal(parseCommand("blind <GO>", []).fn?.code, "BLIND");
});

// BLIND: intet kig i fremtiden, spejlvendte par i bunken, og en dom der ikke lover mere end tallene.
import assert from "node:assert/strict";
import { test } from "node:test";
import { agreeP, buildDeck, groupR, leanP, LOOKBACK, parseAnswers, parseRound, roundSize, score, settle, setupsFromSnapshot, toAnswers, type Answer } from "../src/lib/blind";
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
  const ans = toAnswers({ t: 7, deck, taken: deck.map((c) => !c.mirror) }, setups);
  assert.equal(ans.length, 6);
  assert.ok(ans.every((a) => a.real && !a.mirror));
  const live = ans.find((a) => a.live)!;
  assert.equal(live.r, null);
  assert.equal(settle(ans, snap).find((a) => a.live)!.r, null);
  const [sym, day] = live.id.split("|");
  const closed = { model: { syms: [sym], trades: [[0, live.side, day, day, day, 1, 1, -1.02, 2, 1] as (typeof snap.model.trades)[number]] } };
  const done = settle(ans, closed).find((a) => a.live)!;
  assert.deepEqual([done.r, done.end, done.t], [-1.02, day, 7]);
  assert.deepEqual(parseAnswers(JSON.stringify(ans)), ans);
  assert.deepEqual(parseAnswers("{"), []);
  assert.deepEqual(parseAnswers('[{"id":"<b>","side":1}]'), []);
  assert.deepEqual(parseAnswers(JSON.stringify([{ ...ans[0], id: [ans[0].id] }, { ...ans[1], id: "EURUSD|2026-99-99" }, { ...ans[2], t: null }, null, 4])), []);
});

const mk = (n: number, f: (i: number) => Partial<Answer>): Answer[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `EURUSD|${new Date(Date.UTC(2026, 0, 5 + i * 7)).toISOString().slice(0, 10)}`,
    side: 1, real: true, mirror: true, r: 0, end: new Date(Date.UTC(2026, 0, 8 + i * 7)).toISOString().slice(0, 10), live: false, t: 1, ...f(i),
  }));

test("Fishers test: kendte værdier, og runder lægges sammen", () => {
  assert.ok(Math.abs(agreeP([[3, 4, 4, 8]]) - 17 / 70) < 1e-12);
  assert.equal(agreeP([]), 1);
  assert.equal(agreeP([[0, 0, 0, 5]]), 1);
  assert.equal(agreeP([[5, 5, 5, 5]]), 1);
  // To runder med fuld enighed, 3 ja af 6: (1/20)²
  assert.ok(Math.abs(agreeP([[3, 3, 3, 6], [3, 3, 3, 6]]) - 1 / 400) < 1e-12);
  assert.ok(Math.abs(leanP(1, 5) - 14 / 64) < 1e-12);
  assert.equal(leanP(0, 0), 1);
});

test("en slap runde og en streng runde er ikke sammenhæng", () => {
  // Ja til næsten alt i runde 1 og nej til næsten alt i runde 2: ens svar på kurverne, men kun på grund af humøret den dag
  const s = score(mk(24, (i) => (i < 12 ? { t: 1, real: i !== 0, mirror: i !== 1 } : { t: 2, real: i === 12, mirror: i === 13 })));
  assert.equal(s.clash, 4);
  assert.equal(s.verdict, "guess");
  assert.ok(s.p > 0.9, `${s.p}`);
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
  assert.deepEqual([s.buyYes, s.sellYes, s.clash, s.clashByChance, s.lean], [20, 0, 20, 20, true]);
  assert.equal(score(mk(6, (i) => ({ mirror: i > 1 }))).lean, false, "6 mod 4 kan være tilfældigt");
});

test("interval: handler, der er åbne samtidig, tæller som én klump", () => {
  const at = (i: number) => new Date(Date.UTC(2026, 0, 5 + i)).toISOString().slice(0, 10);
  const xs = (gap: number, hold: number) => Array.from({ length: 40 }, (_, i) => ({ id: `EURUSD|${at(i * gap)}`, r: i % 2, end: at(i * gap + hold) }));
  assert.equal(groupR(xs(1, 3)).ci, null, "en ubrudt kæde er én klump");
  const apart = groupR(xs(5, 3));
  assert.equal(apart.mean, 0.5);
  // 40 klumper: 2,024 · sd/√40, sd = 0,5064
  assert.ok(Math.abs(apart.ci![1] - 0.5 - 0.162) < 0.002, `${apart.ci}`);
  // Samme 40 tal, men to og to åbne samtidig med samme udfald: bredere
  const pairs = groupR(Array.from({ length: 40 }, (_, i) => ({ id: `EURUSD|${at((i >> 1) * 10)}`, r: (i >> 1) % 2, end: at((i >> 1) * 10 + 3) })));
  assert.ok(pairs.ci![1] - pairs.ci![0] > 1.3 * (apart.ci![1] - apart.ci![0]));
});

test("runden overlever genindlæsning, og ødelagt lager giver bare en ny start", () => {
  const deck = buildDeck(setups, new Set(), 3);
  const half = { t: 5, deck, taken: deck.slice(0, 7).map((_, i) => i % 2 === 0) };
  assert.deepEqual(parseRound(JSON.stringify(half), setups), half);
  // Dagens signal er blevet en åben handel: begge dets kort går ud, resten af svarene bliver på deres kort
  const live = deck.find((c) => setups.some((s) => s.id === c.id && !s.out))!.id;
  const rest = parseRound(JSON.stringify(half), setups.filter((s) => s.out))!;
  assert.equal(rest.deck.length, 10);
  rest.taken.forEach((x, i) => assert.equal(x, half.taken[deck.indexOf(deck.filter((c) => c.id !== live)[i])]));
  const full = { t: 5, deck, taken: deck.map(() => true) };
  assert.deepEqual(parseRound(JSON.stringify(full), setups), full);
  assert.equal(parseRound(JSON.stringify(full), setups.filter((s) => s.out)), null);
  for (const bad of ["", "{", "null", "[]", "{}", '{"t":1,"deck":[],"taken":[]}', JSON.stringify({ ...half, deck: deck.slice(1) }), JSON.stringify({ ...half, taken: ["x"] }), JSON.stringify({ ...half, deck: [null] })])
    assert.equal(parseRound(bad, setups), null, bad.slice(0, 40));
  assert.equal(parseRound(JSON.stringify(half), []), null);
});

test("få signaler: rundens størrelse passer altid med bunken", () => {
  const lives = setups.filter((s) => !s.out);
  const two = [lives[0], { ...lives[0], id: "AUDUSD|2026-12-18" }, { ...lives[0], id: "EURCHF|2026-12-18" }];
  // Tre usete signaler, alle fra i dag: kun ét må være med, så der er ingen runde
  assert.equal(roundSize(two, new Set()), 0);
  for (let k = 0; k <= 8; k++)
    for (const xs of [past.slice(0, k), [...two, ...past.slice(0, k)]]) assert.equal(buildDeck(xs, new Set(), k + 1).length, 2 * roundSize(xs, new Set()), `${k}`);
});

test("BLIND kan åbnes fra kommandolinjen", () => {
  assert.equal(parseCommand("blind <GO>", []).fn?.code, "BLIND");
});

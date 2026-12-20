// CRYPTO: ordrebogen, realistiske handler og at papirpenge ikke opstår af ingenting. Ingen netværk.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Book, buyUsd, closesFilled, COINS, parseOhlc, sellQty } from "../src/lib/crypto/market";
import { annualVol, BOTS, Engine, freshState, line, parseState, REAL, START_USD, trendShare } from "../src/lib/crypto/paper";
import { cross, freshTurbo, parseTurbo, Turbo, TURBO, TURBOS, tline } from "../src/lib/crypto/turbo";
import { pickPerps, setTop } from "../src/lib/crypto/hyper";
import { parseCommand } from "../src/lib/functions";

test("ordrebog: sortering, sletning og dybde", () => {
  const b = new Book();
  b.set([[99, 1], [98, 1]], [[101, 1], [102, 1]], 1);
  b.update([[99, 0], [98.5, 2]], [[100.5, 3], [102, 5]], 2);
  assert.deepEqual(b.bids, [[98.5, 2], [98, 1]]);
  assert.deepEqual(b.asks, [[100.5, 3], [101, 1], [102, 5]]);
  b.update([], Array.from({ length: 40 }, (_, i) => [200 + i, 1] as [number, number]), 3);
  assert.equal(b.asks.length, 25);
  assert.equal(b.asks[0][0], 100.5);
});
test("handler går gennem bogens niveauer og kan blive delvise", () => {
  const b = new Book();
  b.set([[99, 1], [90, 1]], [[100, 1], [110, 1]], 1);
  const f = buyUsd(b, 155);
  assert.ok(Math.abs(f.qty - 1.5) < 1e-12 && !f.part);
  assert.deepEqual(sellQty(b, 1.5), { qty: 1.5, usd: 144, part: false });
  assert.deepEqual(sellQty(b, 5), { qty: 2, usd: 189, part: true });
  assert.equal(buyUsd(b, 1000).usd, 210);
});
test("lys: det uafsluttede droppes, og stille minutter udfyldes", () => {
  const row = (t: number, c: string) => [t, c, c, c, c, c, "1", 1];
  const c = parseOhlc({ error: [], result: { SOLUSD: [row(60, "1"), row(240, "2"), row(300, "3")], last: 240 } });
  assert.deepEqual(c.map((x) => x.c), [1, 2]);
  assert.deepEqual(closesFilled(c, 60000, 360000 + 5000), [1, 1, 1, 2, 2]);
  assert.throws(() => parseOhlc({ error: ["EGeneral:Too many requests"], result: {} }), /Too many/);
});
test("trend: alt købt i en stigning, intet i et fald", () => {
  const up = Array.from({ length: 500 }, (_, i) => 100 * 1.01 ** i);
  assert.equal(trendShare(up), 1);
  assert.equal(trendShare([...up].reverse()), 0);
  assert.ok(annualVol(up) < 1e-9);
});

const T0 = Date.UTC(2026, 11, 20, 12, 30);
function market(e: Engine, now: number, px = 100, spread = 0.0002, q = 1000) {
  for (const c of COINS) e.books.get(c.sym)!.set([[px * (1 - spread / 2), q], [px * 0.99, q]], [[px * (1 + spread / 2), q], [px * 1.01, q]], now);
}
function seeded(seed: number) {
  let a = seed;
  return () => ((a = (a * 16807) % 2147483647) - 1) / 2147483646;
}
test("møntkast på en fladt marked taber præcis omkostningerne, og regnskabet går op", () => {
  const e = new Engine(freshState(T0), seeded(7));
  for (let i = 0; i < 4 * 1800; i++) {
    const now = T0 + i * 250;
    market(e, now);
    e.tick(now);
  }
  const l = line(e, "coin");
  assert.ok(l.b.n > 200, `${l.b.n} handler`);
  assert.ok(l.net < 0);
  assert.ok(Math.abs(l.gross) < 1e-6, `uden omkostninger ${l.gross}`);
  assert.ok(Math.abs(l.cost + l.net) < 1e-6);
  assert.equal(l.b.gains, 0);
  assert.ok(l.b.fails > 0);
  assert.equal(Object.keys(e.s.bots.trend.pos).length, 0); // ingen dagskurser, ingen handel
  assert.equal(e.s.ran, (4 * 1800 - 1) * 250);
});
test("en ordre fyldes først efter forsinkelsen, til den kurs der gælder da", () => {
  const e = new Engine(freshState(T0), () => 0.05); // køber straks, fejler aldrig
  market(e, T0, 100);
  e.tick(T0);
  market(e, T0 + 500, 100);
  e.tick(T0 + 500);
  assert.equal(e.s.tape.length, 0);
  market(e, T0 + REAL.delayMs, 110);
  e.tick(T0 + REAL.delayMs);
  assert.ok(e.s.tape.length > 0 && e.s.tape.every((t) => Math.abs(t.px - 110.011) < 1e-6));
});
test("forældede kurser handles der ikke på, og tabsgrænsen stopper robotten", () => {
  const e = new Engine(freshState(T0), () => 0.05);
  market(e, T0);
  for (let i = 0; i < 40; i++) e.tick(T0 + REAL.staleMs + 1000 + i * 250);
  assert.equal(e.s.tape.length, 0);
  const s = freshState(T0);
  s.bots.coin.cash = START_USD * 0.5;
  const h = new Engine(s, () => 0.05);
  market(h, T0);
  h.tick(T0);
  assert.equal(h.s.bots.coin.halted, true);
  market(h, T0 + 2000);
  h.tick(T0 + 2000);
  assert.ok(!h.s.tape.some((t) => t.bot === "coin"));
});
test("pause: ingen nye beslutninger", () => {
  const e = new Engine(freshState(T0), () => 0.05);
  for (let i = 0; i < 40; i++) {
    market(e, T0 + i * 250);
    e.tick(T0 + i * 250, true);
  }
  assert.equal(e.s.tape.length, 0);
  assert.equal(e.s.ran, 0);
});
test("UDBRUD køber kun lige efter en hel time og sælger under midten", () => {
  const hour = Date.UTC(2026, 11, 20, 13, 0, 20);
  const c = (last: number) => [...Array.from({ length: 200 }, (_, i) => 80 + i * 0.08), last].map((x, i) => ({ t: i, h: x, l: x, c: x }));
  const go = (now: number) => {
    const e = new Engine(freshState(now), () => 0.5);
    for (const k of COINS) e.setHour(k.sym, c(k.sym === "SOL" ? 100 : 80));
    e.hoursReady();
    for (let i = 0; i < 12; i++) {
      market(e, now + i * 250);
      e.tick(now + i * 250);
    }
    return e;
  };
  const e = go(hour);
  assert.deepEqual(Object.keys(e.s.bots.hour.pos), ["SOL"]);
  assert.equal(Object.keys(go(hour + 30 * 60000).s.bots.hour.pos).length, 0);
  e.setHour("SOL", c(90));
  e.hoursReady();
  for (let i = 0; i < 12; i++) {
    market(e, hour + 5000 + i * 250, 90);
    e.tick(hour + 5000 + i * 250);
  }
  assert.equal(Object.keys(e.s.bots.hour.pos).length, 0);
  assert.equal(e.s.bots.hour.n, 1);
});
test("SPURT: gammel handelskurs er ikke et spring, men et ægte spring købes", () => {
  const e = new Engine(freshState(T0), () => 0.5);
  e.min.set("WIF", Array.from({ length: 90 }, (_, i) => 98 + (i % 2) * 0.01));
  const go = (from: number, to: number, px: number) => {
    for (let i = from * 60; i < to * 60; i++) {
      market(e, T0 + i * 1000, px);
      e.tick(T0 + i * 1000);
    }
  };
  go(0, 10, 100);
  assert.equal(e.s.bots.spurt.fills, 0);
  go(10, 12, 103);
  assert.deepEqual(Object.keys(e.s.bots.spurt.pos), ["WIF"]);
});
test("gemt tilstand: frem og tilbage, og ødelagte data afvises", () => {
  const s = freshState(T0);
  assert.deepEqual(parseState(JSON.stringify(s)), s);
  for (const bad of ["", "{}", "null", JSON.stringify({ ...s, v: 2 }), JSON.stringify({ ...s, bots: {} })]) assert.equal(parseState(bad), null);
  assert.equal(BOTS.length, 5);
});
test("CRYPTO kan åbnes fra kommandolinjen", () => assert.equal(parseCommand("crypto", []).fn?.code, "CRYPTO"));

const TC = COINS.map((c) => ({ sym: c.sym, lev: 40 }));
function turbo(gear: 3 | 10 | 25, secs: number, px: (i: number) => number, seed = 11) {
  const books = new Map(COINS.map((c) => [c.sym, new Book()]));
  const e = new Turbo(freshTurbo(), books, TC, seeded(seed));
  e.gear = gear;
  for (let i = 0; i < secs * 10; i++) {
    const p = px(i);
    for (const c of COINS) {
      books.get(c.sym)!.set([[p * 0.9999, 1e6]], [[p * 1.0001, 1e6]], T0 + i * 100);
      e.pump(T0 + i * 100, c.sym);
    }
  }
  return e;
}
test("TURBO: fladt marked koster præcis gebyr og spread pr. handel, uanset gearing", () => {
  for (const g of [3, 25] as const) {
    const l = tline(turbo(g, 600, () => 100), "terning");
    assert.ok(l.b.n > 50, `${l.b.n}`);
    assert.ok(Math.abs(l.gross!) < 1e-9);
    assert.ok(Math.abs(l.cost! - (2 * TURBO.fee + 0.0002) * 1e4) < 1e-6, `${l.cost}`);
    assert.ok(Math.abs(l.b.cost + l.b.pnl) < 1e-6);
    assert.equal(l.b.wins, 0);
  }
});
test("TURBO: regnskabet går op på tværs af afbrændte konti", () => {
  const e = turbo(25, 1200, (i) => 100 * (1 + 0.001 * Math.sin(i / 40)));
  assert.ok(e.s.bots.terning.busts > 0);
  e.flat(T0 + 1200_000);
  for (const b of e["books"].values()) b.at = T0 + 1200_400;
  e.pump(T0 + 1200_400, null, true);
  for (const { id } of TURBOS) {
    const b = e.s.bots[id];
    assert.equal(Object.keys(b.pos).length, 0);
    // Kontoen genstarter på 1.000; det, der var tilbage ved afbrænding, er mindre end grænsen pr. konto
    const left = TURBO.start * (b.busts + 1) + b.pnl - b.cash;
    assert.ok(left >= -TURBO.bust * b.busts && left < TURBO.bust * b.busts + 1e-6, `${id} ${left}`);
  }
});
test("TURBO: JAGT og MODSTRØM er hinandens modsætning, og begge betaler", () => {
  const e = turbo(3, 120, (i) => (i < 600 ? 100 : 100.5));
  const j = tline(e, "jagt");
  const m = tline(e, "mod");
  assert.ok(j.b.n > 0 && j.b.n === m.b.n);
  assert.ok(Math.abs(j.gross! + m.gross!) < 0.05);
  assert.ok(Math.abs(j.net! + m.net! + j.cost! + m.cost!) < 0.05);
});
test("TURBO: short tjener på fald, og gammel kurs handles ikke", () => {
  const b = new Book();
  b.set([[99, 1], [98, 1]], [[101, 1]], 1);
  assert.equal(cross(b, -1, 2), 197);
  assert.equal(cross(b, 1, 2), 202);
  const e = turbo(10, 20, () => 100);
  const n = e.s.seq;
  for (let i = 0; i < 50; i++) e.pump(T0 + 20_000 + TURBO.staleMs + i * 250, null);
  assert.equal(e.s.seq, n);
  // Bare faldende kurser: LYN X kan ikke tabe før omkostninger ved at gå ned
  const s = freshTurbo();
  s.bots.terning.pos.BTC = { side: -1, qty: 1, usd: 100, midUsd: 100, fee: 0, t: 0, lev: 10, max: 40 };
  const k = new Map(COINS.map((c) => [c.sym, new Book()]));
  k.get("BTC")!.set([[89.9, 9]], [[90, 9]], T0);
  assert.ok(Math.abs(new Turbo(s, k, TC).equity("terning") - (TURBO.start + 10 - 90 * TURBO.fee)) < 1e-9);
});
test("TURBO: gemt tilstand annullerer åbne sekundhandler", () => {
  const e = turbo(10, 30, () => 100);
  const p = parseTurbo(JSON.stringify(e.s))!;
  assert.ok(p.bots.terning.n > 0 && Object.keys(p.bots.terning.pos).length === 0);
  for (const bad of ["", "{}", "null", JSON.stringify({ ...e.s, bots: {} })]) assert.equal(parseTurbo(bad), null);
});

test("TURBO: møntens gearingsloft gælder, og et stort fald tvangslukker", () => {
  const books = new Map([["A", new Book()]]);
  const px = (p: number, t: number) => books.get("A")!.set([[p * 0.9999, 1e6]], [[p * 1.0001, 1e6]], t);
  const s = freshTurbo();
  const e = new Turbo(s, books, [{ sym: "A", lev: 5 }], () => 0.1);
  e.gear = 25;
  px(100, T0);
  e.pump(T0, "A");
  px(100, T0 + 300);
  e.pump(T0 + 300, "A");
  const p = s.bots.terning.pos.A;
  assert.ok(p && p.lev === 5 && Math.abs(p.usd - 1500) < 1);
  // Ved 5x med loft 5 lukkes der ved cirka 10 % imod
  px(p.side > 0 ? 91 : 109, T0 + 400);
  e.pump(T0 + 400, "A");
  assert.equal(s.bots.terning.liqs, 0);
  px(p.side > 0 ? 89 : 111, T0 + 500);
  e.pump(T0 + 500, "A");
  assert.equal(s.bots.terning.liqs, 1);
  assert.ok(!s.bots.terning.pos.A);
});
test("Hyperliquid: vildeste mønter vælges, og bedste pris fletter rigtigt ind i bogen", () => {
  const mk = (name: string, vol: number, now: string, lev = 10, del = false) => [{ name, maxLeverage: lev, isDelisted: del }, { dayNtlVlm: String(vol), prevDayPx: "1", markPx: now, funding: "0" }] as const;
  const x = [mk("BTC", 1e9, "1"), mk("VILD", 6e6, "0.7"), mk("TYND", 1e5, "3"), mk("DØD", 9e9, "5", 10, true), mk("ROLIG", 9e7, "1.01")];
  assert.deepEqual(pickPerps([{ universe: x.map((a) => a[0]) }, x.map((a) => a[1])]).map((p) => p.sym), ["BTC", "VILD", "ROLIG"]);
  const b = new Book();
  b.set([[99, 1], [98, 1]], [[101, 1], [102, 1]], 1);
  setTop(b, [101, 5], [102, 2], 2);
  assert.deepEqual(b.bids, [[101, 5], [99, 1], [98, 1]]);
  assert.deepEqual(b.asks, [[102, 2]]);
  setTop(b, [97, 1], [98, 3], 3);
  assert.deepEqual([b.bids[0], b.asks[0], b.ok], [[97, 1], [98, 3], true]);
});

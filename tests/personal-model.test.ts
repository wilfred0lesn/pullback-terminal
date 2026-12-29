import assert from "node:assert/strict";
import { test } from "node:test";
import { compareModel, modelTrading, type ModelFeed } from "../src/lib/personal/model";
import { welch, type AnalyzedTrade } from "../src/lib/quant/personal";

// Alt er opdigtet. [par, retning, signaldag, entry, exit, R, årsag (0 = mean, 2 = stop)]
type M = [string, 1 | -1, string, string, string, number, number?];
const SYMS = ["EURUSD", "GBPUSD", "USDJPY"];
const feed = (rows: M[], open: { sym: string; pos?: number; pendingExit?: number; signalDate: string }[] = []): ModelFeed =>
  ({
    lastClosed: "2025-12-31",
    model: { syms: SYMS, trades: rows.map(([s, d, sig, en, ex, r, why = 0]) => [SYMS.indexOf(s), d, sig, en, ex, 1, 1, r, why, 3]).sort((a, b) => (a[4] < b[4] ? -1 : 1)) },
    syms: SYMS.map((sym) => ({ sym, stopDistNext: 0.01, pip: 0.0001, pos: 0, pendingExit: 0, signalDate: null, ...open.find((o) => o.sym === sym) })),
  }) as unknown as ModelFeed;
let id = 0;
const mine = (symbol: string, side: "buy" | "sell", openTime: string, r: number | null, o: Partial<AnalyzedTrade> = {}): AnalyzedTrade => ({
  id: `${++id}`, ticket: `${id}`, symbol, side, openTime, closeTime: new Date(Date.parse(openTime) + 36e5).toISOString(), volume: 0.5, entry: 1, exit: 1, sl: 0.9, tp: null,
  profitUsd: (r ?? 0) * 100, riskUsd: 100, riskPct: 1, r, inR: r !== null, flags: [], ...o,
});
const kind = (m: ReturnType<typeof compareModel>) => Object.fromEntries(m!.how.map((h) => [h.kind, h.n]));

// Mandag 1. dec. 2025 = signal, entry tirsdag 2., exit mandag 8.
const ONE: M[] = [["EURUSD", 1, "2025-12-01", "2025-12-02", "2025-12-08", 0.5]];

test("hver handel får ét forhold til modellen", () => {
  const f = feed(ONE);
  const of = (s: string, side: "buy" | "sell", at: string) => compareModel(f, [mine(s, side, at, 1)])!.how.find((h) => h.n)!.kind;
  assert.equal(of("EURUSD", "buy", "2025-12-02T09:00:00Z"), "follow");
  assert.equal(of("EURUSD", "buy", "2025-12-01T22:30:00Z"), "follow", "17:30 i New York hører til næste handelsdag");
  assert.equal(of("EURUSD", "buy", "2025-12-01T20:00:00Z"), "alone", "før signalet var kendt");
  assert.equal(of("EURUSD", "buy", "2025-12-03T09:00:00Z"), "follow");
  assert.equal(of("EURUSD", "buy", "2025-12-04T09:00:00Z"), "late");
  assert.equal(of("EURUSD", "sell", "2025-12-02T09:00:00Z"), "against");
  assert.equal(of("EURUSD", "buy", "2025-12-08T09:00:00Z"), "alone", "modellen gik ud på åbningen");
  assert.equal(of("GBPUSD", "buy", "2025-12-02T09:00:00Z"), "alone");
  assert.equal(of("XAUUSD", "buy", "2025-12-02T09:00:00Z"), "other");
  assert.equal(of("eurusd.x", "buy", "2025-12-02T09:00:00Z"), "follow", "endelse og små bogstaver");
});

test("modellens åbne handler tæller som position, men ikke i resultatet", () => {
  const m = compareModel(feed(ONE, [{ sym: "GBPUSD", pos: -1, signalDate: "2025-12-29" }, { sym: "USDJPY", pendingExit: 1, signalDate: "2025-12-26" }]), [
    mine("GBPUSD", "sell", "2025-12-30T09:00:00Z", 1), mine("USDJPY", "buy", "2025-12-29T09:00:00Z", 1), mine("USDJPY", "sell", "2025-12-31T09:00:00Z", 1),
  ])!;
  assert.deepEqual([kind(m).follow, kind(m).against, m.open, m.all.n], [2, 1, 2, 0]);
  assert.equal(m.all.expR, null);
  assert.equal(m.diff.verdict, "too-few");
});

test("samme periode: entry fra brugerens første til sidste åbningsdag", () => {
  const f = feed([
    ["EURUSD", 1, "2025-11-28", "2025-12-01", "2025-12-05", 9],
    ["EURUSD", 1, "2025-12-08", "2025-12-09", "2025-12-12", 1],
    ["GBPUSD", 1, "2025-12-08", "2025-12-09", "2025-12-10", -1, 2],
    ["USDJPY", -1, "2025-12-11", "2025-12-12", "2025-12-18", 0.4],
    ["GBPUSD", 1, "2025-12-15", "2025-12-16", "2025-12-17", 9],
  ]);
  const m = compareModel(f, [mine("EURUSD", "buy", "2025-12-09T09:00:00Z", 2), mine("XAUUSD", "buy", "2025-12-12T09:00:00Z", -1)])!;
  assert.deepEqual([m.from, m.to], ["2025-12-09", "2025-12-12"]);
  assert.equal(m.all.n, 3);
  // Billigste først: EURUSD tages, GBPUSD samme dag springes over, og exit på åbningen den 12. frigør pladsen til USDJPY
  assert.deepEqual(m.trades.filter((t) => t.one).map((t) => t.symbol), ["EURUSD", "USDJPY"]);
  assert.ok(Math.abs(m.one.sumR - 1.4) < 1e-9);
  assert.ok(Math.abs(m.all.ddR - 1) < 1e-9);
  assert.deepEqual(m.trades.map((t) => [t.symbol, t.taken]), [["GBPUSD", false], ["EURUSD", true], ["USDJPY", false]]);
  assert.deepEqual([m.missed.n, m.missed.avgR], [2, (-1 + 0.4) / 2]);
  assert.deepEqual([m.you.n, m.you.sumR, m.you.win, m.you.pf, m.you.ddR], [2, 1, 0.5, 2, 1]);
});

test("handler uden R tælles i antal og dollar, men ikke i R", () => {
  const m = compareModel(feed(ONE), [mine("EURUSD", "buy", "2025-12-02T09:00:00Z", 1), mine("EURUSD", "buy", "2025-12-02T10:00:00Z", null, { profitUsd: 40 })])!;
  assert.deepEqual(m.how[0], { kind: "follow", n: 2, nWithR: 1, avgR: 1, netUsd: 140 });
  assert.equal(m.how.reduce((s, h) => s + h.n, 0), 2);
  assert.equal(m.you.n, 1);
  assert.equal(m.missed.n, 0, "to handler på samme signal er ét taget signal");
});

test("dommen kræver 30 på hver side, og 'dårligere' holdes tilbage ved flyttede stop", () => {
  const day = (i: number) => new Date(Date.UTC(2025, 0, 6) + i * 7 * 864e5).toISOString().slice(0, 10);
  const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const rows = Array.from({ length: 40 }, (_, i): M => ["EURUSD", 1, day(i), plus(day(i), 1), plus(day(i), 3), 1 + (i % 2 ? 0.2 : -0.2)]);
  const you = (n: number, r: number, o: Partial<AnalyzedTrade> = {}) => Array.from({ length: n }, (_, i) => mine("EURUSD", "buy", `${plus(day(i), 1)}T09:00:00Z`, r + (i % 2 ? 0.2 : -0.2), o));
  assert.equal(compareModel(feed(rows), you(29, 0))!.diff.verdict, "too-few");
  assert.equal(compareModel(feed(rows), you(40, 0))!.diff.verdict, "worse");
  assert.equal(compareModel(feed(rows), you(40, 2))!.diff.verdict, "better");
  assert.equal(compareModel(feed(rows), you(40, 1))!.diff.verdict, "no-clear-difference");
  const moved = you(3, 0, { r: null, inR: false, flags: ["sl-moved"] });
  const d = compareModel(feed(rows), [...you(40, 0), ...moved])!.diff;
  assert.deepEqual([d.verdict, d.withheld, d.movedYou], ["no-clear-difference", true, 3]);
  assert.ok(d.expR!.ci![1] < 0);
});

test("t-interval for én side, håndregnet", () => {
  // 1..5: snit 3, SE = √(2,5/5) = 0,7071; t(4) = 2,7764
  const e = welch(null, [1, 2, 3, 4, 5])!;
  assert.ok(Math.abs(e.ci![0] - (3 - 2.7764 * 0.70711)) < 0.01 && Math.abs(e.ci![1] - (3 + 2.7764 * 0.70711)) < 0.01);
  assert.equal(welch(null, [1]), null);
  assert.equal(welch(null, [1, 1])!.ci, undefined);
});

test("intet snapshot eller en fejl giver null, og hver konto får sit eget svar", async () => {
  assert.equal(await modelTrading([], [], async () => null), null);
  const log = console.error;
  console.error = () => {};
  try {
    assert.equal(await modelTrading([], [], async () => { throw new Error("nede"); }), null);
  } finally {
    console.error = log;
  }
  const m = await modelTrading([], [{ id: "a", trades: [mine("EURUSD", "buy", "2025-12-02T09:00:00Z", 1)] }, { id: "b", trades: [] }], async () => feed(ONE));
  assert.equal(m!.journal, null);
  assert.equal(m!.accounts.a!.you.n, 1);
  assert.equal(m!.accounts.b, null);
  assert.equal(m!.asof, "2025-12-31");
});

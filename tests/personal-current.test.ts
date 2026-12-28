import assert from "node:assert/strict";
import { test } from "node:test";
import { currentTrading, type CurrentSource } from "../src/lib/personal/current";
import { analyzeCurrent, analyzeTrades, currentReport, edgeDiff, summarize, type AnalyzedTrade, type CurrentTradeRow } from "../src/lib/quant/personal";

let id = 0;
const row = (o: Partial<CurrentTradeRow> = {}): CurrentTradeRow => ({
  id: `t${++id}`, account_id: "a", symbol: "EURUSD", side: 1, lots: 0.5, entry_px: 1.1, stop_px: 1.098, risk_usd: 100,
  opened_at: "2026-12-01T08:00:00+00:00", status: "closed", exit_px: 1.103, closed_at: "2026-12-01T12:00:00+00:00", pnl_usd: 150, r_mult: 1.5, ...o,
});
const acct = (i: string, balance = 10000) => ({ id: i, name: `Konto ${i}`, settings: { phase: "Verification", acctSize: 10000, balance } });
/** Kun R tæller i sammenligningen */
const withR = (rs: number[]) => analyzeCurrent(rs.map((r) => row({ r_mult: r, pnl_usd: 100 * r })), 10000);
const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("nuværende handler: felterne oversættes til journalens form", () => {
  const [t] = analyzeCurrent([row({ side: -1, entry_px: 1.1, stop_px: 1.102, id: "x" })], 10150);
  assert.deepEqual(t, {
    id: "x", ticket: "x", symbol: "EURUSD", side: "sell", openTime: "2026-12-01T08:00:00Z", closeTime: "2026-12-01T12:00:00Z", volume: 0.5,
    entry: 1.1, exit: 1.103, sl: 1.102, tp: null, profitUsd: 150, riskUsd: 100, riskPct: 1, r: 1.5, inR: true, flags: [],
  });
});

test("risiko i procent måles mod balancen ved åbning, regnet baglæns fra balancen nu", () => {
  const at = analyzeCurrent([
    row({ id: "2", opened_at: "2026-12-02T08:00:00Z", closed_at: "2026-12-02T12:00:00Z", pnl_usd: -100, r_mult: -1 }),
    row({ id: "1", pnl_usd: 1000, r_mult: 10 }),
    // Åben, da nr. 2 blev åbnet: resultatet var ikke i balancen endnu
    row({ id: "3", opened_at: "2026-12-01T20:00:00Z", closed_at: "2026-12-03T12:00:00Z", pnl_usd: 500, r_mult: 5 }),
  ], 11400);
  assert.deepEqual(at.map((t) => t.id), ["1", "3", "2"]);
  near(at[0].riskPct!, 1);
  near(at[1].riskPct!, 100 / 110);
  near(at[2].riskPct!, 100 / 110);
  assert.deepEqual(analyzeCurrent([row({ risk_usd: 250 })], 10150)[0].flags, ["risk-high"]);
});

test("manglende resultat, risiko eller stop holdes ude af R", () => {
  const one = (o: Partial<CurrentTradeRow>) => analyzeCurrent([row(o)], 10000)[0];
  const cases: [Partial<CurrentTradeRow>, string][] = [
    [{ pnl_usd: null, r_mult: null, exit_px: null }, "no-value"],
    [{ r_mult: null }, "no-value"],
    [{ r_mult: NaN }, "no-value"],
    [{ risk_usd: 0, r_mult: null }, "no-value"],
    [{ stop_px: 1.1, risk_usd: 0, r_mult: null }, "no-sl"], // sådan skriver MT5-synken en handel uden stop
    [{ stop_px: 1.101 }, "sl-moved"],
    [{ lots: 0.01 }, "scratch"],
    [{ closed_at: "2026-12-01T08:00:30Z" }, "scratch"],
    [{ closed_at: null }, "no-value"],
  ];
  for (const [o, flag] of cases) {
    const t = one(o);
    assert.ok(t.flags.includes(flag as never), `${flag}: ${t.flags}`);
    assert.equal(t.inR, false, flag);
    assert.equal(t.r, null, flag);
    assert.ok(Number.isFinite(t.profitUsd));
  }
  const s = summarize(cases.map(([o]) => one(o)), "account");
  assert.equal(s.n, cases.length);
  assert.equal(s.nWithR, 0);
  assert.equal(s.expR, null);
  assert.ok(Number.isFinite(s.netUsd));
});

test("samme handel giver samme R og udelades ens i journalen og på kontoen", () => {
  for (const [volume, sl] of [[0.5, 1.098], [0.01, 1.098], [0.5, null], [0.5, 1.101]] as const) {
    const [j] = analyzeTrades([{ ticket: "1", symbol: "EURUSD", side: "buy", volume, openTime: "2026-12-01T08:00:00Z", closeTime: "2026-12-01T12:00:00Z", openPrice: 1.1, closePrice: 1.103, sl, tp: null, swap: 0, commission: 0, profit: 150, pips: null, durationSec: null, mae: null, mfe: null }], { accountSize: 10000 });
    const [c] = analyzeCurrent([row({ lots: volume, stop_px: sl ?? 1.1, risk_usd: sl === null ? 0 : 100, r_mult: sl === null ? null : 1.5 })], 10150);
    assert.equal(c.inR, j.inR);
    assert.deepEqual(c.flags, j.flags);
    if (j.r !== null) near(c.r!, j.r, 1e-9);
  }
});

test("Welch: håndregnet interval", () => {
  // importeret 1,2,3,4,5: snit 3, varians 2,5, s²/n = 0,5 · nu 2,4,6,8,10: snit 6, varians 10, s²/n = 2
  // forskel 3, SE = √2,5 = 1,5811; ν = 2,5² / (0,5²/4 + 2²/4) = 6,25 / 1,0625 = 5,88 → 5; t(5) = 2,5706
  const d = edgeDiff(withR([1, 2, 3, 4, 5]), withR([2, 4, 6, 8, 10]));
  near(d.expR!.value, 3);
  near(d.expR!.se!, 1.5811, 1e-4);
  near(d.expR!.ci![0], 3 - 2.5706 * 1.5811, 0.01);
  near(d.expR!.ci![1], 3 + 2.5706 * 1.5811, 0.01);
  assert.deepEqual([d.nImported, d.nCurrent, d.minTrades], [5, 5, 30]);
});

test("dommen: for få, ingen klar forskel, bedre og dårligere", () => {
  const n = (count: number, mean: number) => withR(Array.from({ length: count }, (_, i) => mean + (i % 2 ? 0.5 : -0.5)));
  assert.equal(edgeDiff(n(30, 0), n(30, 1)).verdict, "better");
  assert.equal(edgeDiff(n(30, 1), n(30, 0)).verdict, "worse");
  assert.equal(edgeDiff(n(30, 0), n(30, 0.05)).verdict, "no-clear-difference");
  for (const [a, b] of [[29, 30], [30, 29], [18, 200]]) {
    const d = edgeDiff(n(a, 0), n(b, 5));
    assert.equal(d.verdict, "too-few", "aldrig bedre/dårligere under 30");
    assert.ok(d.expR!.ci![0] > 0, "intervallet vises stadig");
  }
  for (const [a, b] of [[0, 40], [1, 40], [40, 1], [40, 0]]) assert.deepEqual([edgeDiff(n(a, 0), n(b, 0)).expR, edgeDiff(n(a, 0), n(b, 0)).verdict], [null, "too-few"]);
  // Helt ens R: usikkerheden kan ikke regnes, så der er hverken interval eller dom
  const flat = edgeDiff(withR(Array(30).fill(1)), withR(Array(30).fill(2)));
  assert.deepEqual([flat.expR, flat.verdict], [{ value: 1, se: 0 }, "no-clear-difference"]);
});

/** De samme handler på begge sider: 50 % tab, 20 % på mål, 30 % vindere, hvor SL er trukket forbi entry (når trailed) */
function sameTrades(n: number, trailed: boolean, extra = 0) {
  const list = Array.from({ length: n }, (_, i) => {
    const k = i % 10, rr = k < 5 ? -1 : k < 7 ? 1.5 : 2 + (i % 4) / 8, day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    return { i, rr, moved: trailed && k >= 7, open: `${day}T08:00:00Z`, close: `${day}T15:00:00Z`, exit: 1.1 + 0.002 * rr, usd: 100 * rr };
  });
  const journal = analyzeTrades(list.map((t) => ({ ticket: String(t.i), symbol: "EURUSD", side: "buy", volume: 0.5, openTime: t.open, closeTime: t.close, openPrice: 1.1, closePrice: t.exit, sl: t.moved ? 1.101 : 1.098, tp: null, swap: 0, commission: 0, profit: t.usd, pips: null, durationSec: null, mae: null, mfe: null })), { accountSize: 10000 });
  return edgeDiff(journal, analyzeCurrent(list.map((t) => row({ opened_at: t.open, closed_at: t.close, exit_px: t.exit, pnl_usd: t.usd + 100 * extra, r_mult: t.rr + extra })), 10000));
}

test("dommen: 'bedre' holdes tilbage, når flyttede SL mangler i journalens R", () => {
  for (const n of [50, 80, 120]) {
    const d = sameTrades(n, true);
    assert.ok(d.expR!.ci![0] > 0, "de samme handler ser bedre ud");
    assert.deepEqual([d.verdict, d.withheld, d.movedImported], ["no-clear-difference", true, 0.3 * n]);
  }
  const same = sameTrades(50, false);
  assert.deepEqual([same.verdict, same.withheld, same.movedImported], ["no-clear-difference", undefined, 0]);
  assert.equal(sameTrades(50, false, 2).verdict, "better", "uden flyttede SL gives dommen stadig");
  assert.equal(sameTrades(50, true, -5).verdict, "worse", "fejlen trækker ikke mod dårligere");
  assert.deepEqual([sameTrades(20, true).verdict, sameTrades(20, true).withheld], ["too-few", undefined]);
});

test("rapport: kun lukkede handler, åbne tælles, og noterne taler ikke om CSV-filen", () => {
  const [a, b] = currentReport([acct("a"), acct("b")], [row(), row({ status: "open", pnl_usd: null, r_mult: null, closed_at: null, exit_px: null }), row({ stop_px: 1.101 })], []);
  assert.deepEqual([a.trades.length, a.openCount, a.summary.n, a.summary.nWithR, a.phase, a.acctSize, a.balance], [2, 1, 2, 1, "Verification", 10000, 10000]);
  assert.ok(a.summary.notes.length && a.summary.notes.every((n) => !/fil/i.test(n)));
  assert.deepEqual([b.trades.length, b.openCount, b.summary.n, b.summary.from, b.diff.expR], [0, 0, 0, null, null]);
  assert.doesNotThrow(() => JSON.stringify([a, b]));
});

/** To brugere i samme database. listTrades svarer med vilje for bredt. */
const DB = { null: ["own"], u1: ["u1a", "u1b"], u2: ["u2a"], u3: [] } as Record<string, string[]>;
const ROWS = Object.values(DB).flat().map((a) => row({ account_id: a, id: `trade-${a}` }));
const source = (asked: string[][] = []): CurrentSource => ({
  listAccounts: async (uid) => DB[String(uid)].map((i) => acct(i)),
  listTrades: async (ids) => (asked.push(ids), ROWS),
});

test("en bruger ser kun sine egne konti og handler", async () => {
  for (const uid of [null, "u1", "u2"]) {
    const asked: string[][] = [];
    const cur = await currentTrading(uid, [], source(asked));
    const own = DB[String(uid)];
    assert.deepEqual(cur!.accounts.map((a) => a.id), own);
    assert.deepEqual(asked, own.map((i) => [i]), "der spørges kun om egne konti");
    for (const a of cur!.accounts) assert.ok(a.trades.length && a.trades.every((t: AnalyzedTrade) => t.id === `trade-${a.id}`));
    for (const other of Object.values(DB).flat().filter((i) => !own.includes(i))) assert.ok(!JSON.stringify(cur).includes(`"trade-${other}"`));
  }
});

test("ingen konti giver en tom liste, og en databasefejl giver null", async (t) => {
  assert.deepEqual(await currentTrading("u3", [], source()), { accounts: [] });
  t.mock.method(console, "error", () => {});
  const down = async () => { throw new Error("database nede"); };
  assert.equal(await currentTrading(null, [], { ...source(), listAccounts: down }), null);
  assert.equal(await currentTrading(null, [], { ...source(), listTrades: down }), null);
});

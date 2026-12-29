import assert from "node:assert/strict";
import { test } from "node:test";
import * as script from "../scripts/mt5-journal.mjs";
import { LIVE_SYMBOLS } from "../src/lib/config";

// Scriptet er ren JavaScript uden typer og kører direkte på Mac'en
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { applyOps, liveQuotes, PAIRS, parseExport, parseLogOpens, plan, signalDate, tradeId } = script as any;

const LOGIN = 1234567;
const sec = (s: string) => Date.parse(s) / 1000;
const pos = { id: 900, symbol: "GBPAUD", side: 1, lots: 0.03, entry: 1.955, sl: 1.93001, tp: 2.1, riskUsd: 48.1, openedAt: sec("2026-12-23T23:00:09Z"), magic: 20261208 };
const closed = { ...pos, exit: 1.93, closedAt: sec("2026-12-24T10:00:00Z"), pnlUsd: -51.2, reason: "sl" };
const exp = (o: object = {}) => ({ at: sec("2026-12-24T10:01:00Z"), balance: 9949.3, positions: [], closed: [], ...o });
const KNOWN = { 900: tradeId(LOGIN, 900) };
const base = { logOpens: [], trades: [], known: {}, login: LOGIN, accountId: "acc", since: sec("2026-12-17") };
const rowOf = (o: object = {}) => ({ id: tradeId(LOGIN, 900), symbol: "GBPAUD", side: 1, lots: "0.03", entry_px: 1.955, risk_usd: "48.1", status: "open", opened_at: "2026-12-23T23:00:09+00:00", ...o });
const kinds = (ops: { kind: string }[]) => ops.map((o) => o.kind);

const TLOG = [
  "PL\t0\t00:00:09.669\tTrades\t'1234567': market buy 0.03 GBPAUD sl: 1.93001 tp: 2.10000",
  "NQ\t0\t00:00:09.711\tTrades\t'1234567': market buy 0.03 GBPAUD sl: 1.93001 tp: 2.10000 placed for execution",
  "PS\t0\t00:00:09.855\tTrades\t'1234567': deal #181 buy 0.03 GBPAUD at 1.95500 done (based on order #900)",
].join("\r\n");
const EALOG = "2026.12.24 01:00:09  FTMO-QS BUY GBPAUD lots 0.03 entry 1.95500 SL 1.93001 TP 2.10000 risk $48.1 [AUTO]\r\n";

test("par-listen er den samme som terminalens", () => {
  assert.deepEqual([...PAIRS].sort(), LIVE_SYMBOLS.map((s) => s.sym).sort());
});

test("log: EA'ens åbning læses med rigtig kurs, stop og risiko", () => {
  const [p, ...rest] = parseLogOpens(TLOG, EALOG, "20261224", LOGIN);
  assert.equal(rest.length, 0);
  assert.deepEqual({ ...p, openedAt: 0 }, { id: 900, symbol: "GBPAUD", side: 1, lots: 0.03, entry: 1.955, sl: 1.93001, riskUsd: 48.1, openedAt: 0, magic: 20261208 });
  assert.equal(p.openedAt, new Date(2026, 11, 24, 0, 0, 9).getTime() / 1000);
});

test("log: lukninger, andre konti og handler uden EA-linje tælles ikke som åbninger", () => {
  const close = TLOG.replaceAll("market buy 0.03 GBPAUD sl: 1.93001 tp: 2.10000", "market buy 0.03 GBPAUD, close #800 sell 0.03 GBPAUD 1.95000");
  assert.deepEqual(parseLogOpens(close, EALOG, "20261224", LOGIN), []);
  assert.deepEqual(parseLogOpens(TLOG, EALOG, "20261224", 7654321), []);
  assert.deepEqual(parseLogOpens(TLOG, EALOG.replace("[AUTO]", "[SIGNAL_ONLY]"), "20261224", LOGIN), []);
  assert.deepEqual(parseLogOpens(TLOG, "", "20261224", LOGIN), []);
});

test("signaldagen er den sidst lukkede New York-dag", () => {
  assert.equal(signalDate(pos.openedAt), "2026-12-23");
  assert.equal(signalDate(sec("2026-12-02T05:43:17Z")), "2026-12-01");
  assert.equal(signalDate(sec("2026-12-20T23:30:00Z")), "2026-12-18"); // søndag aften i New York
  assert.equal(signalDate(sec("2026-07-01T21:30:00Z")), "2026-07-01"); // sommertid
});

test("eksport: forkert konto eller halv fil afvises, og ugyldige rækker springes over", () => {
  const e = { v: 1, login: LOGIN, at: 1, balance: 2, positions: [pos, { ...pos, lots: "x" }], closed: [closed, { ...closed, exit: null }] };
  const p = parseExport(JSON.stringify(e), LOGIN);
  assert.equal(p.positions.length, 1);
  assert.equal(p.closed.length, 1);
  assert.equal(parseExport(JSON.stringify(e), 1), null);
  assert.equal(parseExport(JSON.stringify(e).slice(0, 80), LOGIN), null);
});

test("ny position registreres én gang, også når begge kilder har den", () => {
  const ops = plan({ ...base, exp: exp({ positions: [pos] }), logOpens: [pos] });
  assert.deepEqual(kinds(ops), ["insert"]);
  assert.equal(ops[0].row.signal_date, "2026-12-23");
  assert.equal(ops[0].row.risk_usd, 48.1);
  assert.deepEqual(plan({ ...base, exp: exp({ positions: [pos] }), trades: [rowOf()], known: KNOWN }), []);
});

test("gamle handler, ukendte symboler og åbne uden stop kommer ikke ind", () => {
  const positions = [{ ...pos, id: 1, openedAt: sec("2026-12-01") }, { ...pos, id: 2, symbol: "US500" }, { ...pos, id: 3, sl: 0 }];
  assert.deepEqual(plan({ ...base, exp: exp({ positions }) }), []);
});

test("en position, der blot mangler i eksporten, lukkes ikke", () => {
  assert.deepEqual(plan({ ...base, exp: exp(), trades: [rowOf()], known: KNOWN }), []);
});

test("lukning får MT5's resultat, og åbnet og lukket imellem to kørsler giver begge trin", () => {
  const ops = plan({ ...base, exp: exp({ closed: [closed] }), trades: [rowOf()], known: KNOWN });
  assert.deepEqual(kinds(ops), ["close"]);
  assert.equal(ops[0].patch.pnl_usd, -51.2);
  assert.equal(ops[0].patch.exit_reason, "Stop-loss");
  assert.ok(Math.abs(ops[0].patch.r_mult + 51.2 / 48.1) < 1e-9);
  assert.deepEqual(kinds(plan({ ...base, exp: exp({ closed: [closed] }), logOpens: [pos] })), ["insert", "close"]);
  assert.deepEqual(plan({ ...base, exp: exp({ closed: [closed] }), trades: [rowOf({ status: "closed" })], known: KNOWN, done: { 900: true } }), []);
});

test("en handel, brugeren selv har skrevet ind, genbruges; en slettet kommer ikke igen", () => {
  const mine = rowOf({ id: "mine", entry_px: 1.9551, opened_at: "2026-12-24T06:00:00+00:00" });
  const ops = plan({ ...base, exp: exp({ positions: [pos] }), trades: [mine] });
  assert.deepEqual(ops, [{ kind: "link", pos: 900, id: "mine" }]);
  assert.deepEqual(plan({ ...base, exp: exp({ positions: [pos] }), known: { 900: "slettet" } }), []);
  assert.equal(plan({ ...base, exp: exp({ closed: [closed] }), trades: [mine], known: { 900: "mine" } })[0].id, "mine");
});

function fakeDb(raced = false) {
  const calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const db = async (method: string, path: string, body: Record<string, unknown>) => {
    calls.push({ method, path, body });
    if (method === "GET") return [{ settings: { balance: 10000.5, capPct: 0.03, kCush: 0.67 }, updated_at: "2026-12-01T12:00:00.000+00:00" }];
    return method === "PATCH" && path.startsWith("accounts") && !raced ? [{}] : [];
  };
  return { calls, db };
}
const quiet = { save: () => {}, log: () => {}, accountId: "acc" };

test("balancen følger MT5 ved lukning, og risikoindstillingerne røres ikke", async () => {
  const e = exp({ closed: [closed] });
  const state: Record<string, unknown> = { known: {} };
  const { calls, db } = fakeDb();
  await applyOps({ ...quiet, ops: plan({ ...base, exp: e, trades: [rowOf()], known: KNOWN }), exp: e, state, db });
  assert.deepEqual(calls.map((c) => c.method), ["PATCH", "GET", "PATCH", "POST"]);
  assert.match(calls[0].path, /status=eq\.open/);
  assert.deepEqual(calls[2].body.settings, { balance: 9949.3, capPct: 0.03, kCush: 0.67 });
  assert.equal(calls[3].body.reason, "GBPAUD long lukket");
  assert.equal(state.balanceDue, undefined);
});

test("balancen venter, når eksporten er for gammel, eller kontoen blev gemt imens", async () => {
  for (const [at, raced] of [[closed.closedAt, false], [closed.closedAt + 60, true]] as const) {
    const e = exp({ closed: [closed], at });
    const state: Record<string, unknown> = { known: {} };
    const { calls, db } = fakeDb(raced);
    await applyOps({ ...quiet, ops: plan({ ...base, exp: e, trades: [rowOf()], known: KNOWN }), exp: e, state, db });
    assert.ok(state.balanceDue);
    assert.equal(calls.some((c) => c.path === "balance_history"), false);
  }
});

test("ukendt risiko hentes fra loggen, ellers venter handlen", () => {
  const e = exp({ positions: [{ ...pos, riskUsd: null }] });
  assert.deepEqual(plan({ ...base, exp: e }), []);
  assert.equal(plan({ ...base, exp: e, logOpens: [pos] })[0].row.risk_usd, 48.1);
});

test("en række fra et afbrudt job huskes, så en sletning bagefter respekteres", () => {
  assert.deepEqual(kinds(plan({ ...base, exp: exp({ positions: [pos] }), trades: [rowOf()] })), ["link"]);
});

test("har brugeren selv lukket, røres resultatet ikke, men balancen rettes én gang", async () => {
  const e = exp({ closed: [closed] });
  const trades = [rowOf({ status: "closed" })];
  const state: Record<string, unknown> = { known: { ...KNOWN } };
  const { calls, db } = fakeDb();
  await applyOps({ ...quiet, ops: plan({ ...base, exp: e, trades, known: KNOWN }), exp: e, state, db });
  assert.equal(calls.some((c) => c.path.startsWith("trades")), false);
  assert.equal(calls.some((c) => c.path === "balance_history"), true);
  assert.deepEqual(plan({ ...base, exp: e, trades, known: KNOWN, done: state.done }), []);
});

test("to lukninger på én gang: balancen venter på den seneste", async () => {
  const late = { ...closed, id: 901, openedAt: pos.openedAt - 60, closedAt: closed.closedAt + 600 };
  const e = exp({ closed: [closed, late], at: closed.closedAt + 60 });
  const state: Record<string, unknown> = { known: {} };
  const { db } = fakeDb();
  await applyOps({ ...quiet, ops: plan({ ...base, exp: e }), exp: e, state, db });
  assert.equal((state.balanceDue as { after: number }).after, late.closedAt);
});

test("kurs og gevinst følger journalens række, og en gammel fil uden dem giver intet", () => {
  const file = (live?: unknown) => JSON.stringify({ v: 1, login: LOGIN, ...exp({ positions: [pos] }), live });
  const e = parseExport(file([{ id: 900, px: 1.9629, pnlUsd: -0.66 }, { id: 901, px: 0, pnlUsd: 1 }]), LOGIN);
  assert.deepEqual(liveQuotes(e, {}, LOGIN), { at: e.at * 1000, rows: [{ id: tradeId(LOGIN, 900), px: 1.9629, pnl: -0.66 }] });
  assert.equal(liveQuotes(e, { 900: "egen" }, LOGIN).rows[0].id, "egen");
  assert.equal(liveQuotes(parseExport(file(), LOGIN), {}, LOGIN), null);
});

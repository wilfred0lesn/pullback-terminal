import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ACCOUNT, type AccountSettings } from "../src/lib/config";
import { journalNews, journalStamp } from "../src/lib/journalStamp";
import type { Account, TradeRow } from "../src/lib/store";

const acc = (id: string, p: Partial<Account> = {}): Account => ({ id, name: `Konto ${id}`, settings: { ...DEFAULT_ACCOUNT }, created_at: "2026-12-01T00:00:00Z", ...p });
const trade = (id: string, p: Partial<TradeRow> = {}): TradeRow => ({
  id,
  account_id: "a",
  symbol: "EURUSD",
  side: 1,
  lots: 0.1,
  entry_px: 1.1,
  stop_px: 1.09,
  risk_usd: 100,
  signal_date: "2026-12-22",
  opened_at: "2026-12-23T07:00:00Z",
  status: "open",
  exit_px: null,
  closed_at: null,
  pnl_usd: null,
  r_mult: null,
  exit_reason: null,
  note: null,
  ...p,
});
const A = [acc("a"), acc("b")];
const T = [trade("1"), trade("2", { symbol: "CADJPY" })];
const base = journalStamp(A, T);

test("stemplet er ens uanset rækkefølge, nøgler og talformat", () => {
  assert.equal(journalStamp(structuredClone(A), structuredClone(T)), base);
  assert.equal(journalStamp([...A].reverse(), [...T].reverse()), base);
  const flipped = Object.fromEntries(Object.entries(DEFAULT_ACCOUNT).reverse()) as unknown as AccountSettings;
  assert.equal(journalStamp([acc("a", { settings: flipped }), A[1]], T), base);
  const text = { ...DEFAULT_ACCOUNT, balance: DEFAULT_ACCOUNT.balance.toFixed(2) } as unknown as AccountSettings;
  const textTrade = trade("1", { lots: "0.10" as unknown as number, entry_px: "1.10000" as unknown as number });
  assert.equal(journalStamp([acc("a", { settings: text }), A[1]], [textTrade, T[1]]), base);
});

test("stemplet skifter ved ny, lukket, rettet og slettet handel og ved ændret konto", () => {
  const settings = { ...DEFAULT_ACCOUNT, balance: DEFAULT_ACCOUNT.balance + 0.01 };
  const all = [
    base,
    journalStamp(A, [...T, trade("3")]),
    journalStamp(A, [T[0]]),
    journalStamp(A, []),
    journalStamp(A, [trade("1", { status: "closed", exit_px: 1.12, closed_at: "2026-12-24T07:00:00Z", pnl_usd: 200, r_mult: 2 }), T[1]]),
    journalStamp(A, [trade("1", { stop_px: 1.0901 }), T[1]]),
    journalStamp(A, [trade("1", { side: -1 }), T[1]]),
    journalStamp(A, [trade("1", { note: "1.0" }), T[1]]),
    journalStamp(A, [trade("1", { note: "1" }), T[1]]),
    journalStamp([acc("a", { name: "Ny" }), A[1]], T),
    journalStamp([acc("a", { settings }), A[1]], T),
    journalStamp([A[0]], T),
  ];
  assert.equal(new Set(all).size, all.length);
});

test("beskeden nævner kun parret ved præcis én ny åben handel", () => {
  const generic = "Journalen er opdateret";
  assert.equal(journalNews(T, [...T, trade("3", { symbol: "GBPUSD" })]), "GBPUSD registreret i journalen");
  assert.equal(journalNews(T, [...T, trade("3"), trade("4")]), generic);
  assert.equal(journalNews(T, [...T, trade("3", { status: "closed" })]), generic);
  assert.equal(journalNews(T, [trade("1", { status: "closed" }), T[1], trade("3")]), generic);
  assert.equal(journalNews(T, T), generic);
});

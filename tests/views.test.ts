import assert from "node:assert/strict";
import { test } from "node:test";
import { accountCols, pairLines, tightest, type AccountCol } from "../src/lib/compare";
import { derive } from "../src/lib/derive";
import { DEFAULT_ACCOUNT } from "../src/lib/config";
import { FUNCTIONS } from "../src/lib/functions";
import type { Snapshot } from "../src/lib/snapshot";
import type { DashboardV1 } from "../src/lib/dashboard-types";
import { chance } from "../src/lib/format";
import { closeTimeMs, sessionClock } from "../src/lib/time";
import { linkable, PAGES, parseView, viewOf } from "../src/lib/views";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const sym = (name: string, d: string[], c: number[]) => ({ sym: name, chart: { d, c } }) as unknown as Snapshot["syms"][number];
const snap = (syms: Snapshot["syms"], corr = { syms: [] as string[], m: [] as number[][] }) => ({ syms, corr }) as unknown as Snapshot;

test("ukendt visning falder tilbage til overblik, og ukendte paneler findes i alt", () => {
  assert.equal(parseView("marked"), "marked");
  for (const bad of ["<script>", undefined, ["marked"], ""]) assert.equal(parseView(bad), "overblik");
  assert.equal(viewOf("sec-bt"), "analyse");
  assert.equal(viewOf("sec-findes-ikke"), "alt");
});

test("en adresse kan aldrig åbne noget, der ændrer kontoen eller logger ud", () => {
  for (const code of ["BAL", "NY", "SET", "FASE", "OPDATER", "LOGUD", "ALRT", "", "bal"]) assert.equal(linkable(code), false, code);
  const open = FUNCTIONS.filter((f) => linkable(f.code)).map((f) => f.code);
  assert.ok(open.includes("PORT") && open.length >= 12);
});

test("menuens sider har hver sin adresse", () => {
  assert.equal(new Set(PAGES.map((p) => p.href)).size, PAGES.length);
});

test("par sammenlignes på fælles dage og starter i 0", () => {
  const s = snap([sym("A", ["1", "2", "3", "4"], [100, 110, 99, 120]), sym("B", ["1", "3", "4"], [2, 1, 3])], { syms: ["A", "B"], m: [[1, 0.4], [0.4, 1]] });
  const { days, lines } = pairLines(s, ["A", "B", "FINDES IKKE"], 60);
  assert.deepEqual(days, ["1", "3", "4"]);
  assert.deepEqual(lines.map((l) => l.v.map((x) => Math.round(x))), [[0, -1, 20], [0, -50, 50]]);
  assert.equal(lines[1].dip, -50);
  assert.equal(lines[0].corr, null);
  assert.equal(lines[1].corr, 0.4);
  assert.deepEqual(pairLines(s, ["A"], 1).days, ["3", "4"]);
  assert.deepEqual(pairLines(s, [], 60), { days: [], lines: [] });
});

test("kontoen med mindst plads findes i forhold til sin egen ramme", () => {
  const c = (id: string, floorShare: number) => ({ id, floorShare }) as AccountCol;
  assert.equal(tightest([c("a", 0.5), c("b", 0.2)]), "b");
  assert.equal(tightest([c("a", 0.5), c("b", 0.5)]), null);
  assert.equal(tightest([c("a", 0.1)]), null);
});

test("uden serverens tal vises ingen chance eller plads i dag, og et nået mål er 100 %", () => {
  const settings = { ...DEFAULT_ACCOUNT, balance: 10600, acctSize: 10000, targetPct: 5, maxLossPct: 10 };
  const empty = { syms: [], corr: { syms: [], m: [] }, params: { regimeThr: 0.3 }, portfolio: { all: {} } } as unknown as Snapshot;
  const [col] = accountCols([{ a: { id: "1", name: "Test", settings } as never, d: derive(empty, settings, []) }], null, NOW);
  assert.equal(col.pass, null);
  assert.equal(col.dayRoom, null);
  assert.equal(col.toGoal, 1);
  assert.equal(col.need, 0);
  assert.equal(col.floorRoom, 1600);
  assert.equal(col.todo, null);
  // Et åbent tab gør pladsen mindre; en åben gevinst gør den ikke større
  const d = derive(empty, settings, []);
  const room = (floating: number) => accountCols([{ a: { id: "1", name: "Test", settings } as never, d: { ...d, floating } }], null, NOW)[0].floorRoom;
  assert.equal(room(-800), 800);
  assert.equal(room(300), 1600);
  // Plads i dag: kun med serverens tal for samme FTMO-dag og balance, og aldrig mere end pladsen til gulvet
  const day = (limits: object, now = NOW, balance = settings.balance) => {
    const dash = { accounts: { state: "ok", data: [{ id: "1", limits: { state: "ok", data: { currentValueUsd: 10600, dailyLossRoomUsd: 800, dayStartAt: closeTimeMs(sessionClock(NOW).lastClosed), includesFloating: false, ...limits } }, pass: { state: "error" } }] } } as unknown as DashboardV1;
    return accountCols([{ a: { id: "1", name: "Test", settings: { ...settings, balance } } as never, d }], dash, now)[0].dayRoom;
  };
  assert.equal(day({}), 800);
  assert.equal(day({}, NOW + 24 * 3600000), null, "gårsdagens tal må ikke vises efter dagsskiftet");
  assert.equal(day({}, NOW, 10500), null);
  assert.equal(day({ dailyLossRoomUsd: 5000 }), 1600);
});

test("en simuleret chance vises aldrig som helt sikker", () => {
  assert.deepEqual([0.996, 0.004, 0.99, 0.04, 1, 0].map(chance), [">99%", "<1%", "99%", "4%", "100%", "0%"]);
});

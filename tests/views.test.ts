import assert from "node:assert/strict";
import { test } from "node:test";
import { accountCols, pairLines, tightest, type AccountCol } from "../src/lib/compare";
import { derive, type AccountView } from "../src/lib/derive";
import { DEFAULT_ACCOUNT } from "../src/lib/config";
import { FUNCTIONS } from "../src/lib/functions";
import type { Snapshot } from "../src/lib/snapshot";
import type { DashboardV1, LossLimits } from "../src/lib/dashboard-types";
import { ago, chance, day, dayYear, lots, pct, px, rMult, short, signedUsd, sizeLabel, stamp, usd } from "../src/lib/format";
import { closeTimeMs, sessionClock } from "../src/lib/time";
import { allBroken, broken, notices } from "../src/components/terminal/model";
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
  const dayCol = (limits: object, now = NOW, balance = settings.balance, floating = 0) => {
    const dash = { accounts: { state: "ok", data: [{ id: "1", limits: { state: "ok", data: { currentValueUsd: 10600, dailyLossRoomUsd: 800, dayStartAt: closeTimeMs(sessionClock(NOW).lastClosed), includesFloating: false, ...limits } }, pass: { state: "error" } }] } } as unknown as DashboardV1;
    return accountCols([{ a: { id: "1", name: "Test", settings: { ...settings, balance } } as never, d: { ...d, floating } }], dash, now)[0];
  };
  const day = (...x: Parameters<typeof dayCol>) => dayCol(...x).dayRoom;
  assert.equal(day({}), 800);
  assert.equal(day({}, NOW + 24 * 3600000), null, "gårsdagens tal må ikke vises efter dagsskiftet");
  assert.equal(day({}, NOW, 10500), null);
  assert.equal(day({ dailyLossRoomUsd: 5000 }), 1600);
  // Er begge grænser brudt, kan de to stadig kendes fra hinanden
  const both = dayCol({ dailyLossRoomUsd: -50, currentValueUsd: 8900 }, NOW, 8900);
  assert.deepEqual([both.floorRoom, both.dayRoom, both.dayOnly], [-100, -100, -50]);
  assert.equal(dayCol({}, NOW, settings.balance, -900).dayOnly, -100, "åbne tab tæller med i dagens plads");
  assert.equal(dayCol({}, NOW, 10500).dayOnly, null);
});

test("en simuleret chance vises aldrig som helt sikker", () => {
  assert.deepEqual([0.996, 0.004, 0.99, 0.04, 1, 0].map(chance), [">99%", "<1%", "99%", "4%", "100%", "0%"]);
});

test("tal og datoer skrives på engelsk", () => {
  assert.deepEqual([px(0.71728, 5), px(1547.25, 2), px(-1.5, 1), px(null, 5)], ["0.71728", "1547.25", "−1.5", "–"], "en kurs har intet tegn mellem tusinder");
  assert.deepEqual([usd(1545, 0), usd(-1234567.891), signedUsd(12), signedUsd(-0.001)], ["$1,545", "−$1,234,567.89", "+$12.00", "+$0.00"]);
  assert.deepEqual([pct(-0.83, 2), pct(-0.001), rMult(0.17), lots(1.1)], ["−0.83%", "0%", "+0.17 R", "1.10"]);
  assert.deepEqual([2, 1.5, 2.25, 100, 0, 1200].map(short), ["2", "1.5", "2.25", "100", "0", "1,200"]);
  assert.deepEqual([sizeLabel(10000), sizeLabel(12500)], ["10k", "12.5k"]);
  assert.deepEqual([day("2026-12-28"), day("2026-12-28", false), dayYear("2026-05-01")], ["Mon 28 Dec", "28 Dec", "1 May 2026"]);
  assert.equal(stamp(Date.UTC(2026, 11, 28, 23, 30)), "29 Dec 00:30", "dansk tid, også når datoen skifter");
  assert.equal(ago(0, 7200_000), "2h");
});

test("brudte grænser: begge nævnes, når begge er brudt", () => {
  const lim = (today: number, total: number) => ({ dailyLossRoomUsd: today, maxLossRoomUsd: total }) as LossLimits;
  const col = { id: "a", floorRoom: 100 } as AccountCol;
  assert.deepEqual(allBroken(lim(50, 50), col), []);
  assert.deepEqual(allBroken(lim(0, 50), col), ["Today"]);
  assert.deepEqual(allBroken(lim(-1, -5), col), ["In total", "Today"]);
  assert.equal(broken(lim(-1, -5), col), "In total");
  assert.deepEqual(allBroken(null, { ...col, floorRoom: 0 }), ["In total"]);

  const say = (l: LossLimits) =>
    notices({
      views: [{ a: { id: "a", name: "FTMO 10k" }, d: { open: [], budget: { cushion: 1, need: 1 }, slotsUsed: 0 } } as unknown as AccountView],
      cols: [col],
      dash: { accounts: { state: "ok", data: [{ id: "a", limits: { state: "ok", data: l } }] } } as unknown as DashboardV1,
      missing: false,
      refreshing: false,
      missingText: "",
      sysErr: null,
      mt5: null,
      win: { rollover: false, preClose: false, closeDk: "23:00", reopenDk: "00:05" },
      busy: false,
      funded: () => false,
    })[0]?.text;
  assert.equal(say(lim(-1, -5)), "FTMO 10k: no room left today or in total. Do not open new trades.");
  assert.equal(say(lim(-1, 5)), "FTMO 10k: no room left today. Do not open new trades.");
  assert.equal(say(lim(5, 0)), "FTMO 10k: no room left in total. Do not open new trades.");
  assert.equal(say(lim(5, 5)), undefined);
});

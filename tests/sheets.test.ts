import assert from "node:assert/strict";
import { test } from "node:test";
import { FUNCTIONS, parseCommand } from "../src/lib/functions";
import { DANISH_NAMES, PAGES, VIEWS } from "../src/lib/views";
import { FN_PAGE, MENU, pairByNo, pairNo, sheetByName, sheetCommand, sheetOf, SHEETS, sheetSuggest } from "../src/lib/sheets";

test("menuen fylder præcis hele bredden, og hvert blad har sin egen tast", () => {
  const last = MENU[MENU.length - 1];
  assert.ok(Math.abs(last.left + last.width - 100) < 1e-9);
  MENU.slice(1).forEach((m, i) => assert.ok(Math.abs(m.left - MENU[i].left - MENU[i].width) < 1e-9));
  assert.deepEqual(SHEETS.map((s) => s.key), ["1", "2", "3", "4", "5"]);
});

test("Marked er sit eget blad, og de små sider hører under Mere", () => {
  assert.equal(sheetOf("fx", "marked"), "marked");
  assert.equal(sheetOf("fx", "analyse"), "terminal");
  assert.equal(sheetOf("kant"), "kant");
  assert.equal(sheetOf("lab"), "mere");
});

test("parrenes numre passer begge veje", () => {
  for (let n = 1; n <= 20; n++) assert.equal(pairNo(pairByNo(String(n)) as string), n);
  assert.ok(!pairByNo("0") && !pairByNo("21"));
});

test("fælles kommandoer: blad, side, par og handling. Ukendt tekst giver null", () => {
  const go = (raw: string) => {
    const c = sheetCommand(raw);
    return c && "go" in c ? c.go : null;
  };
  assert.equal(go("crypto"), "/crypto");
  assert.equal(go("lab"), "/lab");
  assert.match(go("gbpusd") ?? "", /GBPUSD/);
  assert.match(go("2") ?? "", /GBPUSD/);
  assert.deepEqual(sheetCommand("opdater"), { act: "refresh" });
  assert.deepEqual(sheetCommand("logud"), { act: "logout" });
  assert.equal(sheetCommand("xyzq"), null);
});

test("engelske navne åbner siden, og de gamle danske navne virker stadig", () => {
  const go = (raw: string) => (sheetCommand(raw) as { go?: string } | null)?.go;
  for (const p of PAGES) assert.equal(go(`${p.name} sheet`), sheetByName(p.name), p.name);
  for (const [name, href] of DANISH_NAMES) assert.equal(sheetByName(name), href, name);
  // Et helt navn åbner altid det, menuen viser, også når ordet er en kode. Terminal: først parseCommand, så sheetByName
  for (const [name, href] of [...VIEWS.map(([id, n]) => [n, `/?v=${id}`]), ...PAGES.filter((p) => p.id !== "fx").map((p) => [p.name, p.href])]) {
    assert.equal(go(name.toLowerCase()), href, name);
    const { fn } = parseCommand(name, []);
    assert.equal(fn ? FN_PAGE[fn.code] : sheetByName(name), href, `${name} på Terminal`);
  }
  // Koderne når stadig de andre
  assert.equal(go("btst"), "/?fn=BTST");
  assert.equal(go("eurusd trades"), "/?fn=BTST&par=EURUSD");
  assert.equal(go("screener"), "/aktier?v=screen");
  assert.equal(go("lot"), "/?fn=LOT");
  for (const f of FUNCTIONS) assert.equal(parseCommand(f.name, []).fn?.code ?? null, f.name === "Lot Calculator" ? null : f.code, f.name);
  assert.equal(go("market"), "/?v=marked");
  assert.equal(go("marked"), "/?v=marked");
  assert.equal(go("compare"), "/?v=sammenlign");
  assert.equal(go("my edge"), "/kant");
  assert.equal(go("min kant"), "/kant");
  assert.equal(go("lot calculator"), "/beregner");
  assert.equal(go("lotberegner"), "/beregner");
});

test("et forslag til et blad åbner bladet, også når navnet er en kode for noget andet", () => {
  for (const [typed, href] of [["trad", "/?v=handler"], ["stoc", "/aktier"], ["lot c", "/beregner"], ["over", "/?v=overblik"], ["time", "/tid"]]) {
    const s = sheetSuggest(typed)[0];
    assert.deepEqual(sheetCommand(s.run), { go: href }, `${typed} → ${s.run}`);
    // Terminal spørger først parseCommand og så sheetByName
    if (s.run.endsWith(" sheet")) assert.deepEqual([parseCommand(s.run, []).fn, sheetByName(s.run)], [null, href]);
  }
});

test("alle danske koder virker sammen med de engelske, og intet ord betyder to ting", () => {
  const words = FUNCTIONS.flatMap((f) => [f.code as string, ...f.alias]);
  assert.equal(new Set(words).size, words.length);
  for (const [da, en] of [["KALENDER", "CALENDAR"], ["OPDATER", "UPDATE"], ["LOGUD", "LOGOUT"], ["NYKONTO", "NEWACCOUNT"], ["INDSTIL", "SETTINGS"], ["FORBRUG", "USAGE"], ["HJÆLP", "HELP"], ["BEREGNER", "CALCULATOR"], ["TIDSMASKINE", "TIMEMACHINE"], ["RESULTAT", "RESULT"]])
    assert.equal(parseCommand(da, []).fn?.code, parseCommand(en, []).fn?.code, da);
});

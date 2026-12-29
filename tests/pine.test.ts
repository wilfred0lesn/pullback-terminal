import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { COST_PIPS, DEFAULT_ACCOUNT, DEFAULT_PARAMS, LIVE_SYMBOLS, REALISM, type AccountSettings, type EngineParams } from "../src/lib/config";
import { PINE_LOGIC_VERSION, pineVersion, scannerScript, strategyScript, type PineInput } from "../src/lib/pine";

const input = (o: { params?: Partial<EngineParams>; account?: Partial<AccountSettings>; rest?: Partial<PineInput> } = {}): PineInput => ({
  params: { ...DEFAULT_PARAMS, ...o.params },
  account: { ...DEFAULT_ACCOUNT, ...o.account },
  accountName: "Testkonto",
  symbols: LIVE_SYMBOLS,
  costPips: COST_PIPS,
  swapPipsPerNight: REALISM.swapPipsPerNight,
  stopSlipPips: REALISM.stopSlipPips,
  generatedAt: "2026-01-02T03:04:05.000Z",
  ...o.rest,
});

const count = (s: string, part: string) => s.split(part).length - 1;
const has = (s: string, part: string) => assert.ok(s.includes(part), `mangler: ${part}`);
const hasNot = (s: string, part: string) => assert.ok(!s.includes(part), `burde ikke stå der: ${part}`);

/** Standardværdien i `navn = input.float(værdi, …)` / input.int / input.bool */
function inputDefault(script: string, name: string): string {
  const m = script.match(new RegExp(`^${name}\\s*= input\\.\\w+\\(([^,]+),`, "m"));
  assert.ok(m, `intet input: ${name}`);
  return m[1];
}

/** Rækkerne i f_costOf() og navnet på standardinputtet */
function costTable(script: string): { rows: Record<string, number>; fallback: string } {
  const m = script.match(/f_costOf\(string \w+\) =>\n {4}switch .*\n((?: {8}"\w+" => [\d.]+\n)*) {8}=> (\w+)\n/);
  assert.ok(m, "ingen f_costOf");
  return { rows: Object.fromEntries([...m[1].matchAll(/"(\w+)" => ([\d.]+)/g)].map((x) => [x[1], Number(x[2])])), fallback: m[2] };
}

test("Pine: logikversionen er 2.6 og står i begge scripts", () => {
  assert.equal(PINE_LOGIC_VERSION, "2.6");
  const i = input();
  assert.match(pineVersion(i), /^v2\.6-[0-9a-z]{1,5}$/);
  // Toppen og tabellen
  assert.equal(count(strategyScript(i), pineVersion(i)), 2);
  assert.equal(count(scannerScript(i), pineVersion(i)), 2);
});

test("Pine: ingen uopløste skabelonværdier, og linjeskift i beskeder er bogstavelige \\n", () => {
  for (const maxOpen of [1, 2]) {
    for (const make of [strategyScript, scannerScript]) {
      const s = make(input({ account: { maxOpen, targetPct: 0 } }));
      for (const bad of ["undefined", "NaN", "${", "[object", "`"]) hasNot(s, bad);
      has(s, "\\n");
      // Et ægte linjeskift inde i en streng giver et ulige antal anførselstegn på linjen
      for (const line of s.split("\n")) assert.equal(count(line, '"') % 2, 0, line);
    }
  }
});

test("Pine: strategi og scanner har samme omkostninger som inputtet", () => {
  const strat = costTable(strategyScript(input()));
  const scan = costTable(scannerScript(input()));
  const want = Object.fromEntries(LIVE_SYMBOLS.map((s) => [s.sym, COST_PIPS[s.sym]]));
  assert.deepEqual(strat.rows, want);
  assert.deepEqual(scan.rows, want);
  assert.equal(strat.fallback, "costIn");
  assert.equal(scan.fallback, "costPips");
});

test("Pine: andre omkostninger, swap, slippage og par slår igennem i begge scripts", () => {
  const symbols = LIVE_SYMBOLS.slice(0, 3);
  const [a, b, c] = symbols.map((s) => s.sym);
  const i = input({ rest: { symbols, costPips: { [a]: 2.3, [b]: 3 }, swapPipsPerNight: 0.7, stopSlipPips: 1.1 } });
  for (const s of [strategyScript(i), scannerScript(i)]) {
    // Et par uden kendt omkostning får samme tal som inputtet for ukendte par
    const { rows, fallback } = costTable(s);
    assert.deepEqual(rows, { [a]: 2.3, [b]: 3, [c]: Number(inputDefault(s, fallback)) });
    assert.equal(inputDefault(s, "swapPips"), "0.7");
    assert.equal(inputDefault(s, "slipPips"), "1.1");
  }
  const scan = scannerScript(i);
  has(scan, 'f_cell(0, 4, "ALLE SIGNALER"');
  has(scan, "f_cell(3, 4, \"ikke 1 åben ad gangen\"");
});

test("Pine: begge scripts stopper på andet end Daily, og scanneren kræver et valutapar", () => {
  const guard = /if not \(timeframe\.isdaily and timeframe\.multiplier == 1\)\n {4}runtime\.error\("/;
  assert.match(strategyScript(input()), guard);
  assert.match(scannerScript(input()), guard);
  assert.match(scannerScript(input()), /if syminfo\.type != "forex"\n {4}runtime\.error\("/);
});

test("Pine: stop-out meldes i alert og tabel", () => {
  const strat = strategyScript(input());
  assert.match(strat, /if sigStopped\n {4}aMsg := aMsg \+ "■ STOP ramt på model-/);
  has(strat, 'sigStopped ? "■ STOP ramt (model)"');
  const scan = scannerScript(input());
  has(scan, "[sig + 10 * stc, pos, stp,");
  assert.match(scan, /if stc != 0\n {8}out := "■ STOP ramt på model-/);
  has(scan, 'stc != 0 ? "■ STOP ramt"');
  // Både alerten og tabellen skal afkode signalet
  assert.equal(count(scan, "int(math.round(sgRaw / 10.0))"), 2);
});

test("Pine: både entry- og exit-alerten advarer om rollover-timen", () => {
  assert.equal(count(strategyScript(input()), "Handl ikke i rollover-timen (17–18 New York)."), 2);
  assert.equal(count(scannerScript(input()), "Handl ikke i rollover-timen (17–18 New York)."), 1);
});

test("Pine: entry-baren har kun stop; PASS-limit sættes fra fyldprisen bagefter", () => {
  const s = strategyScript(input());
  const entry = s.slice(s.indexOf("if canEnter and longSig"), s.indexOf("// ─── Live-sizing"));
  has(entry, 'strategy.exit("XL", "L", stop = stopLvl, comment_loss = "Stop")');
  has(entry, 'strategy.exit("XS", "S", stop = stopLvl, comment_loss = "Stop")');
  hasNot(entry, "limit =");
  has(s, "float tpLim  = tpPx > 0 ? tpPx : na");
  assert.equal(count(s, "limit = tpLim"), 2);
});

test("Pine: teksterne passer til maks 1 og maks 2 åbne handler", () => {
  const scan1 = scannerScript(input({ account: { maxOpen: 1 } }));
  has(scan1, "Tag højst ÉN ny handel (maks 1 åben, én pr. valuta i samme retning)");
  has(scan1, "ikke 1 åben ad gangen");
  hasNot(scan1, "Hvert lot-tal bruger hele budgettet alene");
  hasNot(strategyScript(input({ account: { maxOpen: 1 } })), 'R (uden andre åbne handler)"');

  const scan2 = scannerScript(input({ account: { maxOpen: 2 } }));
  has(scan2, "Hav højst 2 åbne handler i alt (én pr. valuta i samme retning)");
  has(scan2, "uden loftet på 2 åbne");
  has(scan2, "Hvert lot-tal bruger hele budgettet alene: tag én ad gangen");
  for (const wrong of ["ÉN ny handel", "maks 1 åben", "1 åben ad gangen"]) hasNot(scan2, wrong);
  // Med flere pladser gælder tabsgrænsen kun handlen alene: står i både alert og dashboard
  assert.equal(count(strategyScript(input({ account: { maxOpen: 2 } })), 'R (uden andre åbne handler)"'), 2);
});

test("Pine: signal- og risikoinputs følger modellen og kontoen", () => {
  const params = { lb1: 21, lb2: 61, lb3: 121, volLen: 62, regimeThr: 0.35, meanLen: 11, zIn: 1.75, atrLen: 19, stopAtr: 2.25, exitLen: 8, maxBars: 12 };
  const account = { balance: 25123.45, acctSize: 25000, maxLossPct: 8, dayLossPct: 4, safetyUsd: 38, kCush: 0.4, capPct: 0.015, lotUnits: 1000, lotStep: 0.1 };
  const want: Record<string, number> = { ...params, ...account, kCush: 40, capPct: 1.5 };
  const names: Record<string, string> = { balance: "liveBal", lotUnits: "fxLotUnits" };
  for (const make of [strategyScript, scannerScript]) {
    const s = make(input({ params, account }));
    for (const [k, v] of Object.entries(want)) assert.equal(Number(inputDefault(s, names[k] ?? k)), v, k);
    assert.equal(inputDefault(make(input({ account: { stressCap: true } })), "useStress"), "true");
    assert.equal(inputDefault(make(input({ account: { stressCap: false } })), "useStress"), "false");
  }
  const s = strategyScript(input({ account: { targetPct: 5, tpBufUsd: 13 } }));
  assert.equal(inputDefault(s, "targetPct"), "5.0");
  assert.equal(inputDefault(s, "tpBufUsd"), "13.0");
});

test("Pine: signalerne kigger ikke frem, vender rigtigt, og alle par er med i alert og tabel", () => {
  const strat = strategyScript(input());
  const scan = scannerScript(input());
  // Trenden er altid forrige lukkede bars værdi; kun strategiens forskudte opslag må bruge lookahead_on
  has(strat, "    float s   = (s1 + s2 + s3) / 3.0\n    s[1]\n");
  assert.equal(count(strat, "barmerge.lookahead_on"), 1);
  has(strat, "f_regime(lb1, lb2, lb3, volLen), lookahead = barmerge.lookahead_on)");
  has(scan, "float reg  = sc[1]\n");
  hasNot(scan, "lookahead");
  has(strat, "longSig  = upTrend and not na(z) and z < -zIn\n");
  has(strat, "shortSig = dnTrend and not na(z) and z > zIn\n");
  has(scan, "lS   = up and not na(zz) and zz < -zIn\n");
  has(scan, "sS   = dn and not na(zz) and zz > zIn\n");
  LIVE_SYMBOLS.forEach((_, n) => {
    const k = n + 1;
    assert.equal(count(scan, `f_msg(sym${k}, sg${k}, st${k}, c${k}, u${k})`), 1);
    assert.equal(count(scan, `    f_row(${k}, sym${k}, sg${k}[k], ps${k}[k], st${k}[k],`), 1);
  });
});

/**
 * Fingeraftryk af hele teksten for ét fast input. Fanger ændringer i den Pine-kode, inputtet giver (sizing, stop, swap,
 * alerts …), men viser ikke, at koden kan kompileres. Er ændringen med vilje: læs diffen af scriptene, hæv
 * PINE_LOGIC_VERSION, hvis logikken er ændret, og ret så tallene her.
 */
test("Pine: hele scriptteksten er uændret for et fast input", () => {
  const i = input({
    params: { lb1: 20, lb2: 60, lb3: 120, volLen: 60, regimeThr: 0.3, meanLen: 10, zIn: 1.5, atrLen: 20, stopAtr: 2, exitLen: 7, maxBars: 10 },
    account: { balance: 10000, acctSize: 10000, targetPct: 5, maxLossPct: 10, dayLossPct: 5, safetyUsd: 15, tpBufUsd: 5, kCush: 0.25, capPct: 0.022, lotUnits: 100000, lotStep: 0.01, maxOpen: 1, phase: "Verification", stressCap: true },
    rest: {
      symbols: ["EURUSD", "USDJPY", "EURGBP"].map((sym) => ({ sym, base: sym.slice(0, 3), quote: sym.slice(3), pip: sym.endsWith("JPY") ? 0.01 : 0.0001, digits: 5, td: "" })),
      costPips: { EURUSD: 0.5, USDJPY: 0.6 },
      swapPipsPerNight: 0.5,
      stopSlipPips: 0.5,
    },
  });
  const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
  assert.deepEqual({ strategi: sha(strategyScript(i)), scanner: sha(scannerScript(i)) }, { strategi: "793b7b5d6930dd4d", scanner: "034b4293c26f7134" });
});

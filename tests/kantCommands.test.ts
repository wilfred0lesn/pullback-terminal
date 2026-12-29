import assert from "node:assert/strict";
import { test } from "node:test";
import { parseKantCmd, suggestKant } from "../src/components/personal/commands";
import { parseStockCmd, suggestStock } from "../src/components/stocks/commands";
import { FUNCTIONS } from "../src/lib/functions";

test("My Edge: koder, aliaser og <GO>", () => {
  assert.deepEqual(parseKantCmd("pass"), { code: "PASS" });
  assert.deepEqual(parseKantCmd("import <GO>"), { code: "IMPORT" });
  assert.deepEqual(parseKantCmd("trades"), { code: "TRADES" });
  assert.deepEqual(parseKantCmd("compare"), { code: "COMPARE" });
  assert.deepEqual(parseKantCmd("stocks"), { code: "STOCKS" });
  // De gamle danske koder virker stadig
  assert.deepEqual(parseKantCmd("handler"), { code: "TRADES" });
  assert.deepEqual(parseKantCmd("slet"), { code: "DELETE" });
  assert.deepEqual(parseKantCmd("hjælp"), { code: "HELP" });
  assert.deepEqual(parseKantCmd("sammenlign <GO>"), { code: "COMPARE" });
  assert.deepEqual(parseKantCmd("vs"), { code: "COMPARE" });
  assert.deepEqual(parseKantCmd("model"), { code: "MODEL" });
  assert.deepEqual(parseKantCmd("fx"), { code: "TERMINAL" });
  assert.deepEqual(parseKantCmd("xyz"), { unknown: "XYZ" });
  assert.equal(parseKantCmd("   "), null);
  assert.equal(suggestKant("tr")[0]?.run, "TRADES");
});

test("KANT virker fra FX-terminalen og aktiesiden", () => {
  assert.ok(FUNCTIONS.some((f) => f.code === "KANT"));
  assert.deepEqual(parseStockCmd("KANT", () => false), { kind: "kant" });
  assert.deepEqual(parseStockCmd("EDGE", () => false), { kind: "kant" });
});

test("Stocks: forslag på danske og engelske ord", () => {
  assert.equal(suggestStock("varme", [])[0]?.run, "IMAP");
  assert.equal(suggestStock("heat", [])[0]?.run, "IMAP");
});

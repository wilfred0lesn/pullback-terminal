import assert from "node:assert/strict";
import { test } from "node:test";
import { parseKantCmd, suggestKant } from "../src/components/personal/commands";
import { parseStockCmd } from "../src/components/stocks/commands";
import { FUNCTIONS } from "../src/lib/functions";

test("MIN KANT: koder, aliaser og <GO>", () => {
  assert.deepEqual(parseKantCmd("pass"), { code: "PASS" });
  assert.deepEqual(parseKantCmd("import <GO>"), { code: "IMPORT" });
  assert.deepEqual(parseKantCmd("trades"), { code: "HANDLER" });
  assert.deepEqual(parseKantCmd("sammenlign <GO>"), { code: "SAMMENLIGN" });
  assert.deepEqual(parseKantCmd("vs"), { code: "SAMMENLIGN" });
  assert.deepEqual(parseKantCmd("model"), { code: "MODEL" });
  assert.deepEqual(parseKantCmd("fx"), { code: "FX" });
  assert.deepEqual(parseKantCmd("xyz"), { unknown: "XYZ" });
  assert.equal(parseKantCmd("   "), null);
  assert.equal(suggestKant("ha")[0]?.run, "HANDLER");
});

test("KANT virker fra FX-terminalen og aktiesiden", () => {
  assert.ok(FUNCTIONS.some((f) => f.code === "KANT"));
  assert.deepEqual(parseStockCmd("KANT", () => false), { kind: "kant" });
});

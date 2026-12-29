import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMoney, parseNumber } from "../src/components/calc/parse";

test("beløb: grupper på præcis tre cifre er tusinder", () => {
  for (const s of ["10.000", "10,000", "$10,000", "10 000", "10000"]) assert.equal(parseMoney(s), 10000, s);
  assert.equal(parseMoney("1,234,567"), 1234567);
  assert.equal(parseMoney("1.234.567"), 1234567);
  assert.equal(parseMoney("1,234.50"), 1234.5);
  assert.equal(parseMoney("1.234,50"), 1234.5);
});

test("beløb: decimaler er stadig decimaler", () => {
  assert.equal(parseMoney("50,25"), 50.25);
  assert.equal(parseMoney("50.25"), 50.25);
  assert.equal(parseMoney("10000.5"), 10000.5);
  assert.equal(parseMoney("0.500"), 0.5);
  assert.equal(parseMoney("0"), 0);
  assert.equal(parseMoney("-1,500"), -1500);
});

test("kurs og pips: ét skilletegn er altid decimaltegnet", () => {
  assert.equal(parseNumber("1,07048"), 1.07048);
  assert.equal(parseNumber("1.07048"), 1.07048);
  assert.equal(parseNumber("154,320"), 154.32);
  assert.equal(parseNumber("154.320"), 154.32);
  assert.equal(parseNumber("30,5"), 30.5);
  assert.equal(parseNumber(".5"), 0.5);
});

test("skæv tekst bliver aldrig gættet", () => {
  for (const s of ["", " ", "abc", "1.2.3", "1,00.5", "12,34,567", "1e5", "--1"]) {
    assert.ok(Number.isNaN(parseMoney(s)), s);
    assert.ok(Number.isNaN(parseNumber(s)), s);
  }
});

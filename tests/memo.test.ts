// Backend-værn: kort cache med single-flight (src/lib/equity/memo.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemo } from "../src/lib/equity/memo";
import { sourceRebased } from "../src/lib/equity/schedule";

function clock(start = 0) {
  let t = start;
  return { now: () => t, add: (ms: number) => (t += ms) };
}

test("memo: genbruger svar inden for ttl og henter igen efter udløb", async () => {
  const c = clock();
  const m = createMemo(10, c.now);
  let calls = 0;
  const fn = async () => ++calls;
  assert.equal(await m.get("k", 1000, fn), 1);
  c.add(999);
  assert.equal(await m.get("k", 1000, fn), 1);
  c.add(2);
  assert.equal(await m.get("k", 1000, fn), 2);
  assert.equal(calls, 2);
});

test("memo: samtidige ens forespørgsler deler ét kald (single-flight)", async () => {
  const m = createMemo();
  let calls = 0;
  let release!: (v: number) => void;
  const fn = () => {
    calls++;
    return new Promise<number>((r) => (release = r));
  };
  const all = Promise.all([m.get("k", 1000, fn), m.get("k", 1000, fn), m.get("k", 1000, fn)]);
  release(7);
  assert.deepEqual(await all, [7, 7, 7]);
  assert.equal(calls, 1);
});

test("memo: fejl caches ikke, næste kald prøver igen", async () => {
  const m = createMemo();
  let calls = 0;
  const bad = async () => {
    calls++;
    throw new Error("db nede");
  };
  await assert.rejects(m.get("k", 1000, bad), /db nede/);
  await assert.rejects(m.get("k", 1000, bad), /db nede/);
  assert.equal(calls, 2);
  assert.equal(await m.get("k", 1000, async () => "ok"), "ok");
});

test("memo: de ældste nøgler smides ud ved loftet", async () => {
  const m = createMemo(3);
  for (const k of ["a", "b", "c", "d"]) await m.get(k, 1000, async () => k);
  assert.equal(m.size(), 3);
  let refetched = false;
  await m.get("a", 1000, async () => ((refetched = true), "a2"));
  assert.ok(refetched, "a var smidt ud");
  let hitD = true;
  await m.get("d", 1000, async () => ((hitD = false), "d2"));
  assert.ok(hitD, "d (nyest) var stadig i cachen");
});

test("memo: set (skriv igennem) erstatter værdien, også over et igangværende kald", async () => {
  const m = createMemo();
  let release!: (v: string[]) => void;
  const slow = m.get("fav", 10_000, () => new Promise<string[]>((r) => (release = r)));
  m.set("fav", ["AAPL", "MSFT"]);
  release(["GAMMEL"]);
  assert.deepEqual(await slow, ["GAMMEL"]);
  // Det gamle svar må ikke overskrive skrivningen
  assert.deepEqual(await m.get("fav", 10_000, async () => ["HENTET"]), ["AAPL", "MSFT"]);
  m.delete("fav");
  assert.deepEqual(await m.get("fav", 10_000, async () => ["HENTET"]), ["HENTET"]);
});

test("sourceRebased: slår ud ved split, ikke ved udbytte eller enkeltrettelser", () => {
  const s = ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"].map((d, i) => ({ d, c: 100 + i }));
  assert.equal(sourceRebased(s, s), false);
  assert.equal(sourceRebased(s, s.map((b) => ({ ...b, c: b.c / 10 }))), true);
  assert.equal(sourceRebased(s, s.map((b) => ({ ...b, c: b.c * 0.996 }))), false);
  assert.equal(sourceRebased(s, s.map((b, i) => ({ ...b, c: i === 3 ? b.c * 1.05 : b.c }))), false);
  assert.equal(sourceRebased(s, [{ d: "2026-11-16", c: 10 }]), false);
});

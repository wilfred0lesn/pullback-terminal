// LAB-kilde (src/lib/lab/source.ts): snapshots-række vs. bundtet fil, fallback og cache. Ingen database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LAB_MOCK, LAB_MOCK_ASOF } from "../src/components/lab/mock";
import { canonJson, createLabSource, pickLab } from "../src/lib/lab/source";
import { labResponse } from "../src/lib/lab/status";
import { surfaceResponse } from "../src/lib/lab/surface";

const fileRaw = { asOf: "2026-11-20", candidates: LAB_MOCK };
const fileBody = labResponse(fileRaw);
const newer = { asOf: "2026-11-26", candidates: LAB_MOCK.slice(0, 1) };

test("pickLab: gyldig, nyere række bruges", () => {
  const r = pickLab(fileBody, { payload: newer }, labResponse);
  assert.equal(r.source, "db");
  assert.deepEqual(r.body, labResponse(newer));
});

test("pickLab: manglende række eller tom payload → filen", () => {
  for (const row of [null, undefined, { payload: null }, { payload: undefined }]) {
    const r = pickLab(fileBody, row, labResponse);
    assert.equal(r.source, "file");
    assert.equal(r.body, fileBody);
  }
});

test("pickLab: ugyldig række (forkert form, en dårlig kandidat, manglende asOf) → filen", () => {
  const bads = [
    "x",
    { asOf: "2026-11-26", candidates: "nej" },
    { asOf: "2026-11-26", candidates: [...LAB_MOCK, { id: 3 }] },
    { asOf: null, candidates: LAB_MOCK },
    { asOf: "i morgen", candidates: LAB_MOCK },
    LAB_MOCK, // bar liste: ingen asOf
  ];
  for (const payload of bads) assert.equal(pickLab(fileBody, { payload }, labResponse).source, "file", JSON.stringify(payload).slice(0, 80));
});

test("pickLab: ældre række end filen → filen vinder; samme asOf → rækken", () => {
  assert.equal(pickLab(fileBody, { payload: { ...newer, asOf: "2026-11-19" } }, labResponse).source, "file");
  assert.equal(pickLab(fileBody, { payload: { ...newer, asOf: "2026-11-20" } }, labResponse).source, "db");
  // Dato mod tidsstempel samme dag
  assert.equal(pickLab(fileBody, { payload: { ...newer, asOf: "2026-11-20T06:00:00Z" } }, labResponse).source, "db");
  assert.equal(pickLab(labResponse({ ...fileRaw, asOf: "2026-11-20T06:00:00Z" }), { payload: { ...newer, asOf: "2026-11-20" } }, labResponse).source, "file");
});

test("pickLab: filen er en pladsholder (asOf null) → enhver gyldig række vinder", () => {
  const placeholder = labResponse({ asOf: null, candidates: [] });
  assert.equal(pickLab(placeholder, { payload: { ...newer, asOf: "2001-01-01" } }, labResponse).source, "db");
});

test("pickLab: overflade — dimensionsfejl i rækken → filen", () => {
  const file = surfaceResponse({ asOf: "2026-11-20", months: ["2026-01"], streams: [{ id: "a", family: "C", label: "A" }], sharpe12: [[1]] });
  const good = { asOf: "2026-11-26", months: ["2026-01", "2026-02"], streams: [{ id: "a", family: "C", label: "A" }], sharpe12: [[1, 2]] };
  assert.equal(pickLab(file, { payload: good }, surfaceResponse).source, "db");
  assert.equal(pickLab(file, { payload: { ...good, sharpe12: [[1]] } }, surfaceResponse).source, "file");
  assert.equal(pickLab(file, { payload: { ...good, sharpe12: [] } }, surfaceResponse).source, "file");
});

function clock(start = 0) {
  let t = start;
  return { now: () => t, add: (ms: number) => (t += ms) };
}

test("createLabSource: rækken caches i TTL, derefter læses igen", async () => {
  const c = clock();
  let calls = 0;
  let payload: unknown = newer;
  const src = createLabSource({ file: fileRaw, validate: labResponse, fetchRow: async () => (calls++, { payload }), ttlMs: 1000, now: c.now });
  assert.equal((await src.get()).source, "db");
  payload = { ...newer, asOf: "2026-11-27" };
  c.add(999);
  assert.equal((await src.get()).body.asOf, "2026-11-26", "stadig cachet");
  assert.equal(calls, 1);
  c.add(1);
  assert.equal((await src.get()).body.asOf, "2026-11-27");
  assert.equal(calls, 2);
});

test("createLabSource: samtidige kald deler ét databasekald", async () => {
  let calls = 0;
  const src = createLabSource({ file: fileRaw, validate: labResponse, fetchRow: () => (calls++, new Promise((r) => setTimeout(() => r({ payload: newer }), 5))) });
  const all = await Promise.all([src.get(), src.get(), src.get()]);
  assert.equal(calls, 1);
  assert.ok(all.every((r) => r.source === "db"));
});

test("createLabSource: databasefejl → filen, kort fejl-TTL, derefter nyt forsøg", async () => {
  const c = clock();
  let fail = true;
  const errors: unknown[] = [];
  const src = createLabSource({
    file: fileRaw,
    validate: labResponse,
    fetchRow: async () => {
      if (fail) throw new Error("netværk");
      return { payload: newer };
    },
    ttlMs: 10_000,
    errorTtlMs: 100,
    now: c.now,
    onError: (e) => errors.push(e),
  });
  const r = await src.get();
  assert.equal(r.source, "file");
  assert.deepEqual(r.body, fileBody);
  assert.equal(errors.length, 1);
  fail = false;
  c.add(99);
  assert.equal((await src.get()).source, "file", "fejlen caches kort");
  c.add(1);
  assert.equal((await src.get()).source, "db");
});

test("createLabSource: ingen database (fetchRow → null) giver filen uændret", async () => {
  const src = createLabSource({ file: { asOf: LAB_MOCK_ASOF, candidates: LAB_MOCK }, validate: labResponse, fetchRow: async () => null });
  const r = await src.get();
  assert.equal(r.source, "file");
  assert.deepEqual(r.body, labResponse({ asOf: LAB_MOCK_ASOF, candidates: LAB_MOCK }));
});

test("canonJson: nøglerækkefølge (som Postgres jsonb ændrer) er ligegyldig, indhold og arrayrækkefølge er ikke", () => {
  const a = { asOf: "2026-11-26", candidates: [{ id: "x", rule: { b: 1, a: [2, { d: 4, c: 3 }] } }] };
  const b = { candidates: [{ rule: { a: [2, { c: 3, d: 4 }], b: 1 }, id: "x" }], asOf: "2026-11-26" };
  assert.notEqual(JSON.stringify(a), JSON.stringify(b));
  assert.equal(canonJson(a), canonJson(b));
  assert.notEqual(canonJson({ v: [1, 2] }), canonJson({ v: [2, 1] }), "arrays bevarer rækkefølgen");
  assert.notEqual(canonJson({ v: 1 }), canonJson({ v: "1" }));
  assert.equal(canonJson(null), "null");
});

test("lab-publish read-back: en række med omrokerede nøgler vælges og matcher filen", () => {
  // Som jsonb: samme indhold, nøglerne i omvendt rækkefølge på alle niveauer
  const reverse = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(reverse) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).reverse().map(([k, v]) => [k, reverse(v)])) : x;
  for (const [raw, validate] of [
    [{ asOf: "2026-11-26", candidates: LAB_MOCK }, labResponse],
    [{ asOf: "2026-11-26", window: "12m rolling", months: ["2026-01", "2026-02"], streams: [{ id: "a", family: "C", label: "A" }], sharpe12: [[1, null]] }, surfaceResponse],
  ] as const) {
    const v = (validate as (r: unknown) => { asOf: string | null })(raw);
    const picked = pickLab(v, { payload: reverse(raw) }, validate as (r: unknown) => { asOf: string | null });
    assert.equal(picked.source, "db");
    assert.equal(canonJson(picked.body), canonJson(v));
  }
});

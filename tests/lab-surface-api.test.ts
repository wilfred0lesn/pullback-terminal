// GET /api/lab/surface: validering af research/lab-surface.json (form + dimensioner) + den bundtede fil + loftet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createLabSource } from "../src/lib/lab/source";
import { SURFACE_MAX_STREAMS, surfaceResponse } from "../src/lib/lab/surface";
import { limits } from "../src/lib/rateLimit";

const months = ["2025-11", "2025-12", "2026-01"];
const streams = [
  { id: "c1", family: "C", label: "C1 basis" },
  { id: "x1", family: "X", label: "X1 variant" },
];
const good = { asOf: "2026-11-18", months, streams, sharpe12: [[0.4, null, -0.2], [1.1, 0.9, 0.7]] };
const EMPTY = { ok: true, asOf: null, months: [], streams: [], sharpe12: [] };

test("surface: manglende fil og pladsholder giver tomme lister uden bad", () => {
  assert.deepEqual(surfaceResponse(undefined), EMPTY);
  assert.deepEqual(surfaceResponse(null), EMPTY);
  assert.deepEqual(surfaceResponse({ asOf: null, months: [], streams: [], sharpe12: [] }), EMPTY);
});

test("surface: gyldig fil sendes uændret", () => {
  const r = surfaceResponse(good);
  assert.deepEqual(r, { ok: true, ...good });
  assert.equal("bad" in r, false);
});

test("surface: forkert form på øverste niveau giver tomme lister og bad 1", () => {
  for (const raw of ["x", 3, [], { months, streams }, { months: "2026-01", streams, sharpe12: [] }, { months, streams: {}, sharpe12: [] }]) {
    assert.deepEqual(surfaceResponse(raw), { ...EMPTY, bad: 1 }, JSON.stringify(raw));
  }
});

test("surface: dimensionsfejl (antal rækker ≠ antal strømme) afviser hele filen", () => {
  assert.deepEqual(surfaceResponse({ ...good, sharpe12: [good.sharpe12[0]] }), { ...EMPTY, bad: 1 });
  assert.deepEqual(surfaceResponse({ ...good, sharpe12: [...good.sharpe12, [1, 2, 3]] }), { ...EMPTY, bad: 1 });
});

test("surface: ugyldige, usorterede eller dublerede måneder afviser hele filen", () => {
  for (const m of [["2026-13", "2026-01", "2026-02"], ["2026-01", "2025-12", "2026-02"], ["2026-01", "2026-01", "2026-02"], ["2026-1", "2026-02", "2026-03"]]) {
    assert.deepEqual(surfaceResponse({ ...good, months: m }), { ...EMPTY, bad: 1 }, m.join(","));
  }
});

test("surface: en række med forkert længde eller ikke-tal fjernes sammen med sin strøm", () => {
  for (const badRow of [[1, 2], [1, 2, 3, 4], [1, "2", 3], [1, NaN, 3], [1, Infinity, 3], "1,2,3", null]) {
    const r = surfaceResponse({ ...good, sharpe12: [good.sharpe12[0], badRow] });
    assert.deepEqual(r.streams, [streams[0]], JSON.stringify(badRow));
    assert.deepEqual(r.sharpe12, [good.sharpe12[0]]);
    assert.equal(r.bad, 1);
    // Dimensionerne passer stadig efter filtrering
    assert.equal(r.sharpe12.length, r.streams.length);
    assert.ok(r.sharpe12.every((row) => row.length === r.months.length));
  }
});

test("surface: ugyldige eller dublerede strømme fjernes og tælles", () => {
  const r = surfaceResponse({
    ...good,
    streams: [streams[0], { id: "", family: "X", label: "tom id" }, { id: "c1", family: "C", label: "dublet" }, { id: "y", family: "Y", label: "x".repeat(500) }],
    sharpe12: [good.sharpe12[0], good.sharpe12[1], good.sharpe12[1], good.sharpe12[1]],
  });
  assert.deepEqual(r.streams, [streams[0]]);
  assert.equal(r.bad, 3);
});

test("surface: ugyldig asOf bliver null", () => {
  assert.equal(surfaceResponse({ ...good, asOf: "i morgen" }).asOf, null);
  assert.equal(surfaceResponse({ ...good, asOf: 2026 }).asOf, null);
});

test("surface: for mange strømme afviser hele filen", () => {
  const n = SURFACE_MAX_STREAMS + 1;
  const raw = { asOf: null, months: ["2026-01"], streams: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, family: "F", label: `S${i}` })), sharpe12: Array.from({ length: n }, () => [0]) };
  assert.deepEqual(surfaceResponse(raw), { ...EMPTY, bad: 1 });
});

test("surface: den bundtede research/lab-surface.json kan læses og har ingen fejl", () => {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "research", "lab-surface.json"), "utf8")) as unknown;
  const r = surfaceResponse(raw);
  assert.equal(r.ok, true);
  assert.equal(r.bad ?? 0, 0, "lab-surface.json følger ikke formen {asOf, months, streams, sharpe12}");
});

test("surface: eget loft, 20 i træk pr. uid, uafhængigt af /api/lab", () => {
  const key = `surface-test-${Date.now()}`;
  for (let i = 0; i < 20; i++) assert.equal(limits.labSurface.take(key).ok, true);
  const r = limits.labSurface.take(key);
  assert.equal(r.ok, false);
  assert.ok(r.retryAfter >= 1);
  assert.equal(limits.lab.take(key).ok, true);
});

// Kilde: snapshots-rækken "lab_surface" mod den bundtede fil (src/lib/lab/source.ts)
test("surface-kilde: række vs. bundtet lab-surface.json — gyldig/ugyldig/manglende/ældre", async () => {
  const fileRaw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "research", "lab-surface.json"), "utf8")) as unknown;
  const fileBody = surfaceResponse(fileRaw);
  const viaRow = async (row: { payload: unknown } | null) => (await createLabSource({ file: fileRaw, validate: surfaceResponse, fetchRow: async () => row }).get()).source;
  assert.equal(await viaRow({ payload: { ...good, asOf: "2099-01-01" } }), "db");
  assert.equal(await viaRow({ payload: { ...good, asOf: "2099-01-01", sharpe12: [good.sharpe12[0]] } }), "file");
  assert.equal(await viaRow({ payload: { ...good, asOf: "2099-01-01", sharpe12: [good.sharpe12[0], [1, "2", 3]] } }), "file");
  assert.equal(await viaRow(null), "file");
  if (fileBody.asOf) assert.equal(await viaRow({ payload: { ...good, asOf: "2000-01-01" } }), "file");
});

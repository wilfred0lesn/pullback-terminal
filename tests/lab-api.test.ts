// GET /api/lab: validering af research/lab-status.json (ren logik) + den bundtede fil + loftet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { LAB_MOCK, LAB_MOCK_ASOF } from "../src/components/lab/mock";
import { createLabSource } from "../src/lib/lab/source";
import { labResponse } from "../src/lib/lab/status";
import { limits } from "../src/lib/rateLimit";

test("lab: manglende fil giver tomt 200-svar uden bad", () => {
  assert.deepEqual(labResponse(undefined), { ok: true, asOf: null, candidates: [] });
  assert.deepEqual(labResponse(null), { ok: true, asOf: null, candidates: [] });
});

test("lab: {asOf, candidates} med gyldige kandidater sendes uændret", () => {
  const r = labResponse({ asOf: LAB_MOCK_ASOF, candidates: LAB_MOCK });
  assert.equal(r.ok, true);
  assert.equal(r.asOf, LAB_MOCK_ASOF);
  assert.equal(r.candidates.length, LAB_MOCK.length);
  assert.deepEqual(r.candidates, LAB_MOCK);
  assert.equal("bad" in r, false);
});

test("lab: en bar liste accepteres (asOf = null)", () => {
  const r = labResponse(LAB_MOCK);
  assert.equal(r.asOf, null);
  assert.equal(r.candidates.length, LAB_MOCK.length);
});

test("lab: forkerte kandidater filtreres og tælles i bad (200, ikke 500)", () => {
  const broken = { ...LAB_MOCK[0], status: "måske" };
  const r = labResponse({ asOf: "2026-11-17", candidates: [LAB_MOCK[0], broken, 42, null, "x"] });
  assert.equal(r.candidates.length, 1);
  assert.equal(r.bad, 4);
});

test("lab: forkert form på øverste niveau giver tomt svar med bad 1", () => {
  for (const raw of ["tekst", 7, { asOf: "2026-11-17" }, { candidates: "ikke en liste" }]) {
    assert.deepEqual(labResponse(raw), { ok: true, asOf: null, candidates: [], bad: 1 }, JSON.stringify(raw));
  }
});

test("lab: ugyldig asOf bliver null, gyldige ISO-datoer/tider bevares", () => {
  for (const bad of ["i går", "2026-13-45", 20261117, "<script>", "2026-11-17".padEnd(60, "Z")]) {
    assert.equal(labResponse({ asOf: bad, candidates: [] }).asOf, null, String(bad));
  }
  for (const ok of ["2026-11-17", "2026-11-17T18:05:00Z", "2026-11-17T18:05:00.123+01:00"]) {
    assert.equal(labResponse({ asOf: ok, candidates: [] }).asOf, ok);
  }
});

test("lab: den bundtede research/lab-status.json kan læses og har ingen fejl", () => {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "research", "lab-status.json"), "utf8")) as unknown;
  const r = labResponse(raw);
  assert.equal(r.ok, true);
  assert.equal(r.bad ?? 0, 0, "lab-status.json indeholder kandidater, der ikke følger LAB-kontrakten");
});

test("lab: loftet er 20 i træk pr. bruger og adskilt pr. uid", () => {
  const key = `lab-test-${Date.now()}`;
  for (let i = 0; i < 20; i++) assert.equal(limits.lab.take(key).ok, true);
  const r = limits.lab.take(key);
  assert.equal(r.ok, false);
  assert.ok(r.retryAfter >= 1);
  assert.equal(limits.lab.take(`${key}-anden`).ok, true);
});

// Kilde: snapshots-rækken "lab_status" mod den bundtede fil (src/lib/lab/source.ts)
test("lab-kilde: række vs. bundtet lab-status.json — gyldig/ugyldig/manglende/ældre", async () => {
  const fileRaw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "research", "lab-status.json"), "utf8")) as unknown;
  const fileBody = labResponse(fileRaw);
  const viaRow = async (row: { payload: unknown } | null) => (await createLabSource({ file: fileRaw, validate: labResponse, fetchRow: async () => row }).get()).source;
  // Gyldig og nyere (mock-datoen ligger efter enhver rigtig asOf)
  assert.equal(await viaRow({ payload: { asOf: LAB_MOCK_ASOF, candidates: LAB_MOCK } }), "db");
  // Ugyldig → fallback
  assert.equal(await viaRow({ payload: { asOf: LAB_MOCK_ASOF, candidates: [...LAB_MOCK, { id: "x" }] } }), "file");
  assert.equal(await viaRow({ payload: "ødelagt" }), "file");
  // Manglende → fallback
  assert.equal(await viaRow(null), "file");
  // Ældre end filen → filen vinder
  if (fileBody.asOf) assert.equal(await viaRow({ payload: { asOf: "2000-01-01", candidates: LAB_MOCK } }), "file");
});

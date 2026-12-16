// scripts/lab-check.ts: den præcise id-liste og friskhedskravet før LAB publiceres.
import assert from "node:assert/strict";
import { test } from "node:test";
import { freshProblems, idProblems, LAB_CANDIDATE_IDS, LAB_STREAM_IDS, weekdaysBetween } from "../scripts/lab-check";

test("lab-check: listerne er de 4 kandidater og 24 strømme", () => {
  assert.deepEqual(LAB_CANDIDATE_IDS, ["X1-exit-sma9", "R4-T15", "R4-T21", "R4-T22"]);
  assert.equal(LAB_STREAM_IDS.length, 24);
  assert.deepEqual([LAB_STREAM_IDS[0], LAB_STREAM_IDS[22], LAB_STREAM_IDS[23]], ["T01", "T23", "CTRL"]);
});

test("lab-check: præcis samme id'er kræves; rækkefølgen er ligegyldig", () => {
  const ids = (got: unknown[]) => idProblems("k", got, LAB_CANDIDATE_IDS);
  assert.deepEqual(ids(LAB_CANDIDATE_IDS), []);
  assert.deepEqual(ids([...LAB_CANDIDATE_IDS].reverse()), []);
  assert.equal(ids([]).length, 4, "tom liste");
  assert.deepEqual(ids(LAB_CANDIDATE_IDS.slice(1)), ["k: missing id X1-exit-sma9"]);
  assert.deepEqual(ids([...LAB_CANDIDATE_IDS, "R4-T15"]), ["k: duplicate id R4-T15"]);
  for (const bad of ["R5-T01", "R4-T16", "", "r4-t15", "X1-exit-sma9x", null, 3]) assert.equal(ids([...LAB_CANDIDATE_IDS, bad]).length, 1, String(bad));
  for (const bad of ["T00", "T24", "T1", "ctrl"]) assert.equal(idProblems("s", [...LAB_STREAM_IDS, bad], LAB_STREAM_IDS).length, 1, bad);
});

test("lab-check: hverdage mellem to datoer", () => {
  assert.equal(weekdaysBetween("2026-12-04", "2026-12-04"), 0);
  assert.equal(weekdaysBetween("2026-12-04", "2026-12-03"), 0);
  assert.equal(weekdaysBetween("2026-12-04", "2026-12-07"), 1, "fredag → mandag");
  assert.equal(weekdaysBetween("2026-12-04", "2026-12-11"), 5);
});

test("lab-check: manglende par, par bagud og gamle data", () => {
  const b = (d: string) => [{ d }];
  const ok = { A: b("2026-12-04"), B: b("2026-12-04") };
  assert.deepEqual(freshProblems(ok, ["A", "B"], "2026-12-07"), []);
  assert.deepEqual(freshProblems({ A: b("2026-12-04"), B: [] }, ["A", "B"], "2026-12-07"), ["B: no new bars"]);
  assert.equal(freshProblems({}, ["A", "B"], "2026-12-07").length, 2);
  // 3 hverdage bagud er tilladt, 4 er ikke
  assert.deepEqual(freshProblems({ ...ok, B: b("2026-12-01") }, ["A", "B"], "2026-12-07"), []);
  assert.equal(freshProblems({ ...ok, B: b("2026-11-30") }, ["A", "B"], "2026-12-07").length, 1);
  // 5 hverdage gammelt er tilladt, 6 er ikke
  assert.deepEqual(freshProblems(ok, ["A", "B"], "2026-12-11"), []);
  assert.equal(freshProblems(ok, ["A", "B"], "2026-12-14").length, 1);
});

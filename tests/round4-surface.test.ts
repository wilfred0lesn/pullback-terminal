// Round 4 — shape check of research/lab-surface.json (descriptive export for /lab).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { surfaceResponse } from "../src/lib/lab/surface";

test("lab-surface.json has a valid shape (CTRL row, families F0–F7, no dropped rows)", () => {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "research", "lab-surface.json"), "utf8"));
  const r = surfaceResponse(raw);
  assert.equal(r.bad ?? 0, 0);
  if (!r.streams.length) return; // placeholder before the export
  assert.equal(r.sharpe12.length, r.streams.length);
  for (const row of r.sharpe12) assert.equal(row.length, r.months.length);
  for (let i = 1; i < r.months.length; i++) assert.ok(r.months[i] > r.months[i - 1]);
  assert.ok(r.streams.some((s) => s.id === "CTRL"));
  for (const s of r.streams) assert.match(s.family, /^F[0-7]$/);
  assert.equal(new Set(r.streams.map((s) => s.id)).size, r.streams.length);
});

// Obsidian i hele appen: MT5-linjen viser aldrig tal uden en kilde, og kursretning blandes ikke sammen med P/L.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Mt5Bar } from "../src/components/labui/Mt5";
import { move, tone } from "../src/lib/format";
import { demoHeartbeat } from "../src/lib/labui/mt5";

const NOW = Date.UTC(2026, 11, 18, 12);
const html = (p: Parameters<typeof Mt5Bar>[0]) => renderToStaticMarkup(createElement(Mt5Bar, p));

test("MT5-linjen: uden EA-kilde er den SIGNAL-ONLY med tomme felter og link til cockpittet", () => {
  const h = html({});
  assert.match(h, /aria-label="SIGNAL-ONLY"/);
  assert.match(h, /href="\/lab-ui"/);
  const values = [...h.matchAll(/<span class="v">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.equal(values.length, 7);
  assert.ok(values.every((v) => v === "–"), values.join("|"));
});

test("MT5-linjen: et heartbeat uden ur kan ikke vises som LIVE, og et gammelt er ikke LIVE", () => {
  const hb = demoHeartbeat("live", NOW);
  assert.match(html({ hb }), /aria-label="SIGNAL-ONLY"/);
  assert.match(html({ hb, now: NOW }), /aria-label="LIVE"/);
  assert.match(html({ hb, now: NOW + 3_600_000 }), /aria-label="OFFLINE"/);
});

test("farveroller: kursretning (move) og P/L (tone) har hver sin klasse", () => {
  assert.deepEqual([move(1), move(-1), move(0), move(null)], ["mv-up", "mv-dn", "dim", "dim"]);
  assert.deepEqual([tone(1), tone(-1), tone(0)], ["up", "dn", "dim"]);
});

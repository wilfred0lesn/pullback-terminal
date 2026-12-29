// Marked: rækkefølgen af par, siden af grænsen og afstanden i pips. Ren regning.
import assert from "node:assert/strict";
import { test } from "node:test";
import { markRow, markRows, nearness, ownTrade, relations } from "../src/components/marked/data";
import type { AccountView, OpenPosition } from "../src/lib/derive";
import type { Snapshot, SymSnap } from "../src/lib/snapshot";

const sym = (o: Partial<SymSnap> & { sym: string }) =>
  ({ close: 1.1, pip: 0.0001, atr: 0.01, digits: 5, sig: 0, pos: 0, regime: 0, score: 0, z: 0, longTrig: null, shortTrig: null, live: null, chart: { z: Array.from({ length: 30 }, (_, i) => i / 10) }, ...o }) as unknown as SymSnap;
const own = (symbol: string, status: OpenPosition["status"], side = 1) => ({ t: { symbol, side }, status }) as unknown as OpenPosition;
const view = (...open: OpenPosition[]) => ({ d: { open } }) as unknown as AccountView;

test("afstanden er fra kursen til den side, trenden peger på", () => {
  const up = markRow(sym({ sym: "A", regime: 0.8, score: 0.7, longTrig: 1.09 }), 0.3, null);
  assert.deepEqual([up.kind, up.field, up.limit], ["wait", 1, 1.09]);
  assert.ok(Math.abs(up.pips! - 100) < 1e-6);
  const down = markRow(sym({ sym: "B", regime: -0.8, score: -0.7, shortTrig: 1.12 }), 0.3, null);
  assert.ok(Math.abs(down.pips! - 200) < 1e-6);
  assert.ok(nearness(up) < nearness(down));
  assert.equal(up.path.length, 20);
});

test("kursen nu bruges, når den findes", () => {
  const r = markRow(sym({ sym: "A", score: 0.7, longTrig: 1.09, live: { c: 1.08, z: -2 } as SymSnap["live"] }), 0.3, null);
  assert.ok(r.pips! < 0, "under grænsen: signal, hvis dagen lukker her");
  assert.equal(r.z, -2);
  assert.equal(r.path.at(-1), -2);
});

test("et par i en handel eller uden trend måles ikke", () => {
  assert.equal(markRow(sym({ sym: "A", score: 0.7, longTrig: 1.09, pos: 1 }), 0.3, null).pips, null);
  assert.equal(markRow(sym({ sym: "A", score: 0.1 }), 0.3, null).kind, "none");
  assert.equal(markRow(sym({ sym: "A", score: 0.7, longTrig: null }), 0.3, null).pips, null);
});

test("en handel, der skal lukkes, vinder over signalet og over en, der kører videre", () => {
  const p = ownTrade([view(own("A", "hold")), view(own("A", "exit" as OpenPosition["status"], -1))], "A");
  assert.equal(p?.status, "exit");
  const r = markRow(sym({ sym: "A", sig: 1 }), 0.3, p);
  assert.deepEqual([r.kind, r.side, nearness(r)], ["close", -1, 0]);
  assert.equal(markRow(sym({ sym: "A" }), 0.3, own("A", "hold")).kind, "hold");
});

test("trend ned, ingen trend, trend op, og det nærmeste først", () => {
  const snap = {
    params: { regimeThr: 0.3 },
    syms: [
      sym({ sym: "LANGT", regime: 0.8, score: 0.8, longTrig: 1.0 }),
      sym({ sym: "INGEN" }),
      sym({ sym: "SIGNAL", regime: 0.8, score: 0.8, sig: 1 }),
      sym({ sym: "TÆT", regime: 0.8, score: 0.8, longTrig: 1.09 }),
      sym({ sym: "NED", regime: -0.8, score: -0.8, shortTrig: 1.2 }),
    ],
  } as unknown as Snapshot;
  assert.deepEqual(markRows(snap, []).map((r) => r.s.sym), ["NED", "INGEN", "SIGNAL", "TÆT", "LANGT"]);
});

test("samspil deler parrene i to og udelader parret selv", () => {
  const c = { syms: ["A", "B", "C", "D"], m: [[1, 0.2, -0.5, 0.4], [0.2, 1, 0, 0], [-0.5, 0, 1, 0.9], [0.4, 0, 0.9, 1]] };
  const r = relations(c, "A");
  assert.deepEqual([r.with.map((x) => x.sym), r.against.map((x) => x.sym), r.max], [["D", "B"], ["C"], 0.9]);
  assert.equal(relations(c, "X").with.length, 0);
});

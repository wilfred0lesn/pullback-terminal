// Research-only exit variants (scripts/swarm): parity with the production engine, and hand-checked fills.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rng, runExits, type ExitOpts } from "../scripts/swarm/exits-lib";
import { DEFAULT_PARAMS } from "../src/lib/config";
import { runEngine, type Bar } from "../src/lib/quant/engine";

const P = { ...DEFAULT_PARAMS, swapPipsPerNight: 0.5, stopSlipPips: 0.5, btStart: "2000-01-01" };
const day = (i: number) => new Date(Date.UTC(2015, 0, 5 + Math.floor(i / 5) * 7 + (i % 5))).toISOString().slice(0, 10);
function walk(n: number, seed: number): Bar[] {
  const r = rng(seed);
  let c = 1.1;
  return Array.from({ length: n }, (_, i) => {
    const o = c * (1 + (r() - 0.5) * 0.002);
    const drift = Math.sin(i / 90) * 0.0012;
    c = o * (1 + drift + (r() + r() + r() - 1.5) * 0.009);
    return { d: day(i), o, h: Math.max(o, c) * (1 + r() * 0.003), l: Math.min(o, c) * (1 - r() * 0.003), c };
  });
}

test("exits: uden tilvalg er handlerne identiske med runEngine", () => {
  let n = 0;
  for (let s = 1; s <= 8; s++) {
    const bars = walk(3000, s);
    const a = runEngine("X", bars, 0.0001, P).trades;
    const b = runExits("X", bars, 0.0001, P);
    assert.equal(b.length, a.length);
    a.forEach((t, i) => {
      assert.deepEqual([b[i].entryDate, b[i].exitDate, b[i].reason, b[i].bars, b[i].stop], [t.entryDate, t.exitDate, t.reason, t.bars, t.stop]);
      assert.ok(Math.abs(b[i].r - t.r) < 1e-9);
    });
    n += a.length;
  }
  assert.ok(n > 50, `kun ${n} handler`);
});

/** One real long signal, then hand-written bars in units of R from the entry price. */
function scenario(path: [number, number, number, number][], x: ExitOpts) {
  for (let s = 1; s < 60; s++) {
    const bars = walk(3000, s);
    const t = runExits("X", bars, 0.0001, P).find((q) => q.side > 0 && q.fill > 300);
    if (!t) continue;
    const cut = bars.slice(0, t.fill);
    const ent = cut[t.fill - 1].c;
    path.forEach(([o, h, l, c], k) => cut.push({ d: day(t.fill + k), o: ent + o * t.dist, h: ent + h * t.dist, l: ent + l * t.dist, c: ent + c * t.dist }));
    return runExits("X", cut, 0.0001, P, x).find((q) => q.fill === t.fill);
  }
  throw new Error("intet signal");
}
const flatBar: [number, number, number, number] = [0, 0.1, -0.1, -0.05];

test("take-profit fyldes på limit, og stop går forud i samme bar", () => {
  const tp = scenario([flatBar, [0, 1.6, -0.2, 0.2]], { tpR: 1.5 })!;
  assert.equal(tp.reason, "tp");
  assert.ok(tp.r < 1.5 && tp.r > 1.4);
  const both = scenario([flatBar, [0, 1.6, -1.2, 0.2]], { tpR: 1.5 })!;
  assert.equal(both.reason, "stop");
  assert.ok(both.r < -1);
});

test("delvis lukning + breakeven: halvdelen tages på 1R, resten stoppes i entry", () => {
  const t = scenario([flatBar, [0, 1.1, -0.3, -0.1]], { partial: { atR: 1, frac: 0.5, be: true } })!;
  assert.deepEqual(t.legs.map((l) => [l.kind, l.frac]), [["limit", 0.5], ["stop", 0.5]]);
  assert.ok(t.r > 0.4 && t.r < 0.5);
});

test("trailing stop: først aktiv efter +1R og først fra næste bar", () => {
  const t = scenario([[0, 1.2, -0.5, -0.4], [-0.4, -0.3, -0.9, -0.8]], { trail: { afterR: 1, atrMult: 1 } })!;
  assert.equal(t.reason, "stop");
  assert.equal(t.legs.length, 1);
  assert.ok(t.r > -0.6 && t.r < -0.35, `r = ${t.r}`);
  const none = scenario([[0, 0.9, -0.5, -0.4], [-0.4, -0.3, -0.9, -0.8]], { trail: { afterR: 1, atrMult: 1 } });
  assert.equal(none, undefined); // still open: neither the original stop nor a trail was hit
});

// Syntetiske prøver: npx tsx --test research/trend/backtest.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { byg, DAG, koebHold, koer, OMK, START, vaegte, type Lys } from "./backtest";

const T0 = Date.UTC(2015, 0, 1);
/** Lys ud fra en liste af lukkekurser: åbning = forrige luk, høj/lav = største/mindste af de to. */
const lys = (c: number[]): Lys[] => c.map((x, i) => { const o = i ? c[i - 1] : x; return [T0 + i * DAG, o, Math.max(o, x), Math.min(o, x), x, 1]; });
function rng(s: number) { return () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function tilfaeldig(fro: number, n: number, moenter = 3) {
  const r = rng(fro), z = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), raa: Record<string, Lys[]> = {};
  for (let k = 0; k < moenter; k++) {
    let p = 100; const c: number[] = [];
    for (let i = 0; i < n; i++) { p *= Math.exp(0.04 * z() + 0.002 * Math.sin(i / 150 + k)); c.push(p); }
    raa["M" + k] = lys(c).slice(k * 200).map((b) => { const o = b[1] * Math.exp(0.01 * z()); return [b[0], o, Math.max(b[2], o), Math.min(b[3], o), b[4], 1]; });
  }
  return raa;
}

test("stabil optrend er fuldt investeret, nedtrend holder kontanter", () => {
  const op = Array.from({ length: 800 }, (_, i) => 100 * Math.exp(0.003 * i + 0.0005 * Math.sin(i)));
  const D = byg({ X: lys(op) }), k = koer(D, 0, 800);
  const inv = k.investeret.slice(400, 799);
  assert.ok(Math.min(...inv) > 0.99, "fuldt investeret i optrend: " + Math.min(...inv));
  // køb efterhånden som vinduerne 90, 150, 250 og 360 får historik; aldrig salg før periodens slut
  assert.deepEqual(k.handler.map((h) => [h.dag, h.grund]), [[91, "køb"], [150, "køb"], [250, "køb"], [360, "køb"], [799, "periode slut"]]);
  const ned = Array.from({ length: 800 }, (_, i) => 100 * Math.exp(-0.003 * i + 0.0005 * Math.sin(i)));
  const n = koer(byg({ X: lys(ned) }), 0, 800);
  assert.equal(n.handler.length, 0); assert.equal(n.slut, START); assert.ok(n.investeret.every((x) => x === 0));
});

test("håndregnet handel passer på øren", () => {
  // 400 dage savtak nedad (ingen nye toppe), så 110 (alle 9 vinduer købt), 110, styrt til 50, 50.
  const c = Array.from({ length: 400 }, (_, i) => 100 * Math.exp(-0.002 * i + (i % 2 ? 0.02 : 0)));
  const b = lys([...c, 110, 110, 50, 50]);
  b[401] = [b[401][0], 111, 111, 110, 110, 1]; // åbning 111 på købsdagen
  const D = byg({ X: b }), k = koer(D, 0, 404);
  // uafhængig udsving: 90 log-afkast til og med dag 400
  const x = [...c, 110], r = Array.from({ length: 90 }, (_, j) => Math.log(x[311 + j] / x[310 + j]));
  const m = r.reduce((a, y) => a + y) / 90, sd = Math.sqrt(r.reduce((a, y) => a + (y - m) ** 2, 0) / 89) * Math.sqrt(365);
  const antal = (Math.min(1, 0.25 / sd) * 10000) / 110;
  const slut = 10000 - antal * 111 * 1.003 + antal * 50 * 0.997;
  assert.deepEqual(k.handler.map((h) => [h.dag, h.grund, h.px]), [[401, "køb", 111], [403, "salg", 50]]);
  assert.ok(Math.abs(k.handler[0].antal - antal) < 1e-9);
  assert.equal(Math.round(k.slut * 100), Math.round(slut * 100));
  assert.ok(Math.abs(k.slut - slut) < 1e-6);
  console.log("håndregnet: udsving", sd.toFixed(4), "antal", antal.toFixed(6), "slut", slut.toFixed(2));
});

test("omkostninger trækkes præcist", () => {
  const D = byg(tilfaeldig(11, 2500)), k = koer(D, 0, 2500);
  assert.ok(k.handler.length > 50);
  let kasse = START;
  for (const h of k.handler) {
    assert.ok(Math.abs(h.omk - Math.abs(h.antal * h.px) * OMK) < 1e-9);
    kasse -= h.antal * h.px + h.omk;
  }
  assert.ok(Math.abs(kasse - k.slut) < 1e-6);
  assert.ok(k.kurve.every(Number.isFinite) && k.investeret.every(Number.isFinite), "mønter der starter senere må ikke give NaN");
  assert.ok(Math.abs(k.kurve.at(-1)! - k.slut) < 1e-9);
  const b = koebHold(D, 0, 2500);
  assert.equal(b.handler.length, 1 + 2 + 3); // ny mønt → rebalancering
});

test("fremtiden kan ikke ændre tidligere dage", () => {
  const raa = tilfaeldig(3, 2500), D = byg(raa), k = koer(D, 0, 2500);
  for (const skaar of [900, 1500, 2100]) {
    const kort = Object.fromEntries(Object.entries(raa).map(([n, x]) => [n, x.filter((b) => b[0] < T0 + skaar * DAG)]));
    const K = byg(kort), y = koer(K, 0, skaar);
    for (let k2 = 0; k2 < 3; k2++) assert.deepEqual(Array.from(K.inde[k2]), Array.from(D.inde[k2].subarray(0, skaar)));
    const f = (h: typeof k.handler) => h.filter((x) => x.dag < skaar - 1);
    assert.ok(f(y.handler).length > 10);
    assert.deepEqual(f(y.handler), f(k.handler));
    assert.deepEqual(y.kurve.slice(0, -1), k.kurve.slice(0, skaar - 1));
  }
  // en periode der starter senere, bruger ældre historik men ellers samme regler
  const s = koer(D, 1200, 2500);
  assert.equal(s.kurve[0] !== undefined, true);
});

test("5 % båndet: handel næste åbning hvis og kun hvis afvigelsen er over 5 % eller målet er 0", () => {
  const D = byg(tilfaeldig(5, 3000)), T = 3000, k = koer(D, 0, T);
  const beholdning = D.navn.map(() => new Float64Array(T));
  for (const h of k.handler) for (let i = h.dag; i < T; i++) beholdning[D.navn.indexOf(h.navn)][i] += h.antal;
  let handler = 0, smaa = 0;
  for (let i = 0; i < T - 2; i++) {
    const w = vaegte(D, i), e = k.kurve[i];
    D.navn.forEach((n, j) => {
      const u = beholdning[j][i], afv = Math.abs((w[j] * e) / D.c[j][i] - u) * D.c[j][i] / e;
      const skal = afv > 0.05 || (w[j] === 0 && u > 0), gjorde = k.handler.some((h) => h.navn === n && h.dag === i + 1);
      assert.equal(gjorde, skal, `dag ${i} ${n} afvigelse ${afv}`);
      if (gjorde) handler++; else if (afv > 0.005) smaa++;
    });
  }
  console.log("bånd: handler", handler, "ændringer 0,5-5 % uden handel", smaa);
  assert.ok(handler > 50 && smaa > 100);
});

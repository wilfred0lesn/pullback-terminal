// Syntetiske prøver: npx tsx --test research/perps/backtest.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { byg, koer, maal, REGLER, rng, T1, tvaerdi, type Handel, type Lys, type Regel } from "./backtest";

const T0 = Date.UTC(2026, 0, 1);
const tid = (n: number) => Array.from({ length: n }, (_, i) => T0 + i * T1);
const regel = (id: string) => REGLER.find((r) => r.id === id)!;

/** Martingal med skiftende udsving og tykke haler; høj/lav fra Brownsk bro, så stop ved niveau er fair. `drift(i, historik)` planter en kant i log-afkast. */
function marked(fro: number, moenter: number, n: number, drift: (k: number, i: number, x: { mu: number; hop: number[]; vol: number[] }) => number = () => 0) {
  const r = rng(fro), z = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const raa: Record<string, Lys[]> = {};
  for (let k = 0; k < moenter; k++) {
    let p = 10; const ud: Lys[] = [], x = { mu: 0, hop: [] as number[], vol: [] as number[] }, bas = 0.006 + 0.012 * r();
    for (let i = 0; i < n; i++) {
      if (i % 240 === 0) x.mu = r() < 0.5 ? -1 : 1;
      const hop = r() < 0.02, s = bas * Math.exp(0.25 * z()) * (hop ? 6 : 1);
      const d = drift(k, i, x), y = s * z() - (s * s) / 2 + d;
      const hi = (y + Math.sqrt(y * y - 2 * s * s * Math.log(1 - r()))) / 2, lo = (y - Math.sqrt(y * y - 2 * s * s * Math.log(1 - r()))) / 2;
      const c = p * Math.exp(y), v = 5e5 * Math.exp(0.5 * z()) * (hop ? 4 : 1);
      ud.push([T0 + i * T1, p, p * Math.exp(hi), p * Math.exp(lo), c, v]);
      x.hop.push(Math.abs(y) > 4 * bas ? Math.sign(y) : 0); x.vol.push(v); p = c;
    }
    raa["M" + k] = ud;
  }
  return byg(raa, tid(n));
}

test("tilfældig gang taber cirka sine omkostninger", () => {
  // B: rammer en time både stop og mål, tæller motoren altid stoppet. `op` er samme handler, hvis målet var talt i stedet;
  // sandheden (nul) skal ligge mellem de to.
  const op: number[] = [];
  const br = new Map<string, number[]>(), ne = new Map<string, number[]>();
  for (let s = 0; s < 12; s++) {
    const D = marked(s + 1, 30, 3000);
    for (const r of REGLER) for (const h of koer(D, r, 192, 3000).handler) {
      if (r.fam === "B") {
        const k = D.navn.indexOf(h.navn), m = h.px + h.dir * 2 * D.atr[k][h.ind - 1];
        const begge = h.grund === "stop" && h.dir * ((h.dir > 0 ? D.h[k][h.ud] : D.l[k][h.ud]) - m) >= 0;
        op.push(((begge ? h.dir * (m / h.px - 1) * h.vaerdi : h.netto + h.omk) / h.vaerdi) * 1e4);
      }
      (br.get(r.fam) ?? br.set(r.fam, []).get(r.fam)!).push(((h.netto + h.omk) / h.vaerdi) * 1e4);
      (ne.get(r.fam) ?? ne.set(r.fam, []).get(r.fam)!).push(h.bp);
    }
  }
  for (const f of ["A", "B", "C"]) {
    const x = br.get(f)!, m = x.reduce((a, b) => a + b) / x.length, net = ne.get(f)!.reduce((a, b) => a + b) / x.length;
    console.log(f, "handler", x.length, "brutto bp", m.toFixed(1), "t", tvaerdi(x).toFixed(2), "netto bp", net.toFixed(1));
    // varianter overlapper, så t er oppustet
    if (f === "B") { console.log("B hvis målet talte først: t", tvaerdi(op).toFixed(2)); assert.ok(tvaerdi(x) < 2 && tvaerdi(op) > -2); assert.ok(m > -20); }
    else assert.ok(Math.abs(tvaerdi(x)) < 4, "brutto skal være omkring nul");
    assert.ok(net < -15 && net > -60);
  }
});

test("plantet kant bliver fundet", () => {
  const trend = marked(7, 30, 3000, (_, _i, x) => x.mu * 0.002);
  const mod = marked(8, 30, 3000, (_, i, x) => { let d = 0; for (let j = Math.max(0, i - 5); j < i; j++) d -= x.hop[j] * 0.01; return d; });
  const ud = marked(9, 30, 3000, (_, i, x) => { let d = 0; for (let j = Math.max(0, i - 10); j < i; j++) d += x.hop[j] * 0.006; return d; });
  for (const [D, id] of [[trend, "C-N72-H24"], [mod, "B-K3-H6"], [ud, "A-N12-H12"]] as const) {
    const m = maal(koer(D, regel(id), 192, 3000));
    console.log(id, "t", m.t.toFixed(2), "netto bp", m.bpPrHandel.toFixed(1), "n", m.handler);
    assert.ok(m.t > 3);
  }
});

/** 30 flade timer (høj 101, lav 99, ATR 2), derefter de givne lys. */
function haand(r: Regel, lys: number[][]) {
  const raa = { X: [...Array.from({ length: 30 }, () => [100, 101, 99, 100, 1e6]), ...lys].map((b, i) => [T0 + i * T1, ...b]) };
  return koer(byg(raa, tid(raa.X.length)), r, 26, raa.X.length);
}
test("håndregnede handler passer på øren", () => {
  // Tallene er regnet uafhængigt i Python ud fra TOLKNING.md
  const b = haand(regel("B-K3-H6"), [[100, 107, 100, 107, 1e6], [107, 108, 104, 105, 1e6], [105, 105, 102, 103, 1e6], [103, 103, 103, 103, 1e6]]);
  assert.equal(b.handler.length, 1);
  assert.equal(b.handler[0].dir, -1); assert.equal(b.handler[0].grund, "mål");
  assert.ok(Math.abs(b.handler[0].vaerdi - 2254.81717) < 1e-4); assert.ok(Math.abs(b.handler[0].netto - 87.496126) < 1e-4); assert.ok(Math.abs(b.slut - 10087.496126) < 1e-4);
  const a = haand(regel("A-N12-H12"), [[100, 104, 100, 104, 3e6], [104, 110, 103, 109, 1e6], [109, 109, 104, 105, 1e6]]);
  assert.equal(a.handler.length, 1); assert.equal(a.handler[0].grund, "stop");
  assert.ok(Math.abs(a.handler[0].netto - 33.892539) < 1e-4);
  const hul = haand(regel("A-N12-H12"), [[100, 104, 100, 104, 3e6], [104, 110, 103, 109, 1e6], [100, 101, 99.9, 100, 1e6]]);
  assert.equal(hul.handler[0].udpx, 100); assert.ok(Math.abs(hul.handler[0].netto + 96.308183) < 1e-4);
});

test("fremtiden kan ikke ændre tidligere handler", () => {
  const n = 2000, skaar = 1237, D = marked(3, 30, n);
  const raa: Record<string, Lys[]> = {};
  D.navn.forEach((m, k) => { raa[m] = Array.from({ length: skaar }, (_, i) => [D.t[i], D.o[k][i], D.h[k][i], D.l[k][i], D.c[k][i], D.v[k][i]]); });
  const K = byg(raa, tid(skaar)), f = (h: Handel[]) => h.filter((x) => x.ud < skaar - 1);
  for (const r of REGLER) {
    const x = f(koer(D, r, 192, n).handler), y = f(koer(K, r, 192, skaar).handler);
    assert.ok(x.length > 10); assert.deepEqual(x, y);
  }
});

test("spærringer: højst 4 åbne, gearing højst 5x, ingen nye handler efter -3 % på døgnet", () => {
  const D = marked(5, 30, 3000);
  let ramt = 0;
  for (const r of REGLER) {
    const k = koer(D, r, 192, 3000);
    assert.ok(k.maxGear <= 5 + 1e-9);
    for (let i = 192; i < 3000; i++) assert.ok(k.handler.filter((h) => h.ind <= i && h.ud > i).length <= 4);
    let start = 10000, laast = false;
    const ny = new Set(k.handler.map((h) => h.ind));
    for (let i = 192; i < 3000; i++) {
      if (i % 24 === 0) { start = i === 192 ? 10000 : k.kurve[i - 193]; laast = false; }
      if (laast) { ramt++; assert.ok(!ny.has(i)); }
      if (k.kurve[i - 192] / start - 1 <= -0.03) laast = true;
    }
  }
  assert.ok(ramt > 0);
});

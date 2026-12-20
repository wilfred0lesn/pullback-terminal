// Syntetiske prøver: npx tsx --test research/carry/backtest.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { byg, koer, maal, aarlig, VARIANTER, START, T1, DOEGN, type Raa } from "./backtest";

const T0 = Date.UTC(2023, 4, 12);
const v = (id: string) => VARIANTER.find((x) => x.id === id)!;

/** Én række pr. time og ét dagslys pr. døgn. `ms` = stempel efter hel time (Hyperliquid bruger ~48 ms). */
function moent(dage: number, rate: (h: number) => number, prem: (h: number) => number = () => 0, lys: (d: number) => number[] = () => [100, 101, 99, 100], ms = 0) {
  const f: number[][] = [], d: number[][] = [];
  for (let h = 0; h <= dage * 24; h++) f.push([T0 + h * T1 + ms, rate(h), prem(h)]);
  for (let i = 0; i <= dage; i++) d.push([T0 + i * DOEGN, ...lys(i)]);
  return { f, d };
}

test("konstant funding giver det håndregnede resultat på øren", () => {
  const raa: Raa = { BTC: moent(60, () => 0.0001) };
  const D = byg(raa);
  assert.equal(D.start, 30);
  assert.ok(Math.abs(aarlig(D, 0, 30, 3) - 0.876) < 1e-12);
  const k = koer(D, v("L3-E15-X0"), 30, 40);
  // N = 10.000 / 6; 10 døgn × 24 betalinger × 0,0001 × N; åbning og lukning 0,25 % af N hver.
  const N = START / 6, slut = START + N * 0.0001 * 240 - 2 * 0.0025 * N;
  assert.equal(+slut.toFixed(2), 10031.67);
  assert.equal(+k.kurve.at(-1)!.toFixed(2), 10031.67);
  assert.equal(k.aabninger, 1);
  // Første døgn: funding minus åbningsomkostning
  assert.ok(Math.abs(k.kurve[1] - (START + N * 0.0024 - 0.0025 * N)) < 1e-9);
});

test("nul funding taber præcis omkostningerne", () => {
  // Høj funding før dag 30, nul derefter: L14 åbner på dag 30 og holder (0 er ikke under X = 0) til slut.
  const raa: Raa = { BTC: moent(60, (h) => (h < 30 * 24 ? 0.0002 : 0)) };
  const D = byg(raa), k = koer(D, v("L14-E15-X0"), 30, 40);
  assert.equal(k.aabninger, 1);
  assert.equal(k.lukninger, 1);
  assert.equal(+k.kurve.at(-1)!.toFixed(6), +(START - 2 * 0.0025 * (START / 6)).toFixed(6));
  assert.equal(maal(k).funding_i_alt, 0);
});

test("præmiestigning koster perp-benet", () => {
  const raa: Raa = { BTC: moent(60, () => 0.0001, (h) => (h >= 35 * 24 ? 0.002 : 0)) };
  const D = byg(raa), N = START / 6, k = koer(D, v("L3-E15-X0"), 30, 40);
  assert.ok(Math.abs(k.kurve.at(-1)! - (START + N * 0.024 - 0.005 * N - 0.002 * N)) < 1e-9);
});

test("intet kig fremad: afskåret fremtid ændrer ikke tidligere døgn", () => {
  const r = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const g = r(7), raa: Raa = {};
  for (const n of ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX"]) {
    const rate = Array.from({ length: 200 * 24 + 1 }, () => (g() - 0.4) * 0.0003), pr = rate.map(() => (g() - 0.5) * 0.002);
    raa[n] = moent(200, (h) => rate[h], (h) => pr[h], (d) => { const o = 50 + d; return [o, o * (1 + g() * 0.6), o * 0.9, o]; }, 48);
  }
  const fuld = byg(raa);
  assert.equal(fuld.start, 31); // første række 48 ms efter midnat: 30 dage er først gået dag 31
  for (const vv of VARIANTER) {
    const a = koer(fuld, vv, fuld.start, 200);
    for (const X of [80, 123, 170]) {
      const b = koer(byg(raa, X), vv, fuld.start, 200);
      const n: number = X - fuld.start; // kurve[i] er kl. 00 dag start + i
      assert.deepEqual(b.kurve.slice(0, n + 1), a.kurve.slice(0, n + 1), `${vv.id} skåret ved ${X}`);
    }
    assert.ok(a.aabninger > 3 && a.lukninger > 3, `${vv.id} handler`);
  }
});

test("tvangsluk: hop over 45 % koster perp-sikkerheden og lukker positionen", () => {
  const raa: Raa = { BTC: moent(60, () => 0.0001, () => 0, (d) => (d === 35 ? [100, 146, 99, 140] : [100, 101, 99, 100])) };
  const D = byg(raa), N = START / 6, k = koer(D, v("L3-E15-X0"), 30, 40);
  assert.equal(k.tvang.length, 1);
  assert.equal(k.tvang[0].dag, 35);
  // Dag 30-34: funding; dag 35: tab af N/2 + lukning; dag 36: genåbnes, funding dag 36-39, lukning.
  const forventet = START + N * 0.0024 * 5 - 0.0025 * N - N / 2 - 0.0025 * N;
  assert.ok(Math.abs(k.kurve[6] - forventet) < 1e-9);
  assert.equal(k.aabninger, 2);
  const N2 = k.kurve[6] / 6;
  assert.ok(Math.abs(k.kurve.at(-1)! - (forventet + N2 * 0.0024 * 4 - 0.005 * N2)) < 1e-9);
  // 45 % præcis er ikke over grænsen
  const ok = byg({ BTC: moent(60, () => 0.0001, () => 0, (d) => (d === 35 ? [100, 145, 99, 140] : [100, 101, 99, 100])) });
  assert.equal(koer(ok, v("L3-E15-X0"), 30, 40).tvang.length, 0);
});

test("rangering: højst 4, luk uden for top 6, åbn kun over E", () => {
  const rater = [10, 9, 8, 7, 6, 5, 0.1].map((x) => x * 1e-5); // årlig: 87,6 %, ..., 0,9 %
  const raa: Raa = {};
  ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX", "LINK"].forEach((n, i) => (raa[n] = moent(60, () => rater[i])));
  const D = byg(raa), k = koer(D, v("L3-E15-X0"), 30, 40);
  assert.equal(k.aabninger, 4);
  assert.equal(k.lukninger, 4);
  // Hver ny position: N = kontoværdi efter de forrige åbningsomkostninger / 6.
  let vaerdi = START, slut = 0;
  for (const r of rater.slice(0, 4)) { const N = vaerdi / 6; vaerdi -= 0.0025 * N; slut += N * r * 240 - 0.0025 * N; }
  assert.ok(Math.abs(k.kurve.at(-1)! - (vaerdi + slut)) < 1e-9);
  // Ingen over 30 % -> ingen handel
  const lav: Raa = { BTC: moent(60, () => 3e-5) };
  assert.equal(koer(byg(lav), v("L3-E30-X0"), 30, 40).aabninger, 0);
});

test("rangering: position uden for top 6 lukkes, selv om renten er over X", () => {
  const raa: Raa = {};
  ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX", "LINK"].forEach((n, i) => (raa[n] = moent(60, () => (10 - i) * 1e-5)));
  raa.SUI = moent(60, (h) => (h < 33 * 24 ? 20e-5 : 0.5e-5)); // først nr. 1, fra dag 33 nr. 8 (4 % om året, over X = 0)
  const D = byg(raa), k = koer(D, v("L3-E15-X0"), 30, 40);
  // Dag 30: SUI, BTC, ETH, SOL. SUI ryger ud, når dens 3-dages snit er under nr. 6 (AVAX 5e-5): dag 36. XRP tager pladsen.
  assert.equal(k.aabninger, 5);
  assert.equal(k.lukninger, 5);
});

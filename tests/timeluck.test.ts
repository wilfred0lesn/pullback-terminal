// TIDSMASKINEN og HELDMASKINEN: ingen viden om fremtiden, samme kontoregler som simulatoren, og regning der kan efterprøves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCommand } from "../src/lib/functions";
import { replay, replayChallenge, startMonths, tally, type Feed, type Rules } from "../src/lib/timemachine";
import { check, dailyR, describe, makeStrat, rng, search, tOf, upper, WARM, zFor, type Px } from "../src/lib/luck";

const RULES: Rules = { acctSize: 10000, targetPct: 5, maxLossPct: 10, safetyUsd: 15, kCush: 0.5, capPct: 0.02, lotStep: 0.01 };
/** Én handel om måneden i 2020-2021 med de givne R */
function feed(rs: number[]): Feed {
  const iso = (m: number, d: number) => new Date(Date.UTC(2020, m, d)).toISOString().slice(0, 10);
  return { model: { syms: ["EURUSD"], trades: rs.map((r, i) => [0, 1, iso(i, 9), iso(i, 10), iso(i, 14), 1, 1, r, 0, 3]) }, smp: rs.map((r) => [r, 1000]), syms: [{ sym: "EURUSD", stopDistNext: 0.01, pip: 0.0001 }], last: iso(rs.length, 1) };
}

test("konto når målet: 2 % af 10.000 pr. vinder på 1R", () => {
  const r = replay(feed(Array(12).fill(1)), RULES, 10000, "2020-01-01", 12);
  assert.equal(r.end, "pass");
  assert.equal(r.steps.length, 3); // 200 + 200 + 200 ≥ 500
  assert.ok(Math.abs(r.steps[0].usd - 200) < 1e-9);
});
test("konto dør, når mindste lot ikke er råd til, og aldrig under gulvet ved rene stop", () => {
  const r = replay(feed(Array(24).fill(-1)), RULES, 9100, "2020-01-01", 24);
  assert.equal(r.end, "dead");
  assert.ok(r.steps.every((s) => s.bal > 9000));
});
test("start midt i forløbet bruger kun senere handler, og ufuldstændige perioder tælles ikke", () => {
  const f = feed(Array(12).fill(0.1));
  const r = replay(f, RULES, 10000, "2020-07-01", 3);
  assert.deepEqual(r.steps.map((s) => s.d.slice(0, 7)), ["2020-07", "2020-08", "2020-09"]);
  assert.equal(r.end, "open");
  assert.equal(replay(f, RULES, 10000, "2020-11-01", 12).end, "cut");
  const runs = startMonths(f).map((d) => replay(f, RULES, 10000, d, 6));
  const t = tally(runs, 6, f.last);
  assert.equal(t.n + t.cut, runs.length);
  assert.equal(t.n, 6); // feb-jul 2020 har seks hele måneder før 1. jan 2021
});
test("ny challenge skal klare begge faser, og anden fase begynder forfra", () => {
  const f = feed(Array(24).fill(1));
  const r = replayChallenge(f, RULES, 10, 5, "2020-01-01", 24);
  assert.equal(r.end, "pass");
  assert.equal(r.phase2At, 5); // 5 × 200 = 1.000
  assert.equal(r.steps.length, 8);
  assert.ok(Math.abs(r.steps[5].bal - 10200) < 1e-9);
  assert.equal(replayChallenge(f, RULES, 10, 5, "2020-01-01", 6).end, "open"); // første fase nås, men ikke hele vejen
});
test("shift flytter hvert udfald", () => {
  assert.ok(Math.abs(replay(feed([1, 1]), RULES, 10000, "2020-01-01", 1, -0.25).steps[0].r - 0.75) < 1e-12);
});

function walk(seed: number, n = 260): Px {
  const u = rng(seed);
  const c = [1.1];
  for (let i = 1; i < n; i++) c.push(c[i - 1] * (1 + 0.005 * (u() + u() + u() - 1.5)));
  return { sym: "EURUSD", pip: 0.0001, c };
}
const WD = Array.from({ length: 260 }, (_, i) => i % 5);
test("strategier kender ikke fremtiden: ændrede kurser bagefter ændrer intet før", () => {
  const a = walk(1);
  const b = { ...a, c: a.c.map((x, i) => (i > 150 ? x * 1.2 : x)) };
  for (let id = 0; id < 200; id++) {
    const s = makeStrat(id, 5, 1);
    assert.deepEqual(dailyR(s, a, WD).slice(0, 150 - WARM + 1), dailyR(s, b, WD).slice(0, 150 - WARM + 1), describe(s, "X"));
  }
});
test("den bedste af mange ser flot ud før og er intet værd efter (rene tilfældige kurser)", () => {
  let before = 0;
  let after = 0;
  let t = 0;
  for (let k = 0; k < 12; k++) {
    const best = search([1, 2, 3, 4, 5].map((j) => walk(100 * k + j)), WD, k, 0, 400, 107).sort((x, y) => y.t - x.t)[0];
    before += best.before / 12;
    after += best.after / 12;
    t += best.t / 12;
  }
  assert.ok(t > 2 && before > 8 && after < before / 3, `${t} ${before} ${after}`);
});
test("t-værdi og normalfordeling mod kendte tal", () => {
  assert.ok(Math.abs(upper(1.959964) - 0.025) < 1e-6);
  assert.ok(Math.abs(zFor(0.05) - 1.644854) < 1e-4);
  assert.ok(Math.abs(tOf(Float64Array.from([1, 2, 3]), 0, 3) - 3.4641) < 1e-4);
});
test("held-tjek: flere forsøg gør samme resultat svagere", () => {
  const one = check(0.6, 1, 1, 100, 1);
  assert.ok(Math.abs(one.mean - 0.2) < 1e-12 && Math.abs(one.t - 2.0412) < 1e-3);
  assert.equal(one.verdict, "strong");
  assert.equal(check(0.6, 1, 1, 100, 200).verdict, "luck");
  assert.equal(check(0.4, 1, 1, 100, 1).verdict, "loss");
  assert.equal(check(0.6, 1, 1, check(0.6, 1, 1, 100, 200).need!, 200).verdict, "strong");
});

test("TID og HELD kan åbnes fra kommandolinjen", () => {
  assert.equal(parseCommand("tid <GO>", []).fn?.code, "TID");
  assert.equal(parseCommand("held", []).fn?.code, "HELD");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bounds,
  durationText,
  fmtCount,
  fmtSigned,
  fmtVal,
  labCsvRows,
  labLoadFrom,
  llrOf,
  llrScale,
  lastLookAt,
  obsWord,
  reasonWhen,
  sortCandidates,
  statusCounts,
  tScale,
  waitText,
  waldExpectedN,
} from "../src/components/lab/logic";
import { LAB_MOCK } from "../src/components/lab/mock";
import { isLabCandidate, parseLabList, type LabCandidate } from "../src/components/lab/types";
import { expectedSampleSize, MONITOR, sprtBounds } from "../src/lib/quant/forward/monitor";
import { parseCommand } from "../src/lib/functions";
import { toCsv } from "../src/lib/screens";

const base: LabCandidate = {
  id: "T1",
  change: "test",
  origin: "test",
  sealedUtc: "2026-11-16T23:30:00Z",
  sealHash: "abc",
  metric: "paired",
  unit: "R",
  rule: { minPairs: 60, minChanged: 30, threshold: 1.645, maxLooks: 5 },
  progress: { n: 3, nChanged: 1, looksUsed: 0, nextLookAt: 60 },
  est: { mean: 0.01, se: 0.05, t: 0.2 },
  status: "skygge",
  reason: "for tidligt",
};

test("LAB: enhed vises på alle tal, uden -0", () => {
  assert.equal(fmtVal(0.0213, "R"), "+0.021R");
  assert.equal(fmtVal(-0.035, "R"), "-0.035R");
  assert.equal(fmtVal(0.55, "pct_month"), "+0.55 %/md");
  assert.equal(fmtVal(-0.0001, "R"), "0.000R");
  assert.equal(fmtVal(0.04, "R", false), "0.040R");
  assert.equal(fmtSigned(-0.001), "0.00");
  assert.equal(fmtSigned(1.234), "+1.23");
});

test("LAB: ord for observationer følger enhed og metrik", () => {
  assert.equal(obsWord(base, 2), "par");
  assert.equal(obsWord({ metric: "standalone", unit: "R" }, 1), "handel");
  assert.equal(obsWord({ metric: "standalone", unit: "R" }, 5), "handler");
  assert.equal(obsWord({ metric: "standalone", unit: "pct_month" }, 1), "måned");
  assert.equal(obsWord({ metric: "standalone", unit: "pct_month" }, 27), "måneder");
});

test("LAB: SPRT-grænser og Walds forventede n stemmer med Quants forward-monitor", () => {
  const s = { mu0: MONITOR.mu0, mu1: MONITOR.mu1, sigma: MONITOR.sigma, alpha: MONITOR.alpha, beta: MONITOR.beta };
  assert.deepEqual(bounds(s), sprtBounds(MONITOR.alpha, MONITOR.beta));
  const mine = waldExpectedN(s);
  const quant = expectedSampleSize();
  assert.ok(Math.abs(mine.h0 - quant.h0) < 1e-9);
  assert.ok(Math.abs(mine.h1 - quant.h1) < 1e-9);
});

test("LAB: log-LR bruger Quants tal, hvis det findes, ellers n og gennemsnit", () => {
  const s = { mu0: 0, mu1: 0.6, sigma: 3, alpha: 0.1, beta: 0.1 };
  const c: LabCandidate = { ...base, metric: "standalone", unit: "pct_month", rule: { threshold: 1.645, maxLooks: 1, sprt: s }, progress: { n: 10, looksUsed: 0, nextLookAt: 11 }, est: { mean: 0.5, se: 1, t: 0.5 } };
  const approx = llrOf(c);
  // 10 · (0.6/9) · (0.5 − 0.3)
  assert.ok(approx && !approx.exact && Math.abs(approx.value - (10 * (0.6 / 9) * 0.2)) < 1e-12);
  assert.deepEqual(llrOf({ ...c, progress: { ...c.progress, llr: 1.1 } }), { value: 1.1, exact: true });
  assert.equal(llrOf(base), null);
});

test("LAB: skalaer holder markøren inden for sporet", () => {
  const t = tScale(0.5, 1.645);
  assert.ok(t.zero > 0 && t.zero < t.limit && t.limit < 1);
  assert.ok(t.pos > t.zero && t.pos < t.limit);
  const wide = tScale(5, 1.645);
  assert.ok(wide.hi >= 5.5 && wide.pos < 1);
  assert.deepEqual(llrScale(0, -2, 2), { pos: 0.5, zero: 0.5, outside: false });
  assert.equal(llrScale(-9, -2, 2).pos, 0);
  assert.equal(llrScale(3, -2, 2).outside, true);
});

test("LAB: ventetid i ærlige enheder", () => {
  assert.equal(durationText(28, 27), "ca. 1.0 år");
  assert.equal(durationText(6, 12), "ca. 6 mdr.");
  assert.equal(durationText(10, null), null);
  const w = waitText({ ...base, progress: { ...base.progress, perYear: 27 } });
  assert.match(w, /mangler 57 par \(ca\. 2\.1 år\)/);
  assert.match(w, /mindst 30 ændrede exits \(nu 1\)/);
  assert.match(w, /Kig brugt: 0 af 5/);
  assert.match(waitText(base), /Handelsraten er ikke oplyst/);
  assert.match(waitText({ ...base, status: "afvist" }), /^Afgjort efter 3 par/);
  // Afvist ved registrering (n = 0): ingen "efter 0 handler"
  assert.equal(waitText({ ...base, status: "afvist", progress: { ...base.progress, n: 0 } }), "Afgjort ved registrering, før der var forward-data.");
  // Lange ventetider: hele år med tusindtalsskille
  assert.equal(durationText(5627, 12), "ca. 469 år");
  assert.equal(durationText(27 * 1834, 27), "ca. 1 834 år");
  assert.equal(fmtCount(5627.4), "5 627");
});

test("LAB: kontrakten valideres, så en forkert fil aldrig vælter skærmen", () => {
  assert.ok(isLabCandidate(base));
  assert.equal(isLabCandidate({ ...base, unit: "pips" }), false);
  assert.equal(isLabCandidate({ ...base, status: "maybe" }), false);
  assert.equal(isLabCandidate({ ...base, est: { mean: NaN, se: 1, t: 0 } }), false);
  assert.equal(isLabCandidate({ ...base, rule: { ...base.rule, sprt: { mu0: 0, mu1: 0, sigma: 1, alpha: 0.1, beta: 0.1 } } }), false);
  assert.equal(isLabCandidate({ ...base, history: [{ date: "2027-01-01", cumMean: 0.1 }] }), false);
  assert.deepEqual(parseLabList([base, { id: 1 }, null]), { candidates: [base], bad: 2 });
  assert.deepEqual(parseLabList({}), { candidates: [], bad: 0 });
});

test("LAB: aktive først, ellers Quants rækkefølge", () => {
  const list = [
    { ...base, id: "a", status: "afvist" as const },
    { ...base, id: "b" },
    { ...base, id: "c", status: "godkendt" as const },
    { ...base, id: "d" },
  ];
  assert.deepEqual(sortCandidates(list).map((c) => c.id), ["b", "d", "c", "a"]);
  assert.deepEqual(statusCounts(list), { skygge: 2, godkendt: 1, afvist: 1 });
});

test("LAB: CSV har én række pr. kandidat og komma som decimaltegn", () => {
  const { header, rows } = labCsvRows([base]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].length, header.length);
  assert.match(toCsv(header, rows), /;0,01;0,05;0,2;/);
});

test("LAB: testdata har kontraktens form og stemmer med de forseglede regler", () => {
  assert.equal(LAB_MOCK.length, 3);
  assert.ok(LAB_MOCK.every(isLabCandidate));
  const [x1, s1, x2] = LAB_MOCK;
  // X1: parret R, i skygge efter første kig (positivt gennemsnit, men t under grænsen ved n = 60)
  assert.equal(x1.id, "X1-exit-sma9");
  assert.equal(x1.sealHash.slice(0, 8), "838c5280");
  assert.deepEqual([x1.metric, x1.unit, x1.status], ["paired", "R", "skygge"]);
  const look = x1.history![59];
  assert.ok(look.cumMean > 0 && look.t < x1.rule.threshold);
  // S1: selvstændig pr. måned med SPRT, log-LR mellem grænserne
  assert.deepEqual([s1.metric, s1.unit, s1.status], ["standalone", "pct_month", "skygge"]);
  const b = bounds(s1.rule.sprt!);
  const l = llrOf(s1)!.value;
  assert.ok(l > b.lower && l < b.upper);
  assert.match(waitText(s1), /år/);
  // X2: afvist ved første kig, fordi gennemsnittet er ≤ 0
  assert.equal(x2.status, "afvist");
  assert.ok(x2.progress.n >= x2.rule.minPairs! && x2.est.mean <= 0);
  // Historikken passer med estimatet
  for (const c of LAB_MOCK) assert.ok(Math.abs(c.history!.at(-1)!.cumMean - c.est.mean) < 1e-12);
});

test("LAB virker som kode i FX-terminalen", () => {
  assert.equal(parseCommand("LAB <GO>", []).fn?.code, "LAB");
  assert.equal(parseCommand("skygge", []).fn?.code, "LAB");
  assert.equal(parseCommand("kandidater", []).fn?.code, "LAB");
});

test("LAB: begrundelsen er mærket med det kig, den hører til", () => {
  const [x1, s1, x2] = LAB_MOCK;
  assert.equal(lastLookAt(x1), 60);
  assert.equal(reasonWhen(x1), "ved kig 1 (n = 60) · tallene herunder er fra nu (n = 62)");
  assert.equal(reasonWhen(x2), "ved kig 1 (n = 60)");
  assert.equal(reasonWhen(s1), "ved n = 27");
  assert.equal(reasonWhen(base), "før første kig (n = 3)");
  // Kig 2 af 5 i skygge: kig ved 60 og 90, næste ved 120
  const two = { ...base, progress: { ...base.progress, n: 97, looksUsed: 2, nextLookAt: 120 } };
  assert.equal(lastLookAt(two), 90);
  assert.equal(reasonWhen(two), "ved kig 2 (n = 90) · tallene herunder er fra nu (n = 97)");
  // Afgjort efter flere kig: n for kigget kan ikke udledes entydigt
  const done = { ...base, status: "afvist" as const, progress: { ...base.progress, n: 180, looksUsed: 5, nextLookAt: 180 } };
  assert.equal(lastLookAt(done), null);
  assert.equal(reasonWhen(done), "ved seneste afgjorte kig (kig 5) · tallene herunder er fra nu (n = 180)");
});

test("LAB: Quants lastLookN bruges før udledningen", () => {
  const done = { ...base, status: "afvist" as const, progress: { ...base.progress, n: 180, looksUsed: 5, nextLookAt: 180, lastLookN: 180 } };
  assert.ok(isLabCandidate(done));
  assert.equal(lastLookAt(done), 180);
  assert.equal(reasonWhen(done), "ved kig 5 (n = 180)");
  // Quants tal vinder, også når udledningen ville give noget andet
  const odd = { ...base, progress: { ...base.progress, n: 70, looksUsed: 1, nextLookAt: 95, lastLookN: 65 } };
  assert.equal(reasonWhen(odd), "ved kig 1 (n = 65) · tallene herunder er fra nu (n = 70)");
  // null eller manglende felt: udledningen bruges
  assert.equal(lastLookAt({ ...base, progress: { ...base.progress, looksUsed: 1, lastLookN: null } }), 60);
  assert.ok(isLabCandidate({ ...base, progress: { ...base.progress, lastLookN: null } }));
  assert.equal(isLabCandidate({ ...base, progress: { ...base.progress, lastLookN: "60" } }), false);
});

test("LAB: svar fra /api/lab bliver til den rigtige tilstand", () => {
  assert.deepEqual(labLoadFrom(200, { ok: true, asOf: null, candidates: [] }), { state: "none" });
  assert.deepEqual(labLoadFrom(200, { ok: true, asOf: "2026-11-20", candidates: [] }), { state: "ok", candidates: [], bad: 0, asOf: "2026-11-20" });
  assert.deepEqual(labLoadFrom(200, { ok: true, asOf: "2026-11-20T06:00:00Z", candidates: [base] }), {
    state: "ok",
    candidates: [base],
    bad: 0,
    asOf: "2026-11-20T06:00:00Z",
  });
  // Serverens bad lægges til klientens egen validering
  assert.deepEqual(labLoadFrom(200, { ok: true, asOf: null, candidates: [base, { id: 2 }], bad: 1 }), { state: "ok", candidates: [base], bad: 2, asOf: null });
  // Kun forkerte kandidater: vises som "ok" med en note, ikke som "ingen status"
  assert.deepEqual(labLoadFrom(200, { ok: true, asOf: null, candidates: [], bad: 1 }), { state: "ok", candidates: [], bad: 1, asOf: null });
  const busy = labLoadFrom(429, null);
  assert.ok(busy.state === "error" && /travlt/.test(busy.error));
  const auth = labLoadFrom(401, { ok: false, error: "Ikke logget ind" });
  assert.ok(auth.state === "error" && /Log ind igen/.test(auth.error));
  assert.deepEqual(labLoadFrom(500, null), { state: "error", error: "Kunne ikke hente LAB-status (500)." });
  assert.deepEqual(labLoadFrom(200, "<html>"), { state: "error", error: "Kunne ikke hente LAB-status (200)." });
});

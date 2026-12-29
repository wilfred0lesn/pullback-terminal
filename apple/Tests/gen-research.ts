// Laver svarene og facit til testen af Lab og Simulators ud fra den rigtige TypeScript. Kør fra repoets rod:
//   npx tsx apple/Tests/gen-research.ts          (--check: fejl, hvis serverens beregninger eller tekster er ændret siden sidst)
// Kurser og handler er opdigtede med fast seed. Kun Labs forseglede tekster og resultatet af runde 4 er rigtige; de ændrer sig ikke fra dag til dag.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bounds, llrOf, waldExpectedN } from "../../src/components/lab/logic";
import { LAB_MOCK, LAB_MOCK_ASOF } from "../../src/components/lab/mock";
import { round4Summary, STREAM_META } from "../../src/components/lab/round4";
import { byFamily, C1_EDGE, C1_RATE, c1Row, yearsToDecision } from "../../src/components/lab/surfaceData";
import { makeSurfaceMock } from "../../src/components/lab/surfaceMock";
import * as B from "../../src/lib/blind";
import { COST_PIPS, recommendedRules } from "../../src/lib/config";
import { edgeBand, OOS_EDGE } from "../../src/lib/dashboard-calc";
import { DEMO_NOW, demoSeries } from "../../src/lib/labui/fixtures";
import * as L from "../../src/lib/luck";
import { buildSnapshot } from "../../src/lib/snapshot";
import { MONITOR } from "../../src/lib/quant/forward/monitor";
import * as M from "../../src/lib/timemachine";

const root = join(__dirname, "..", "..");
const json = (f: string) => JSON.parse(readFileSync(join(root, f), "utf8"));
const rnd = L.rng(20261222);
const r4 = (x: number) => Number(x.toFixed(4));

// ── Øjebliksbilledet: fire pars kurser, modellens handler på dem og opdigtede ældre handler
const whole = buildSnapshot({ series: demoSeries(), forming: {}, nowMs: DEMO_NOW, source: "SYNTHETIC" });
const kept = ["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "EURJPY", "GBPJPY"];
const syms = whole.syms.filter((s) => kept.includes(s.sym));
const mine = whole.model.trades.map((t, i) => [t, whole.mc[i]] as const).filter(([t]) => kept.includes(whole.model.syms[t[0]]));
const oldest = mine.reduce((a, [t]) => (t[2] < a ? t[2] : a), "9999");
const old: typeof mine = [];
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (ms: number) => { while ([0, 6].includes(new Date(ms).getUTCDay())) ms += 864e5; return ms; };
for (let t = Date.parse("2017-03-01"); ; t += (1 + Math.floor(rnd() * 9)) * 864e5) {
  const signal = weekday(t), entry = weekday(signal + 864e5), days = 1 + Math.floor(rnd() * 8), exit = weekday(entry + days * 864e5);
  if (iso(exit) >= oldest) break;
  const pair = Math.floor(rnd() * whole.model.syms.length), stop = rnd() < 0.22, r = r4(stop ? -1.02 - rnd() * 0.1 : -0.5 + rnd() * 1.35);
  old.push([[pair, rnd() < 0.5 ? 1 : -1, iso(signal), iso(entry), iso(exit), 1.1, 1.1, r, stop ? 2 : rnd() < 0.8 ? 0 : 1, days] as (typeof whole.model.trades)[number], [r, pair]]);
}
const all = [...old, ...mine].sort((a, b) => (a[0][4] < b[0][4] ? -1 : a[0][4] > b[0][4] ? 1 : 0));
const snap = { ...whole, syms, mc: all.map((x) => x[1]), model: { ...whole.model, trades: all.map((x) => x[0]) } };
// Kun de felter, appen må læse, plus ét ukendt
const sent = {
  v: snap.v, asof: snap.asof, lastClosed: snap.lastClosed, source: snap.source, params: snap.params, model: snap.model, unknown: { later: true },
  syms: syms.map(({ sym, pip, digits, stopDistNext, usdPerUnit, chart: { d, o, h, l, c, m10, z, mk } }) => ({ sym, pip, digits, stopDistNext, usdPerUnit, chart: { d, o, h, l, c, m10, z, mk } })),
};

// ── Blindtesten
const setups = B.setupsFromSnapshot(snap);
const seen = new Set(setups.slice(0, 3).map((s) => s.id));
const decks = [1, 77, 1_797_897_600_123].map((seed) => ({ seed, plain: B.buildDeck(setups, new Set(), seed), unseen: B.buildDeck(setups, seen, seed) }));
const answersOf = (n: number, yes: (k: number, side: number) => boolean) =>
  Array.from({ length: n }, (_, k) => {
    const side = k % 3 ? 1 : -1, start = Date.parse("2025-01-06") + k * 2 * 864e5;
    return { id: `EURUSD|${iso(start)}`, side: side as 1 | -1, real: yes(2 * k, side), mirror: yes(2 * k + 1, -side), r: k % 17 === 5 ? null : r4(rnd() * 2 - 1.1), end: k % 17 === 5 ? null : iso(start + (1 + (k % 9)) * 864e5), live: k % 17 === 5, t: 1000 + Math.floor(k / 6) };
  });
const cases = [answersOf(4, () => true), answersOf(18, () => true), answersOf(40, () => rnd() < 0.5), answersOf(120, (k) => Math.floor(k / 2) % 2 === 0), answersOf(150, (_, side) => side > 0 || rnd() < 0.3)];
// Nej'er, der ramte tabere, og nej'er, der ramte vindere
for (const sign of [1, -1]) cases.push(answersOf(150, (k) => Math.floor(k / 2) % 3 === 0).map((a) => ({ ...a, r: a.r === null ? null : r4(a.r * 0.3 + (a.real === (sign > 0) ? 0.4 : -0.4)) })));
const blind = {
  setups, decks, sizes: [0, 3, setups.length - 2, setups.length].map((k) => [k, B.roundSize(setups, new Set(setups.slice(0, k).map((s) => s.id)))]),
  scores: cases.map((answers) => ({ answers, score: B.score(answers as B.Answer[]) })),
  agree: ([[[3, 4, 4, 6]], [[2, 3, 3, 6], [3, 4, 5, 6]], [[0, 0, 3, 6]], [[6, 6, 6, 6]]] as B.Stratum[][]).map((s) => [s, B.agreeP(s)]),
  lean: [[0, 0], [1, 9], [5, 5], [20, 4]].map(([a, b]) => [a, b, B.leanP(a, b)]),
};

// ── Tidsmaskinen
const feed = M.feedOf(snap, 100_000)!;
const account = { acctSize: 10_000, targetPct: 5, maxLossPct: 10, safetyUsd: 15, kCush: 0.25, capPct: 0.022, lotStep: 0.01 };
const last = <T>(xs: T[]) => xs[xs.length - 1];
const runs = [
  { rules: account, balance: 10_000, months: 12, shift: 0, fresh: false },
  { rules: { ...account, kCush: 1 / 3, capPct: 0.03 }, balance: 9_640, months: 24, shift: -0.05, fresh: false },
  { rules: { ...account, targetPct: 0, kCush: 0.67, capPct: 0.03 }, balance: 9_180, months: 24, shift: 0.02, fresh: false },
  { rules: { ...account, kCush: 1 / 3, capPct: 0.03 }, balance: 10_000, months: 24, shift: 0, fresh: true },
  { rules: { ...account, kCush: 0.67, capPct: 0.03 }, balance: 10_000, months: 60, shift: 0.06, fresh: true },
].map((c) => {
  const out = M.startMonths(feed).map((s) => (c.fresh ? M.replayChallenge(feed, c.rules, 10, 5, s, c.months, c.shift) : M.replay(feed, c.rules, c.balance, s, c.months, c.shift)));
  return { ...c, runs: out.map((r) => [r.start, r.end, r.endDate, r.steps.length, last(r.steps)?.bal ?? null, r.phase2At ?? null]), tally: M.tally(out, c.months, feed.last) };
});
const time = {
  mean: M.meanR(feed), starts: M.startMonths(feed), last: feed.last, runs, first: M.replay(feed, account, 10_000, M.startMonths(feed)[0], 12).steps,
  advice: [["Challenge", 10_000], ["Challenge", 9_300], ["Challenge", 9_100], ["Funded", 9_100]].map(([phase, balance]) => { const r = recommendedRules({ balance: balance as number, acctSize: 10_000, maxLossPct: 10, safetyUsd: 15 }, phase as string); return { phase, balance, share: r.kCush, cap: r.capPct }; }),
};

// ── Heldmaskinen
const px = syms.map((s) => ({ sym: s.sym, pip: s.pip, c: s.chart.c }));
const days = syms[0].chart.d, weekdays = days.map((d) => (new Date(d).getUTCDay() + 6) % 7), cut = Math.floor((days.length - L.WARM) / 2);
const luck = {
  cut, rng: [0, 1, -5, 4_294_967_297, 700_021_123].map((s) => { const u = L.rng(s); return [s, u(), u(), u()]; }),
  found: [3, 90210].map((seed) => ({ seed, list: L.search(px, weekdays, seed, 0, 60, cut).map((f) => [f.s.p, f.s.kind, f.s.a, f.s.b, f.s.inv, f.s.wd, f.t, f.before, f.after]) })),
  upper: [-3, -0.5, 0, 0.7, 1.645, 4, 6].map((z) => [z, L.upper(z)]), z: [0.5, 0.05, 0.001, 0.97].map((p) => [p, L.zFor(p)]),
  checks: [[0.6, 1, 1, 100, 1], [0.6, 1, 1, 100, 500], [0.55, 1.2, 1, 900, 20], [0.4, 1, 1, 50, 10], [0.7, 1.5, 1, 400, 1000], [0.5, 1, 1, 100, 1]].map((a) => ({ in: a, out: L.check(a[0], a[1], a[2], a[3], a[4]) })),
};

// ── Lab
const lab = {
  body: { ok: true, asOf: LAB_MOCK_ASOF, candidates: [...LAB_MOCK, { id: "broken" }], bad: 1 },
  math: LAB_MOCK.map((c) => ({ id: c.id, bounds: c.rule.sprt ? bounds(c.rule.sprt) : null, expected: c.rule.sprt ? waldExpectedN(c.rule.sprt) : null, llr: llrOf(c)?.value ?? null })),
  years: [[C1_EDGE, C1_RATE], [0.02, 27], [0.1, 100], [0.055, 44.2]].map(([e, n]) => [e, n, yearsToDecision(e, n)]),
};
const mock = makeSurfaceMock();
const surface = { body: { ok: true, ...mock }, order: byFamily(mock.streams).map((i) => mock.streams[i].id), c1: mock.streams[c1Row(mock.streams)].id };
const s4 = round4Summary(json("research/results-round4-insample.json"))!;
const round4 = { rows: s4.rows, control: s4.control, bar: s4.c1Bar, pbo: s4.pbo, from: s4.evalFrom, to: s4.evalTo, protocol: s4.protocolSha256, frozen: s4.frozenSha256 };

// De tal, appen har en kopi af
const band = edgeBand();
const constants = { costs: COST_PIPS, edge: [OOS_EDGE.mean, band.lo, band.hi, OOS_EDGE.n], monitor: [MONITOR.sigma, MONITOR.alpha, MONITOR.beta, C1_EDGE, C1_RATE], seal: MONITOR.sealSha256 };

// ── Teksterne: de forseglede om kandidaterne, navnene på strømmene og begrundelserne i lab-evaluate.ts med eksempeltal
const texts = new Set<string>(STREAM_META.map((s) => s.label));
(json("research/lab-surface.json").streams as { label: string }[]).forEach((s) => texts.add(s.label));
for (const c of json("research/lab-status.json").candidates as { change: string; origin: string }[]) [c.change, c.origin].forEach((t) => texts.add(t));
for (const c of LAB_MOCK) texts.add(c.change);
for (const file of ["round4-candidates", "forward-candidates"])
  for (const c of (json(`research/${file}.json`).candidates ?? []) as { reason?: string }[]) if (typeof c.reason === "string") texts.add(c.reason);
const samples = ["2", "120", "0.021", "1.94", "1.645", "-1.32"];
const templates = [...readFileSync(join(root, "scripts/lab-evaluate.ts"), "utf8").matchAll(/(?:reason[:=]?|\?|:|=)\s*(?:"([A-ZÆØÅ][^"]+\.)"|`((?:Kig|Venter|SPRT|Ingen|\$\{rule\.maxLooks\})[^`]*)`)/g)].map((m) => m[1] ?? m[2]);
if (templates.length < 11) throw new Error(`lab-evaluate.ts: fandt ${templates.length} begrundelser`);
for (const t of templates) {
  let k = 0;
  texts.add(t.replace(/\$\{st\.reason\}/, "Venter på første kig ved 60 par.").replace(/\$\{asOf\}/g, "2026-12-02").replace(/\$\{(looks\.length|at|n|rule\.minPairs|rule\.maxLooks)\}/g, "60").replace(/\$\{[^}]+\}/g, () => samples[2 + (k++ % 4)]));
}

// Webvisningen skjuler den gamle bjælke på dens klasse (WebRules.hideHeader). Alle sider ligger nu på det fælles ark, som ikke har den.
// En side skal have enten arket eller en bjælke, der hedder topbar.
for (const f of ["Terminal", "lab/LabTerminal", "blind/BlindTerminal", "stocks/StocksTerminal", "timeluck/TimeTerminal", "timeluck/LuckTerminal"])
  if (!/<Sheet\b|<header className="topbar">/.test(readFileSync(join(root, `src/components/${f}.tsx`), "utf8"))) throw new Error(`${f}: hverken arket (Sheet) eller en bjælke, der hedder topbar`);

const out = {
  "research-snapshot.json": { ok: true, snapshot: sent },
  "research-blind.json": blind, "research-time.json": time, "research-luck.json": luck, "research-lab.json": lab, "research-surface.json": surface, "research-round4.json": round4, "research-constants.json": constants, "research-texts.json": [...texts].sort(),
};
let stale = false;
for (const [name, value] of Object.entries(out)) {
  const file = join(__dirname, "fixtures", name), text = JSON.stringify(value) + "\n";
  if (process.argv.includes("--check")) stale ||= !existsSync(file) || readFileSync(file, "utf8") !== text;
  else writeFileSync(file, text);
}
if (stale) { console.error("Serverens beregninger eller tekster er ændret. Kør: npx tsx apple/Tests/gen-research.ts"); process.exit(1); }
if (!process.argv.includes("--check")) console.log(`${setups.length} signaler (${setups.filter((s) => !s.out).length} i dag), ${all.length} handler, ${texts.size} tekster, domme: ${blind.scores.map((s) => s.score.verdict)}, udfald: ${runs.map((r) => JSON.stringify(r.tally))}`);

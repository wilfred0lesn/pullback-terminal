// Runde 3 · bekræftelse på de 8 friske par efter den forseglede plan (research/protocol-round3.json).
// Nægter at køre, hvis planen er ændret. Logger åbningen i research/fresh-opened.json.
// Kør:  npx tsx scripts/round3-confirm.ts

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FRESH_SYMBOLS, HOLDOUT_SYMBOLS, SYMBOLS, type SymbolSpec } from "../src/lib/config";
import { holm, normCdf } from "../src/lib/research/inference";
import { fmtR, LIVE_CFG, loadBars, mean, pc, pf, PROTO, rolling, ROOT, SEEN_SPECS, throughput, throughputRandom, tradeKey, tradesFor, tStat, universe, type XTrade } from "./round3-lib";

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
const P3_FILE = join(ROOT, "research", "protocol-round3.json");
const sealed = readFileSync(join(ROOT, "research", "protocol-round3.sha256"), "utf8").slice(0, 64);
if (sha(P3_FILE) !== sealed) throw new Error("protocol-round3.json er ændret efter forsegling — testen køres ikke.");
if (sha(join(ROOT, "research", "protocol.json")) !== readFileSync(join(ROOT, "research", "protocol.sha256"), "utf8").slice(0, 64)) throw new Error("protocol.json er ændret.");
const P3 = JSON.parse(readFileSync(P3_FILE, "utf8"));

const FRESH_FILE = join(ROOT, ".data", "bars-fresh.json");
const SEEN = { ...loadBars("bars.json"), ...loadBars("bars-holdout.json") };
const FRESH = loadBars("bars-fresh.json");
const ALL = { ...SEEN, ...FRESH };
const COSTS: Record<string, number> = { ...PROTO.costs.spreadCommissionPipsPerSide, ...P3.costs.spreadCommissionPipsPerSide };
for (const s of P3.freshSet.pairs as string[]) if (!FRESH[s] || !(COSTS[s] > 0)) throw new Error(`mangler data eller omkostning for ${s}`);

const openedPath = join(ROOT, "research", "fresh-opened.json");
const barsHash = sha(FRESH_FILE);
if (!existsSync(openedPath)) writeFileSync(openedPath, JSON.stringify({ openedUtc: new Date().toISOString(), protocolHash: sealed, barsHash, corrections: [] }, null, 2));
else {
  const o = JSON.parse(readFileSync(openedPath, "utf8"));
  const last = o.corrections.length ? o.corrections[o.corrections.length - 1].barsHash : o.barsHash;
  if (last !== barsHash) throw new Error("bars-fresh.json er ændret siden åbningen uden at rettelsen er logget i fresh-opened.json.");
  console.log(`(genkørsel — friske par åbnet ${o.openedUtc}; samme plan, samme data)\n`);
}

const C1 = {};
const C2 = { exitLen: P3.candidates.C2.exitLen as number };
const run = (specs: SymbolSpec[], over: object) => specs.flatMap((s) => tradesFor(s, ALL[s.sym], COSTS, over));
const stat = (x: number[]) => ({ n: x.length, expR: mean(x), pf: pf(x), t: tStat(x), p: 1 - normCdf(tStat(x)), win: x.filter((r) => r > 0).length / x.length });
const paired = (a: XTrade[], b: XTrade[]) => {
  const base = new Map(a.map((t) => [tradeKey(t), t]));
  const d: number[] = [];
  const dd: number[] = [];
  for (const t of b) {
    const m = base.get(tradeKey(t));
    if (!m) continue;
    d.push(t.r - m.r);
    dd.push(t.bars - m.bars);
  }
  return { n: d.length, changed: d.filter((x) => Math.abs(x) > 1e-12).length, diff: mean(d), t: tStat(d), p: 1 - normCdf(tStat(d)), dDays: mean(dd) };
};
const show = (name: string, s: ReturnType<typeof stat>) => console.log(`  ${name.padEnd(30)} n ${String(s.n).padStart(4)} · E[R] ${fmtR(s.expR)} · PF ${s.pf.toFixed(2)} · win ${(s.win * 100).toFixed(0)}% · t ${s.t.toFixed(2)} · p ${s.p.toFixed(3)}`);

// ── T1: univers ───────────────────────────────────────────────────────────
const f1 = run(FRESH_SYMBOLS, C1);
const f2 = run(FRESH_SYMBOLS, C2);
const T1 = stat(f1.map((t) => t.r));
console.log(`FRISKE PAR · ${FRESH_SYMBOLS.map((s) => s.sym).join(" ")} · ${FRESH[FRESH_SYMBOLS[0].sym][0].d} → ${FRESH[FRESH_SYMBOLS[0].sym].at(-1)!.d}\n`);
console.log("T1 · C1 (live-model) på friske par");
show("C1 friske", T1);
const perPair = FRESH_SYMBOLS.map((s) => {
  const a = f1.filter((t) => t.sym === s.sym).map((t) => t.r);
  const b = f2.filter((t) => t.sym === s.sym).map((t) => t.r);
  return { sym: s.sym, n: a.length, c1: mean(a), c2: mean(b) };
});
for (const p of perPair) console.log(`    ${p.sym}  n ${String(p.n).padStart(3)}  C1 ${fmtR(p.c1)}  C2 ${fmtR(p.c2)}`);
const t1Add = T1.expR >= 0.02;
console.log(`  → beslutning: ${t1Add ? "TILFØJ de 8 par (E[R] ≥ +0,02R)" : "BEHOLD 20 par (E[R] < +0,02R)"}\n`);

// ── T2: exit SMA9 mod SMA7 ───────────────────────────────────────────────
const pFresh = paired(f1, f2);
const pAll = paired(run([...SEEN_SPECS, ...FRESH_SYMBOLS], C1), run([...SEEN_SPECS, ...FRESH_SYMBOLS], C2));
const pSeen = paired(run(SEEN_SPECS, C1), run(SEEN_SPECS, C2));
const S2 = stat(f2.map((t) => t.r));
console.log("T2 · exit SMA9 (C2) mod SMA7 (C1), samme entries");
show("C2 friske", S2);
const pl = (name: string, q: ReturnType<typeof paired>) => console.log(`  ${name.padEnd(30)} n ${String(q.n).padStart(4)} (ændret ${q.changed}) · Δ E[R] ${fmtR(q.diff)} · parret t ${q.t.toFixed(2)} · p ${q.p.toFixed(3)} · Δ dage ${q.dDays.toFixed(2)}`);
pl("parret, friske par", pFresh);
pl("parret, 20 sete par", pSeen);
pl("parret, alle 28 par", pAll);
const cond = { a: pFresh.diff > 0, b: pFresh.t >= 1.0, c: S2.expR > 0, d: pAll.t >= 2.0 };
const t2Adopt = cond.a && cond.b && cond.c && cond.d;
console.log(`  betingelser: (a) Δ > 0: ${cond.a} · (b) parret t ≥ 1,0 på friske: ${cond.b} · (c) C2 E[R] > 0 på friske: ${cond.c} · (d) parret t ≥ 2,0 på alle 28: ${cond.d}`);
console.log(`  → beslutning: ${t2Adopt ? "SKIFT til exit SMA9" : "BEHOLD exit SMA7"}`);
const [h1, h2] = holm([T1.p, pFresh.p]);
console.log(`  Holm-korrigerede p-værdier: T1 ${h1.toFixed(3)} · T2 ${h2.toFixed(3)}\n`);

// ── Sekundært (kun rapport) ──────────────────────────────────────────────
console.log("SEKUNDÆRT (kun rapport)");
const hold1 = run(HOLDOUT_SYMBOLS, C1);
const hold2 = run(HOLDOUT_SYMBOLS, C2);
const oos1 = stat([...hold1, ...f1].map((t) => t.r));
const oos2 = stat([...hold2, ...f2].map((t) => t.r));
show("C1 out-of-sample (hold-out+friske)", oos1);
show("C2 out-of-sample (hold-out+friske)", oos2);
show("C1 alle 28 par", stat(run([...SEEN_SPECS, ...FRESH_SYMBOLS], C1).map((t) => t.r)));
show("C2 alle 28 par", stat(run([...SEEN_SPECS, ...FRESH_SYMBOLS], C2).map((t) => t.r)));
const cheapF = stat(f1.filter((t) => t.costR < 0.015).map((t) => t.r));
const dearF = stat(f1.filter((t) => t.costR >= 0.015).map((t) => t.r));
show("C1 friske, omkostning < 0,015R", cheapF);
show("C1 friske, omkostning ≥ 0,015R", dearF);
console.log(`  par med positiv E[R] på friske: C1 ${perPair.filter((p) => p.c1 > 0).length}/8 · C2 ${perPair.filter((p) => p.c2 > 0).length}/8\n`);

const U20 = universe("20 par", SEEN_SPECS, ALL, "2020-06", "2024-11");
const U28 = universe("28 par", [...SEEN_SPECS, ...FRESH_SYMBOLS], ALL, "2020-06", "2024-11");
const U10 = universe("10 par", SYMBOLS, ALL, "2013-06", "2024-11");
const portfolio: Record<string, unknown> = {};
console.log("Gennem én plads med live-reglerne (billigst først · tilfældigt valg er snit af 40 rækkefølger)");
for (const [mName, over] of [["C1", C1], ["C2", C2]] as const) {
  const T = run([...SEEN_SPECS, ...FRESH_SYMBOLS], over);
  const X = new Map(T.map((t) => [tradeKey(t), t]));
  const priority = (t: { sym: string; signalDate: string }) => X.get(tradeKey(t))!.costR;
  for (const u of [U10, U20, U28]) {
    const tu = T.filter((t) => u.pairs[t.sym]);
    const cheap = throughput(u, tu, priority);
    const rnd = throughputRandom(u, tu);
    const roll = rolling(u, tu, { ...LIVE_CFG, priority });
    portfolio[`${mName}·${u.name}`] = { cheap, rnd, roll };
    console.log(`  ${mName} ${u.name}: billigst først ${cheap.perYear.toFixed(1)}/år × ${fmtR(cheap.expR)} = ${cheap.rPerYear.toFixed(2)} R/år · tilfældig ${rnd.rPerYear.toFixed(2)} R/år [${rnd.p10.toFixed(2)}…${rnd.p90.toFixed(2)}] · funded ≤1/2/3 år ${pc(roll.w1)} ${pc(roll.w2)} ${pc(roll.w3)} · brud ${roll.breaches}/${roll.breachesX}`);
  }
}

writeFileSync(
  join(ROOT, "research", "results-round3.json"),
  JSON.stringify({ protocolHash: sealed, barsHash, generated: new Date().toISOString(), T1: { ...T1, perPair, add: t1Add }, T2: { c2Fresh: S2, pairedFresh: pFresh, pairedSeen: pSeen, pairedAll: pAll, conditions: cond, adopt: t2Adopt }, holm: { T1: h1, T2: h2 }, secondary: { oosC1: oos1, oosC2: oos2, cheapFresh: cheapF, dearFresh: dearF }, portfolio }, null, 1),
);
console.log("\nskrev research/results-round3.json");

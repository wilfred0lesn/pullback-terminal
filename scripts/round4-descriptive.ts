// Round 4 · DESCRIPTIVE figures outside the gates (head-master's additions, after the freeze):
// (a) C1 with LIVE sizing (simulatePortfolio LIVE_CFG + funded payouts) on NY bars 2020–26 and TD-spliced 2014–26;
// (b) expected time to a decision (Wald E[N]) for the LAB candidates and the C1 forward monitor.
// Nothing here feeds the selection; the in-sample is frozen. Run: npx tsx scripts/round4-descriptive.ts
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { LIVE_SYMBOLS } from "../src/lib/config";
import { expectedSampleSize } from "../src/lib/quant/forward/monitor";
import { cleanTd, finalize, splice, type Panel } from "../src/lib/quant/round4/data";
import { normCdf } from "../src/lib/research/inference";
import { costPips, liveC1Metrics, PAIRS28, R, waldEN } from "./round4-common";
import { tradesFor } from "./round3-lib";

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
if (!existsSync(R("research/round4-frozen.json"))) throw new Error("run only after the freeze");
const rl = JSON.parse(readFileSync(R("research/round4-runlog.json"), "utf8"));
rl.runs.push({ utc: new Date().toISOString(), purpose: "Deskriptiv (uden for gates, efter frysning): C1 med live-sizing + Wald E[N] for LAB", freeze: false, scripts: { "scripts/round4-descriptive.ts": sha(R("scripts/round4-descriptive.ts")), "scripts/round4-common.ts": sha(R("scripts/round4-common.ts")), "src/lib/research/portfolio.ts": sha(R("src/lib/research/portfolio.ts")) } });
writeFileSync(R("research/round4-runlog.json"), JSON.stringify(rl, null, 2) + "\n");

const COST = costPips();
const specs = LIVE_SYMBOLS;
const nyAll: Panel = { ...JSON.parse(readFileSync(R(".data/bars.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-holdout.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-fresh.json"), "utf8")) };
const strip = (p: Panel) => Object.fromEntries(Object.entries(p).map(([s, b]) => [s, b.map((x) => ({ d: x.d, o: x.o, h: x.h, l: x.l, c: x.c }))]));
const ny = strip(nyAll);
const raw: Panel = {};
for (const s of PAIRS28) raw[s] = JSON.parse(readFileSync(R(`.data/td-daily/insample/${s}.json`), "utf8")).bars;
const spliced = finalize(splice(cleanTd(raw).panel, nyAll).panel).panel;

const run = (bars: Panel, from: string, to: string) => {
  const b = Object.fromEntries(specs.map((s) => [s.sym, bars[s.sym]]));
  const trades = specs.flatMap((s) => tradesFor(s, b[s.sym], COST, {}));
  return liveC1Metrics(specs, b, trades, from, to);
};
const live = {
  note: "C1 som i dag (runEngine, protokol-omkostninger inkl. symmetrisk swap 0.5 pip som runde 3) med LIVE_CFG-sizing på en 10k-konto, funded-fase med 80 % månedlig udbetaling, gebyr 1.7 % pr. challenge (refunderes ved første udbetaling). Rullende månedsstarter på faktisk historik. Deskriptivt, uden for gates.",
  ny2020_2026: run(ny, "2020-02-03", "2026-11-13"),
  tdSpliced2014_2026: run(spliced, "2014-01-02", "2026-11-13"),
};

// (b) Wald E[N]
const cand = JSON.parse(readFileSync(R("research/round4-candidates.json"), "utf8")).candidates as { id: string; rule: { sprt?: { mu0: number; mu1: number; sigma: number; alpha: number; beta: number }; minPairs?: number; maxLooks: number; threshold: number }; progress: { perYear?: number }; origin: string }[];
const t21 = cand.find((c) => c.id === "R4-T21")!;
const w21 = waldEN(t21.rule.sprt!.mu0, t21.rule.sprt!.mu1, t21.rule.sprt!.sigma, t21.rule.sprt!.alpha, t21.rule.sprt!.beta);
const t15 = cand.find((c) => c.id === "R4-T15")!;
const m15 = /mean\(d\) ([-0-9.]+)R, t ([-0-9.]+), n (\d+)/.exec(t15.origin)!;
const [d15, tIs, nIs] = [Number(m15[1]), Number(m15[2]), Number(m15[3])];
const sd15 = (d15 * Math.sqrt(nIs)) / tIs;
const lastLook = (t15.rule.minPairs ?? 60) + 30 * (t15.rule.maxLooks - 1);
const perYear15 = t15.progress.perYear ?? 48;
const eT = (n: number) => (d15 / sd15) * Math.sqrt(n);
const c1 = expectedSampleSize();
const timeToDecision = {
  "R4-T21": { unit: "måneder", EN_underH1: w21.underH1, EN_underH0: w21.underH0, yearsH1: w21.underH1 / 12, yearsH0: w21.underH0 / 12, note: "SPRT på månedlige afkast (10 % vol): mu1 = 0.062 pp mod σ 2.49 pp er et signal/støj-forhold på 0.025 pr. måned." },
  "R4-T15": { unit: "parrede handler", firstLookAt: t15.rule.minPairs ?? 60, lastLookAt: lastLook, perYear: perYear15, yearsFirstLook: (t15.rule.minPairs ?? 60) / perYear15, yearsLastLook: lastLook / perYear15, expectedTAtLastLookIfInSampleEffectIsReal: eT(lastLook), approxPowerAtLastLook: normCdf(eT(lastLook) - t15.rule.threshold), note: "Faste kig (60 + 30 pr. kig, højst 5); afgøres senest ved sidste kig. Styrke er en enkelt-kig-tilnærmelse." },
  C1forwardMonitor: { unit: "handler", EN_h0: c1.h0, EN_h1: c1.h1, yearsAt27PerYear_h0: c1.h0 / 27, yearsAt27PerYear_h1: c1.h1 / 27 },
};
const out = { utc: new Date().toISOString(), frozenSha256: sha(R("research/round4-frozen.json")), descriptiveOnly: true, liveSizingC1: live, timeToDecision };
const f = R("research/results-round4-descriptive.json");
writeFileSync(`${f}.tmp`, JSON.stringify(out, null, 2) + "\n");
renameSync(`${f}.tmp`, f);
console.log(JSON.stringify(out, null, 1));

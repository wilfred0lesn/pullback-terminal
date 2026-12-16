// Genskaber C1's samlede out-of-sample-handler (hold-out + friske par, protokol-omkostninger) og skriver
// dem som et lille modul, forward-monitoren sammenligner med. Bruger KUN data fra før forseglingen.
// Kør: npx tsx scripts/forward-benchmark.ts
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FRESH_SYMBOLS, HOLDOUT_SYMBOLS } from "../src/lib/config";
import { loadBars, PROTO, ROOT, tradesFor } from "./round3-lib";

const P3 = JSON.parse(readFileSync(join(ROOT, "research", "protocol-round3.json"), "utf8"));
const ALL = { ...loadBars("bars-holdout.json"), ...loadBars("bars-fresh.json") };
const COSTS: Record<string, number> = { ...PROTO.costs.spreadCommissionPipsPerSide, ...P3.costs.spreadCommissionPipsPerSide };
const trades = [...HOLDOUT_SYMBOLS, ...FRESH_SYMBOLS]
  .flatMap((s) => tradesFor(s, ALL[s.sym], COSTS, {}))
  .sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : a.sym < b.sym ? -1 : 1));
const r = trades.map((t) => +t.r.toFixed(5));
const m = r.reduce((a, x) => a + x, 0) / r.length;
const recorded = JSON.parse(readFileSync(join(ROOT, "research", "results-round3.json"), "utf8")).secondary.oosC1;
if (r.length !== recorded.n || Math.abs(m - recorded.expR) > 1e-4) throw new Error(`afviger fra results-round3.json: n=${r.length} m=${m}`);
const body = JSON.stringify(trades.map((t, i) => [t.sym, t.exitDate, r[i]]));
const hash = createHash("sha256").update(body).digest("hex");
writeFileSync(
  join(ROOT, "src", "lib", "quant", "forward", "oosBenchmark.ts"),
  `// GENERERET af scripts/forward-benchmark.ts — redigér ikke i hånden.
// C1's out-of-sample-handler (10 hold-out + 8 friske par, protokol-omkostninger), kronologisk efter exit.
// Matcher research/results-round3.json → secondary.oosC1 (n ${r.length}, E[R] ${m.toFixed(4)}).
// sha256 af data-arrayet: ${hash}
export const OOS_BENCHMARK_HASH = "${hash}";
/** [par, exitdato, R efter omkostninger] */
export const OOS_BENCHMARK: [string, string, number][] = ${body};
`,
);
console.log(`n=${r.length} m=${m.toFixed(5)} hash=${hash} sidste exit=${trades.at(-1)!.exitDate}`);

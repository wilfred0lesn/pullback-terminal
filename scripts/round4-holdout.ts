// Round 4 · ONE-SHOT hold-out (2001–2011) per research/protocol-round4.json → holdoutVerdict.
// Refuses to run unless the protocol and round4-frozen.json match their seals; logs every run; one look.
// Run: npx tsx scripts/round4-holdout.ts --manifest-sha <backend's sha256 of manifest.json>      (first and only look)
//      … --rerun-crash "<reason>"   (only after a crash; never to change rules)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Panel } from "../src/lib/quant/round4/data";
import { PAIRS28, R } from "./round4-common";
import { evaluateHoldout } from "./round4-holdout-core";

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
const sealed = (json: string, shaFile: string) => readFileSync(R(shaFile), "utf8").trim().split(/\s+/)[0] === sha(R(json));
if (!sealed("research/protocol-round4.json", "research/protocol-round4.sha256")) throw new Error("protocol seal mismatch");
if (!existsSync(R("research/round4-frozen.json")) || !sealed("research/round4-frozen.json", "research/round4-frozen.sha256")) throw new Error("round4-frozen.json missing or not matching its seal");
if (!sealed("research/round4-candidates.json", "research/round4-candidates.sha256")) throw new Error("round4-candidates.json does not match its seal");
const mIdx = process.argv.indexOf("--manifest-sha");
const manifestSha = mIdx >= 0 ? process.argv[mIdx + 1] : "";
if (!/^[0-9a-f]{64}$/.test(manifestSha)) throw new Error("pass backend's manifest sha256 with --manifest-sha <hash>");
if (sha(R(".data/holdout-pre2012/manifest.json")) !== manifestSha) throw new Error("hold-out manifest does not match backend's sha256");
const openedPath = R("research/round4-holdout-opened.json");
const rerun = process.argv.indexOf("--rerun-crash");
const opened = existsSync(openedPath) ? JSON.parse(readFileSync(openedPath, "utf8")) : { runs: [] as unknown[] };
if (opened.runs.length && rerun < 0) throw new Error("hold-out already opened — rerun only with --rerun-crash \"<reason>\"");
const scripts = Object.fromEntries(["scripts/round4-holdout.ts", "scripts/round4-holdout-core.ts", "scripts/round4-common.ts", ...["data", "rates", "costs", "c1", "stream", "strategies", "stats", "ftmo"].map((m) => `src/lib/quant/round4/${m}.ts`)].map((f) => [f, sha(R(f))]));
opened.runs.push({ utc: new Date().toISOString(), reason: rerun >= 0 ? process.argv[rerun + 1] ?? "(no reason)" : "first look", manifestSha, scripts });
writeFileSync(openedPath, JSON.stringify(opened, null, 2) + "\n");

const FROZEN = JSON.parse(readFileSync(R("research/round4-frozen.json"), "utf8"));
const DIR = ".data/holdout-pre2012";
const manifest = JSON.parse(readFileSync(R(`${DIR}/manifest.json`), "utf8"));
const raw: Panel = {};
for (const s of PAIRS28) {
  if (!existsSync(R(`${DIR}/${s}.json`))) continue;
  if (manifest[s]?.sha256 && manifest[s].sha256 !== sha(R(`${DIR}/${s}.json`))) throw new Error(`${s}: file does not match backend manifest`);
  const bars = JSON.parse(readFileSync(R(`${DIR}/${s}.json`), "utf8")).bars as Panel[string];
  if (bars.some((b) => b.d >= "2012-01-01")) throw new Error(`${s}: hold-out contains dates ≥ 2012`);
  raw[s] = bars;
}
const out = { protocolSha256: sha(R("research/protocol-round4.json")), frozenSha256: sha(R("research/round4-frozen.json")), manifestSha, ...evaluateHoldout(raw, FROZEN) };
const f = R("research/results-round4-holdout.json");
writeFileSync(`${f}.tmp`, JSON.stringify(out, null, 1) + "\n");
renameSync(`${f}.tmp`, f);
console.log("hold-out written; verdict:", JSON.stringify(out.verdict));

// Round 4 · DESCRIPTIVE export for /lab (3D Sharpe surface): 12-month rolling annualised Sharpe of each stream's
// daily returns at every month-end, in-sample spliced data, same streams/costs as the frozen run (no new trials).
// Run: npx tsx scripts/round4-surface.ts && npm test
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cleanTd, commonCalendar, finalize, splice, type Panel } from "../src/lib/quant/round4/data";
import { sharpe } from "../src/lib/quant/round4/stats";
import { monthEnds } from "../src/lib/quant/round4/stream";
import { buildAll, costPips, FAMILIES, IDS, loadRates, PAIRS28, R } from "./round4-common";
import { labBars } from "./lab-bars";

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
if (!existsSync(R("research/round4-frozen.json"))) throw new Error("run only after the freeze");
const frozen = JSON.parse(readFileSync(R("research/round4-frozen.json"), "utf8"));
// Routine LAB refreshes log to research/lab-runlog.json (operational, not trials); research/round4-runlog.json stays the research audit trail.
const LOG = R("research/lab-runlog.json");
const rl = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { title: "LAB · driftslog (deskriptive eksporter og statusberegninger; ingen forsøg, tæller ikke i N)", runs: [] as unknown[] };
rl.runs.push({ utc: new Date().toISOString(), purpose: "descriptive export: lab-surface.json (12m rullende Sharpe, research-data + forward-bars, samme strømme som frysningen)", scripts: { "scripts/round4-surface.ts": sha(R("scripts/round4-surface.ts")), "scripts/round4-common.ts": sha(R("scripts/round4-common.ts")), "scripts/lab-bars.ts": sha(R("scripts/lab-bars.ts")) } });
writeFileSync(`${LOG}.tmp`, JSON.stringify(rl, null, 2) + "\n");
renameSync(`${LOG}.tmp`, LOG);

const raw: Panel = {};
for (const s of PAIRS28) raw[s] = JSON.parse(readFileSync(R(`.data/td-daily/insample/${s}.json`), "utf8")).bars;
const nyAll: Panel = labBars(); // research bars + forward bars from scripts/lab-refresh.ts
const panel = finalize(splice(cleanTd(raw).panel, nyAll).panel).panel;
const cal = commonCalendar(panel);
const E0 = cal.findIndex((d) => d >= "2014-01-02");
const B = buildAll(panel, cal, { costPips: costPips(), stopSlipPips: 0.5, markup: 1.5, rates: loadRates(), signalLag: 2 }, { f6bPartner: frozen.f6bPartner, e0: E0, e1: cal.length - 1 });

const LABELS: Record<string, string> = {
  T01: "C1 (lag)", T02: "TSMOM 1m", T03: "TSMOM 3m", T04: "TSMOM 12m", T05: "TSMOM blend", T06: "Carry HML3", T07: "Carry HML2", T08: "Dollar carry",
  T09: "Carry + trend 12m", T10: "Carry + trend 3m", T11: "Carry/TSMOM 50/50", T12: "XS-mom 1m", T13: "XS-mom 3m", T14: "XS-mom 12m",
  T15: "C1 vol-styret", T16: "TSMOM 12m vol-styret", T17: "Carry vol-styret", T18: "Carry+trend vol-styret", T19: "XS-mom vol-styret",
  T20: "Ensemble F6a", T21: `C1 + ${frozen.f6bPartner}`, T22: "C1 på 28 par", T23: "Vol-filtreret carry", CTRL: "C1 som i dag",
};
const famOf = (id: string) => (id === "CTRL" ? "F0" : Object.entries(FAMILIES).find(([, ids]) => ids.includes(id))![0]);
const me = monthEnds(cal).filter((t) => cal[t].slice(0, 7) >= "2015-01" && cal[t].slice(0, 7) < cal.at(-1)!.slice(0, 7)); // through the last COMPLETE month
const ids = [...IDS, "CTRL"];
// T22 trades all 28 pairs, but forward bars exist only for the 20 live pairs (Supabase daily_bars): stop T22 at the
// last day all 28 have data, so its window never silently shrinks to 20 pairs. Every other stream uses only the 20 live pairs.
const all28 = PAIRS28.reduce((m, s) => { const d = panel[s].at(-1)!.d; return d < m ? d : m; }, "9999-12-31");
const sharpe12 = ids.map((id) => {
  const s = B.streams[id];
  const first = s.active.findIndex((a) => a === 1);
  return me.map((t) => {
    const from = t - 251;
    if (first < 0 || from < first) return null;
    if (id === "T22" && cal[t] > all28) return null;
    const v = sharpe(s.ret.subarray(from, t + 1));
    return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
  });
});
const out = { asOf: cal.at(-1)!, window: "12m rolling", months: me.map((t) => cal[t].slice(0, 7)), streams: ids.map((id) => ({ id, family: famOf(id), label: LABELS[id] })), sharpe12 };
const body = JSON.stringify(out) + "\n";
if (body.length > 100_000) throw new Error(`lab-surface.json too large: ${body.length} bytes`);
const f = R("research/lab-surface.json");
writeFileSync(`${f}.tmp`, body);
renameSync(`${f}.tmp`, f);
console.log(`lab-surface.json: ${ids.length} streams × ${out.months.length} months, ${body.length} bytes`);

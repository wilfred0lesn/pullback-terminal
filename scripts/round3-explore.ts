// Runde 3 · udforskning på de 20 ALLEREDE SETE par (in-sample). Bruges kun til at danne hypoteser;
// alt herfra skal bekræftes én gang på friske par (research/protocol-round3.json).
// Kør:  npx tsx scripts/round3-explore.ts diag | variants

import { fmtR, LIVE_CFG, loadBars, mean, pc, pf, PROTO, rolling, SEEN_SPECS, tradesFor, tStat, universe, YEAR_MS, END, type XTrade } from "./round3-lib";
import { SYMBOLS, type EngineParams } from "../src/lib/config";

const ALL = { ...loadBars("bars.json"), ...loadBars("bars-holdout.json") };
const COSTS: Record<string, number> = PROTO.costs.spreadCommissionPipsPerSide;
const U20 = universe("20 par", SEEN_SPECS, ALL, "2020-06", "2024-11");
const U10 = universe("10 par", SYMBOLS, ALL, "2013-06", "2024-11");

const all = (over: Partial<EngineParams> = {}, specs = SEEN_SPECS): XTrade[] => specs.flatMap((s) => tradesFor(s, ALL[s.sym], COSTS, over));
const line = (name: string, x: number[]) => `${name.padEnd(34)} n ${String(x.length).padStart(4)} · E[R] ${fmtR(mean(x))} · PF ${pf(x).toFixed(2)} · t ${tStat(x).toFixed(2)}`;

const mode = process.argv[2] ?? "diag";

if (mode === "diag") {
  const T = all();
  console.log(line("C1, alle 20 par", T.map((t) => t.r)));
  const bucket = (name: string, key: (t: XTrade) => string | number) => {
    console.log(`\n── ${name}`);
    const m = new Map<string | number, XTrade[]>();
    for (const t of T) {
      const k = key(t);
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    for (const [k, v] of [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const days = mean(v.map((t) => t.bars));
      console.log(`  ${line(String(k), v.map((t) => t.r))} · ${days.toFixed(1)} dage · R/dag ${(mean(v.map((t) => t.r)) / days).toFixed(4)}`);
    }
  };
  const q = (x: number, cuts: number[], lab: string[]) => lab[cuts.filter((c) => x >= c).length];
  bucket("Exit-årsag", (t) => t.reason);
  bucket("Dage i handlen", (t) => (t.bars <= 2 ? "1-2" : t.bars <= 4 ? "3-4" : t.bars <= 6 ? "5-6" : t.bars <= 8 ? "7-8" : "9+"));
  bucket("Retning", (t) => (t.side > 0 ? "long" : "short"));
  bucket("Trendstyrke |score|", (t) => q(t.regAbs, [0.45, 0.6, 0.75], ["0.30-0.45", "0.45-0.60", "0.60-0.75", "0.75+"]));
  bucket("Pullback-dybde |z|", (t) => q(t.zAbs, [1.75, 2.0, 2.5], ["1.50-1.75", "1.75-2.00", "2.00-2.50", "2.50+"]));
  bucket("Signalbarens range / ATR", (t) => q(t.barRange, [0.8, 1.2, 1.6], ["<0.8", "0.8-1.2", "1.2-1.6", "1.6+"]));
  bucket("ATR5/ATR20", (t) => q(t.volRatio, [0.9, 1.1, 1.3], ["<0.9", "0.9-1.1", "1.1-1.3", "1.3+"]));
  bucket("Omkostning i R (tur/retur)", (t) => q(t.costR, [0.015, 0.025, 0.035], ["<0.015", "0.015-0.025", "0.025-0.035", "0.035+"]));
  bucket("Ugedag for signal", (t) => t.dow);
  bucket("År", (t) => t.entryDate.slice(0, 4));
  bucket("Par", (t) => t.sym);

  // Udnyttelse af den ene plads
  for (const u of [U20, U10]) {
    const tr = all({}, u.specs).filter((t) => t.entryDate >= `${u.first}-01`);
    const yrs = (Date.parse(END) - Date.parse(`${u.first}-01`)) / YEAR_MS;
    const r = rolling(u, tr, LIVE_CFG, false);
    const busy = new Set<string>();
    console.log(`\n${u.name}: signaler ${(tr.length / yrs).toFixed(1)}/år · taget ${r.takenPerYear.toFixed(1)}/år (E[R] ${fmtR(r.takenExpR)}) · funded ≤1/2/3 år ${pc(r.w1)} ${pc(r.w2)} ${pc(r.w3)}`);
    void busy;
  }
}

if (mode === "variants") {
  // Hver variant ændrer ÉN ting. Vurderes på handler (E[R], R pr. dag) og på rullende challenge-starter med live-reglerne.
  type V = { name: string; over?: Partial<EngineParams>; filter?: (t: XTrade) => boolean };
  const variants: V[] = [
    { name: "C1 (nu)" },
    { name: "tidsstop 8", over: { maxBars: 8 } },
    { name: "tidsstop 6", over: { maxBars: 6 } },
    { name: "tidsstop 5", over: { maxBars: 5 } },
    { name: "tidsstop 4", over: { maxBars: 4 } },
    { name: "tidsstop 15", over: { maxBars: 15 } },
    { name: "exit SMA5", over: { exitLen: 5 } },
    { name: "exit SMA10", over: { exitLen: 10 } },
    { name: "stop 1.5 ATR", over: { stopAtr: 1.5 } },
    { name: "stop 2.5 ATR", over: { stopAtr: 2.5 } },
    { name: "stop 3.0 ATR", over: { stopAtr: 3.0 } },
    { name: "z 1.25", over: { zIn: 1.25 } },
    { name: "z 1.75", over: { zIn: 1.75 } },
    { name: "z 2.0", over: { zIn: 2.0 } },
    { name: "trend 0.2", over: { regimeThr: 0.2 } },
    { name: "trend 0.4", over: { regimeThr: 0.4 } },
    { name: "trend 0.5", over: { regimeThr: 0.5 } },
    { name: "filter: bar-range < 1.6 ATR", filter: (t) => t.barRange < 1.6 },
    { name: "filter: bar-range ≥ 0.8 ATR", filter: (t) => t.barRange >= 0.8 },
    { name: "filter: ATR5/ATR20 < 1.3", filter: (t) => t.volRatio < 1.3 },
    { name: "filter: omkostning < 0.035R", filter: (t) => t.costR < 0.035 },
    { name: "filter: ikke fredag", filter: (t) => t.dow !== 5 },
    { name: "filter: |z| < 2.5", filter: (t) => t.zAbs < 2.5 },
  ];
  console.log("variant".padEnd(30), "n".padStart(4), " E[R]".padEnd(9), "PF".padEnd(5), "t".padEnd(5), "dage", " R/dag ", "| 20 par: tag/år  ≤1  ≤2  ≤3  tid3 brud | 10 par: ≤2  ≤3  tid3 brud");
  for (const v of variants) {
    const tr = all(v.over).filter(v.filter ?? (() => true));
    const rs = tr.map((t) => t.r);
    const days = mean(tr.map((t) => t.bars));
    const a = rolling(U20, tr.filter((t) => U20.pairs[t.sym]), LIVE_CFG);
    const b = rolling(U10, tr.filter((t) => U10.pairs[t.sym]), LIVE_CFG);
    console.log(
      v.name.padEnd(30),
      String(rs.length).padStart(4),
      fmtR(mean(rs)).padEnd(9),
      pf(rs).toFixed(2).padEnd(5),
      tStat(rs).toFixed(2).padEnd(5),
      days.toFixed(1).padStart(4),
      (mean(rs) / days).toFixed(4).padStart(7),
      `|          ${a.takenPerYear.toFixed(1).padStart(5)} ${pc(a.w1)} ${pc(a.w2)} ${pc(a.w3)} ${a.meanCapped3.toFixed(2)} ${a.breaches}/${a.breachesX}  |        ${pc(b.w2)} ${pc(b.w3)} ${b.meanCapped3.toFixed(2)} ${b.breaches}/${b.breachesX}`,
    );
  }
}

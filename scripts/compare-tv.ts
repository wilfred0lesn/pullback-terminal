// Diagnose: sammenlign terminalens værdier med TradingView-scanneren (OANDA) for én dag.
// Viser hvor meget fejltick-filteret og klipningen af rollover-timen betyder.
// Kør:  npx tsx scripts/compare-tv.ts

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, SYMBOLS } from "../src/lib/config";
import { aggregateDays, type HourBar } from "../src/lib/data/aggregate";
import { cleanUniverse } from "../src/lib/data/clean";
import { nextBarTriggers, runEngine } from "../src/lib/quant/engine";

const ROOT = join(import.meta.dirname, "..");
const DAY = process.argv[2] ?? "2026-11-13";

// TradingView-scanneren ved close fre 13. nov 2026 (skærmbillede fra brugeren)
const TV_Z: Record<string, number> = {
  EURUSD: -1.96, GBPUSD: -2.01, USDJPY: 1.02, AUDUSD: -2.43, USDCAD: 2.31,
  USDCHF: 2.48, NZDUSD: -1.23, EURJPY: -0.89, GBPJPY: -0.83, EURGBP: -0.21,
};
// Strategi-panelet på EURGBP: 0.05 lot = $40.93 risiko; trigger næste bar
const TV_EURGBP = { riskPerLot: 40.93 / 0.05, shortTrig: 0.83722 };

function loadTd(sym: string): HourBar[] {
  const dir = join(ROOT, ".data", "raw", "td", sym);
  if (!existsSync(dir)) return [];
  const map = new Map<number, HourBar>();
  for (const f of readdirSync(dir).sort()) {
    if (!/^p\d+\.json$/.test(f)) continue;
    for (const b of JSON.parse(readFileSync(join(dir, f), "utf8")) as HourBar[]) map.set(b.t, b);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

const raw: Record<string, HourBar[]> = {};
for (const s of SYMBOLS) raw[s.sym] = loadTd(s.sym);
const cleaned = cleanUniverse(raw, SYMBOLS).bars;

console.log(`Sammenligning med TradingView ved close ${DAY}\n`);
const variants: [string, Record<string, HourBar[]>, boolean][] = [
  ["rå timebars", raw, false],
  ["fejltick-filter", cleaned, false],
  ["fejltick-filter + rollover klippet (produktion)", cleaned, true],
];
for (const [name, src, clip] of variants) {
  let errSum = 0;
  let n = 0;
  const parts: string[] = [];
  let gbpusd = NaN;
  let eg: { atr: number; trig: number } | null = null;
  for (const s of SYMBOLS) {
    const bars = aggregateDays(src[s.sym], { clipRollover: clip }).filter((b) => b.d <= DAY);
    if (!bars.length || bars[bars.length - 1].d !== DAY) continue;
    const res = runEngine(s.sym, bars, s.pip, DEFAULT_PARAMS);
    const i = bars.length - 1;
    const z = res.z[i];
    errSum += Math.abs(z - TV_Z[s.sym]);
    n++;
    parts.push(`${s.sym} ${z >= 0 ? "+" : ""}${z.toFixed(2)}/${TV_Z[s.sym] >= 0 ? "+" : ""}${TV_Z[s.sym].toFixed(2)}`);
    if (s.sym === "GBPUSD") gbpusd = bars[i].c;
    if (s.sym === "EURGBP") eg = { atr: res.atr[i], trig: nextBarTriggers(bars, res, DEFAULT_PARAMS).shortTrig };
  }
  console.log(`── ${name} ── gns. |z − TV| = ${(errSum / n).toFixed(3)}`);
  console.log("   " + parts.join(" · "));
  if (eg) {
    const rpl = DEFAULT_PARAMS.stopAtr * eg.atr * gbpusd * 100000;
    console.log(
      `   EURGBP: ATR ${(eg.atr / 0.0001).toFixed(1)} pips · risiko/lot $${rpl.toFixed(0)} (TV $${TV_EURGBP.riskPerLot.toFixed(0)}) · sælg-trigger ${eg.trig.toFixed(5)} (TV ${TV_EURGBP.shortTrig})`,
    );
  }
}

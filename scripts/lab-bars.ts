// NY-17 bars for the LAB scripts: the frozen research files plus .data/bars-forward.json (written by
// scripts/lab-refresh.ts from Supabase daily_bars). Forward bars are only appended AFTER each symbol's last
// research bar, so the sealed/frozen history is never altered.
import { existsSync, readFileSync } from "node:fs";
import type { Panel } from "../src/lib/quant/round4/data";
import { R } from "./round4-common";

export const FORWARD_FILE = ".data/bars-forward.json";

/** bars.json + bars-holdout.json + bars-fresh.json (as the frozen runs used them). */
export function researchBars(): Panel {
  return { ...JSON.parse(readFileSync(R(".data/bars.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-holdout.json"), "utf8")), ...JSON.parse(readFileSync(R(".data/bars-fresh.json"), "utf8")) };
}

/** Research bars with forward bars appended (strictly later dates only). */
export function labBars(): Panel {
  const base = researchBars();
  if (!existsSync(R(FORWARD_FILE))) return base;
  const fwd: Panel = JSON.parse(readFileSync(R(FORWARD_FILE), "utf8")).bars ?? {};
  const out: Panel = { ...base };
  for (const [s, bars] of Object.entries(fwd)) {
    const last = base[s]?.at(-1)?.d ?? "0000-00-00";
    out[s] = [...(base[s] ?? []), ...bars.filter((b) => b.d > last)];
  }
  return out;
}

// Skriver begge TradingView-scripts fra generatoren til pine/ (standardkonto, C1, alle live-par).
// Logikken er identisk med PINE-SCRIPTS-knappen; kun kontoens input-standardværdier afviger
// (knappen bruger den aktive kontos indstillinger og balance).
// Kør: npx tsx scripts/gen-pine.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { COST_PIPS, DEFAULT_ACCOUNT, DEFAULT_PARAMS, LIVE_SYMBOLS, REALISM } from "../src/lib/config";
import { pineVersion, scannerScript, strategyScript, type PineInput } from "../src/lib/pine";

const input: PineInput = {
  params: DEFAULT_PARAMS,
  account: DEFAULT_ACCOUNT,
  accountName: "Standardkonto",
  symbols: LIVE_SYMBOLS,
  costPips: COST_PIPS,
  swapPipsPerNight: REALISM.swapPipsPerNight,
  stopSlipPips: REALISM.stopSlipPips,
  generatedAt: new Date().toISOString(),
};
const dir = join(import.meta.dirname, "..", "pine");
writeFileSync(join(dir, "FTMO-QS.pine"), strategyScript(input));
writeFileSync(join(dir, "FTMO-QS-Scanner.pine"), scannerScript(input));
console.log(`skrev pine/FTMO-QS.pine og pine/FTMO-QS-Scanner.pine · ${pineVersion(input)}`);

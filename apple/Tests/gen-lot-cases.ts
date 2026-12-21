// Laver facit til Swift-testene ud fra den rigtige TypeScript. Kør fra repoets rod:
//   npx tsx apple/Tests/gen-lot-cases.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIVE_SYMBOLS } from "../../src/lib/config";
import { calcLots, usdPerUnitFromPrice, type LotInput } from "../../src/lib/lotcalc";
import { isTradingDay, mt5Problem, type Mt5Watch } from "../../src/lib/mt5watch";
import { floorToStep } from "../../src/lib/quant/sizing";

// Fast seed, så filen kun ændrer sig, når reglerne gør
let seed = 20261221;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const between = (a: number, b: number, d: number) => Number((a + (b - a) * rnd()).toFixed(d));
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];

const base: LotInput = { sym: "EURUSD", side: 1, entry: 1.085, stopPips: 50, riskUsd: 100, usdPerUnit: 1, balance: 10000, acctSize: 10000, dayLossPct: 5, maxLossPct: 10, lostToday: 0, lotUnits: 100000, lotStep: 0.01 };
const inputs: LotInput[] = [
  base,
  { ...base, side: -1 },
  { ...base, riskUsd: 4 }, // for lille
  { ...base, riskUsd: 5 }, // præcis mindste lot
  { ...base, riskUsd: 500 }, // tabet når loftet præcis
  { ...base, riskUsd: 495 },
  { ...base, riskUsd: 230 }, // gap over loftet
  { ...base, riskUsd: 225 },
  { ...base, lostToday: 500 },
  { ...base, lostToday: 499.99 },
  { ...base, lostToday: 600 },
  { ...base, lostToday: -1 },
  { ...base, balance: 9000 },
  { ...base, balance: 9110.65 },
  { ...base, balance: 8000 },
  { ...base, entry: 0.004 }, // stop under nul
  { ...base, entry: 0 },
  { ...base, stopPips: 0 },
  { ...base, riskUsd: -5 },
  { ...base, usdPerUnit: 0 },
  { ...base, sym: "XXXYYY" },
  { ...base, sym: "EURNZD" }, // findes i researchen, men handles ikke
  { ...base, lotStep: 0.1 },
  { ...base, lotStep: 0.25 },
  { ...base, lotStep: 1, lotUnits: 1000 },
];
for (const s of LIVE_SYMBOLS) {
  for (let k = 0; k < 15; k++) {
    const entry = s.quote === "JPY" ? between(80, 215, 3) : between(0.5, 2.1, 5);
    const acctSize = pick([10000, 25000, 50000, 100000, 200000]);
    inputs.push({
      sym: s.sym,
      side: rnd() < 0.5 ? 1 : -1,
      entry,
      stopPips: between(5, 200, 1),
      riskUsd: between(0.0002 * acctSize, 0.06 * acctSize, 2),
      usdPerUnit: usdPerUnitFromPrice(s.sym, entry) || (s.quote === "JPY" ? 1 / between(100, 160, 3) : between(0.55, 1.35, 5)),
      balance: between(0.89 * acctSize, 1.12 * acctSize, 2),
      acctSize,
      dayLossPct: pick([3, 5]),
      maxLossPct: pick([6, 10]),
      lostToday: rnd() < 0.5 ? 0 : between(0, 0.055 * acctSize, 2),
      lotUnits: pick([100000, 100000, 100000, 10000]),
      lotStep: pick([0.01, 0.01, 0.01, 0.1, 0.001]),
    });
  }
}

const num = (x: number) => (Number.isFinite(x) ? x : null);
const floors: [number, number][] = [[0.03, 0.01], [0.07, 0.01], [0.29, 0.01], [1.15, 0.01], [0.3, 0.1], [0.7, 0.1], [2.5, 0.5], [0.25, 0.25], [0.8, 0.25], [1.3, 0.25], [7.9, 1], [0.0099999, 0.01], [0, 0.01], [-1, 0.01], [1, 0]];
for (let k = 0; k < 100; k++) floors.push([between(0, 60, 6), pick([0.01, 0.1, 0.001, 1, 0.5, 0.25])]);

const now = Date.UTC(2026, 11, 8, 15, 0, 0);
const w = (o: Partial<Mt5Watch>): Mt5Watch => ({ v: 1, at: now - 60_000, running: true, algo: true, ea: true, ...o });
const watches: (Mt5Watch | null)[] = [null, w({}), w({ at: now - 30 * 60_000 }), w({ at: now - 30 * 60_000 - 1 }), w({ running: false, algo: null, ea: null }), w({ algo: false }), w({ ea: false }), w({ algo: false, ea: false }), w({ algo: null, ea: null }), w({ algo: null, ea: false }), w({ at: now + 5000 })];
// Rundt om midnat dansk tid, weekend, helligdage og begge skift af sommertid
const days = ["2026-12-04T22:59:59Z", "2026-12-04T23:00:00Z", "2026-12-06T22:59:59Z", "2026-12-06T23:00:00Z", "2026-12-24T22:59:59Z", "2026-12-24T23:00:00Z", "2026-12-25T23:00:00Z", "2026-12-31T23:00:00Z", "2027-01-01T12:00:00Z", "2027-01-04T12:00:00Z", "2026-03-27T22:30:00Z", "2026-03-27T23:30:00Z", "2026-03-29T21:59:00Z", "2026-03-29T22:00:00Z", "2026-07-03T21:59:00Z", "2026-07-03T22:00:00Z", "2026-10-25T22:59:00Z", "2026-10-25T23:00:00Z"].map((s) => Date.parse(s));

const out = {
  symbols: LIVE_SYMBOLS.map(({ sym, base, quote, pip, digits }) => ({ sym, base, quote, pip, digits })),
  lots: inputs.map((input) => ({ input, result: calcLots(input) })),
  usdPerUnit: [...LIVE_SYMBOLS.map((s) => s.sym), "XXXYYY"].flatMap((sym) => [1.25, 150.5, 0].map((px) => ({ sym, px, value: num(usdPerUnitFromPrice(sym, px)) }))),
  floors: floors.map(([x, step]) => ({ x, step, value: floorToStep(x, step) })),
  now,
  mt5: watches.map((watch) => ({ watch, problem: mt5Problem(watch, now) })),
  days: days.map((ms) => ({ ms, trading: isTradingDay(ms) })),
};
const file = join(__dirname, "fixtures", "lot-cases.json");
writeFileSync(file, JSON.stringify(out) + "\n");
const count: Record<string, number> = {};
for (const c of out.lots) count[c.result?.status ?? "null"] = (count[c.result?.status ?? "null"] ?? 0) + 1;
console.log(`${out.lots.length} lot-tilfælde`, count);

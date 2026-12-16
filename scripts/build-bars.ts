// Fletter rå timebars (.data/raw) til dagsbars med NY-close og skriver .data/bars.json.
// Validerer overlappet mellem de to kilder og kører backtesten som sundhedstjek.
// Kør:  npx tsx scripts/build-bars.ts

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PARAMS, FRESH_SYMBOLS, HOLDOUT_SYMBOLS, SYMBOLS } from "../src/lib/config";

// "holdout": byg de forseglede hold-out-par (research/protocol.json) UDEN at køre backtesten
// "fresh": de 8 friske par fra runde 3 (research/protocol-round3.json), også uden backtest
const FRESH = process.argv.includes("fresh");
const HOLD = process.argv.includes("holdout") || FRESH;
const SET = FRESH ? FRESH_SYMBOLS : HOLD ? HOLDOUT_SYMBOLS : SYMBOLS;
// Fejltick-filteret bekræfter spikes mod beslægtede par; i hold-out-tilstand bruges alle par som reference
const UNIVERSE = FRESH ? [...SYMBOLS, ...HOLDOUT_SYMBOLS, ...FRESH_SYMBOLS] : HOLD ? [...SYMBOLS, ...HOLDOUT_SYMBOLS] : SYMBOLS;
const OUT_FILE = FRESH ? "bars-fresh.json" : "bars-holdout.json";
import { aggregateDays, isFinal, type DayBar, type HourBar } from "../src/lib/data/aggregate";
import { cleanUniverse } from "../src/lib/data/clean";
import { runEngine } from "../src/lib/quant/engine";
import { perf, pooledTrades } from "../src/lib/quant/stats";
import { nyParts } from "../src/lib/time";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, ".data", "raw");

/** GitHub-datasættet er i MT-servertid (GMT+2/+3 = New York + 7 t). Find UTC. */
function serverToUtc(y: number, m: number, d: number, hh: number): number {
  for (const off of [2, 3]) {
    const t = Date.UTC(y, m - 1, d, hh - off);
    if ((nyParts(t).hh + 7) % 24 === hh) return t;
  }
  return Date.UTC(y, m - 1, d, hh - 2);
}

function loadGithub(sym: string, scale: number): HourBar[] {
  const file = join(RAW, "github", `${sym}h1.csv`);
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split("\n");
  const out: HourBar[] = [];
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(",");
    if (p.length < 5) continue;
    const y = Number(p[0].slice(0, 4));
    const mo = Number(p[0].slice(5, 7));
    const d = Number(p[0].slice(8, 10));
    const hh = Number(p[0].slice(11, 13));
    const o = Number(p[1]) / scale;
    const h = Number(p[2]) / scale;
    const l = Number(p[3]) / scale;
    const c = Number(p[4]) / scale;
    if (!(o > 0 && h >= l && l > 0 && c > 0) || !Number.isFinite(hh)) continue;
    out.push({ t: serverToUtc(y, mo, d, hh), o, h, l, c });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

function loadTd(sym: string): HourBar[] {
  const dir = join(RAW, "td", sym);
  if (!existsSync(dir)) return [];
  const map = new Map<number, HourBar>();
  for (const f of readdirSync(dir)) {
    if (!/^p\d+\.json$/.test(f)) continue;
    for (const b of JSON.parse(readFileSync(join(dir, f), "utf8")) as HourBar[]) map.set(b.t, b);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

const med = (a: number[]) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

const now = Date.now();
const out: Record<string, { d: string; o: number; h: number; l: number; c: number; n: number; src: string }[]> = {};
const results = [];

// Rå timebars for alle par; Twelve Data renses for fejlticks med GitHub-serierne som ekstra reference
const ghHours: Record<string, HourBar[]> = {};
const tdHoursRaw: Record<string, HourBar[]> = {};
for (const spec of UNIVERSE) {
  ghHours[spec.sym] = loadGithub(spec.sym, spec.quote === "JPY" ? 1e3 : 1e5);
  tdHoursRaw[spec.sym] = loadTd(spec.sym);
}
const cleanedTd = cleanUniverse(tdHoursRaw, UNIVERSE, undefined, ghHours);
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");
console.log(`Fejltick-filter: ${cleanedTd.clipped.length} væger klippet i Twelve Data-timebars`);
for (const spec of SET) {
  const c = cleanedTd.clipped.filter((x) => x.sym === spec.sym).sort((a, b) => b.mult - a.mult);
  if (c.length) console.log(`   ${spec.sym}: ${c.length} · ` + c.slice(0, 4).map((x) => `${stamp(x.t)} ${x.side} ${x.from}→${x.to.toFixed(spec.digits)} (${x.mult.toFixed(0)}×)`).join(" ; "));
}
console.log();

for (const spec of SET) {
  const gh = aggregateDays(ghHours[spec.sym]);
  const td = aggregateDays(cleanedTd.bars[spec.sym]).filter((d) => isFinal(d, now));
  const ghMap = new Map(gh.map((d) => [d.d, d]));

  // Overlap-validering (dage med fuld session i begge kilder)
  const common = td.filter((d) => ghMap.has(d.d) && d.nHours >= 22 && ghMap.get(d.d)!.nHours >= 22);
  const diff = (k: "o" | "h" | "l" | "c") => med(common.map((d) => Math.abs(d[k] - ghMap.get(d.d)![k]) / spec.pip));
  const rngTd = common.reduce((s, d) => s + (d.h - d.l), 0) / Math.max(1, common.length) / spec.pip;
  const rngGh = common.reduce((s, d) => s + (ghMap.get(d.d)!.h - ghMap.get(d.d)!.l), 0) / Math.max(1, common.length) / spec.pip;

  // Flet: GitHub til og med dets sidste hele uge, derefter Twelve Data
  const ghLast = gh.length ? gh[gh.length - 1].d : "";
  const ghCut = gh.length ? gh[Math.max(0, gh.length - 6)].d : ""; // drop de sidste dage (kan være ufuldstændige)
  const merged: DayBar[] = [];
  const src: string[] = [];
  for (const d of gh) {
    if (d.d <= ghCut && d.nHours >= 4) {
      merged.push(d);
      src.push("dukascopy-gh");
    }
  }
  for (const d of td) {
    if (d.d > ghCut && d.nHours >= 4) {
      merged.push(d);
      src.push("twelvedata");
    }
  }
  // Huller i dagsrækken
  let gaps = 0;
  for (let i = 1; i < merged.length; i++) {
    const dt = (Date.parse(merged[i].d) - Date.parse(merged[i - 1].d)) / 86400000;
    if (dt > 4) gaps++;
  }
  out[spec.sym] = merged.map((d, i) => ({
    d: d.d,
    o: +d.o.toFixed(spec.digits),
    h: +d.h.toFixed(spec.digits),
    l: +d.l.toFixed(spec.digits),
    c: +d.c.toFixed(spec.digits),
    n: d.nHours,
    src: src[i],
  }));

  if (HOLD) {
    console.log(`${spec.sym}  dage ${String(merged.length).padStart(5)}  ${merged[0]?.d ?? "–"} → ${merged[merged.length - 1]?.d ?? "–"}  (gh til ${ghLast || "–"}, huller ${gaps})  overlap n=${common.length} |Δ| pips o/h/l/c ${diff("o").toFixed(1)}/${diff("h").toFixed(1)}/${diff("l").toFixed(1)}/${diff("c").toFixed(1)}  ·  backtest ikke kørt (forseglet)`);
    continue;
  }
  const res = runEngine(spec.sym, merged, spec.pip, { ...DEFAULT_PARAMS, btStart: "2004-01-01" });
  results.push(res);
  const st = perf(res.trades.filter((t) => t.counted));
  console.log(
    `${spec.sym}  dage ${String(merged.length).padStart(5)}  ${merged[0]?.d ?? "–"} → ${merged[merged.length - 1]?.d ?? "–"}` +
      `  (gh til ${ghLast || "–"}, huller ${gaps})` +
      `  overlap n=${common.length} |Δ| pips o/h/l/c ${diff("o").toFixed(1)}/${diff("h").toFixed(1)}/${diff("l").toFixed(1)}/${diff("c").toFixed(1)}` +
      ` range td/gh ${rngTd.toFixed(1)}/${rngGh.toFixed(1)}` +
      `  ·  BT n=${st.n} win ${st.winPct.toFixed(0)}% E[R] ${st.expR >= 0 ? "+" : ""}${st.expR.toFixed(3)} PF ${st.pf.toFixed(2)}`,
  );
}

if (HOLD) {
  writeFileSync(join(ROOT, ".data", OUT_FILE), JSON.stringify(out));
  console.log(`skrev .data/${OUT_FILE} (${Object.values(out).reduce((s, a) => s + a.length, 0)} dagsbars) — stadig forseglet`);
  process.exit(0);
}
const all = pooledTrades(results);
const st = perf(all);
const pre = perf(all.filter((t) => t.exitDate < "2020-01-01"));
const post = perf(all.filter((t) => t.exitDate >= "2020-01-01"));
const line = (name: string, s: ReturnType<typeof perf>) =>
  console.log(
    `${name.padEnd(12)} n=${s.n}  win ${s.winPct.toFixed(1)}%  E[R] ${s.expR >= 0 ? "+" : ""}${s.expR.toFixed(3)}  PF ${s.pf.toFixed(2)}  ΣR ${s.sumR.toFixed(1)}  maxDD ${s.maxDdR.toFixed(1)}R  ${s.tradesPerYear.toFixed(0)}/år  t=${s.tStat.toFixed(2)}  bars gns/med ${s.avgBars.toFixed(1)}/${s.medBars}`,
  );
console.log("─".repeat(60));
line("PORTEFØLJE", st);
line("  < 2020", pre);
line("  2020+", post);

writeFileSync(join(ROOT, ".data", "bars.json"), JSON.stringify(out));
console.log(`skrev .data/bars.json (${Object.values(out).reduce((s, a) => s + a.length, 0)} dagsbars)`);

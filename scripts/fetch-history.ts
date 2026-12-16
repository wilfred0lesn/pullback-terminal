// Engangs-backfill af rå timebars til .data/raw (caches på disk, så genkørsler ikke bruger credits).
//   1) Åbent datasæt (Apache-2.0): github.com/ejtraderLabs/historical-data  → 2012-11 … 2022-03
//   2) Twelve Data timebars, bladret baglæns                                → 2020-01 … nu
// Kør:  npx tsx scripts/fetch-history.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FRESH_SYMBOLS, HOLDOUT_SYMBOLS, SYMBOLS } from "../src/lib/config";

// --set holdout henter de forseglede hold-out-par (research/protocol.json)
// "fresh" henter de 8 friske par fra runde 3 (research/protocol-round3.json)
const SET = process.argv.includes("fresh") ? FRESH_SYMBOLS : process.argv.includes("holdout") ? HOLDOUT_SYMBOLS : SYMBOLS;
import { fetchHourly, fmtUtc, TwelveDataError } from "../src/lib/data/twelvedata";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, ".data", "raw");
const GH_DIR = join(RAW, "github");
const TD_DIR = join(RAW, "td");
mkdirSync(GH_DIR, { recursive: true });
mkdirSync(TD_DIR, { recursive: true });

function loadEnv() {
  const p = join(ROOT, ".env.local");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
loadEnv();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Par der findes i GitHub-datasættet (NZDUSD mangler)
const GH_PAIRS = new Set(["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "EURJPY", "GBPJPY", "EURGBP", "AUDJPY", "EURCHF"]);
// Twelve Data hentes tilbage hertil for par med GitHub-historik (giver ~3 mdr. overlap til validering)
const TD_FLOOR_WITH_GH = Date.UTC(2021, 11, 1);
const TD_FLOOR_FULL = Date.UTC(2020, 0, 1);

async function fetchGithub() {
  for (const s of SET) {
    if (!GH_PAIRS.has(s.sym)) continue;
    const file = join(GH_DIR, `${s.sym}h1.csv`);
    if (existsSync(file)) {
      console.log(`github ${s.sym}: findes`);
      continue;
    }
    const url = `https://raw.githubusercontent.com/ejtraderLabs/historical-data/main/${s.sym}/${s.sym}h1.csv`;
    const res = await fetch(url);
    if (!res.ok) {
      console.log(`github ${s.sym}: HTTP ${res.status}`);
      continue;
    }
    const text = await res.text();
    writeFileSync(file, text);
    console.log(`github ${s.sym}: ${(text.length / 1e6).toFixed(1)} MB`);
  }
}

async function fetchTd() {
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) throw new Error("TWELVEDATA_API_KEY mangler i .env.local");
  let lastCall = 0;
  for (const s of SET) {
    const dir = join(TD_DIR, s.sym);
    mkdirSync(dir, { recursive: true });
    const floor = GH_PAIRS.has(s.sym) ? TD_FLOOR_WITH_GH : TD_FLOOR_FULL;
    const donePath = join(dir, "_done.json");
    if (existsSync(donePath)) {
      console.log(`td ${s.sym}: færdig (cache)`);
      continue;
    }
    // Genoptag: find ældste allerede hentede side
    const stateP = join(dir, "_state.json");
    let cursor: string | undefined;
    let page = 0;
    if (existsSync(stateP)) {
      const st = JSON.parse(readFileSync(stateP, "utf8")) as { cursor?: string; page: number };
      cursor = st.cursor;
      page = st.page;
    }
    for (;;) {
      // 8 credits/minut på gratisplanen → ét kald hvert 8. sekund
      const wait = lastCall + 8200 - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      let bars;
      try {
        ({ bars } = await fetchHourly(s.td, { apiKey, outputsize: 5000, endDate: cursor }));
      } catch (e) {
        if (e instanceof TwelveDataError && e.code === 429) {
          console.log(`td ${s.sym}: rate limit, venter 65 s`);
          await sleep(65000);
          continue;
        }
        if (e instanceof TwelveDataError && (e.code === 404 || e.code === 400)) {
          console.log(`td ${s.sym}: ikke mere historik (${e.message})`);
          break;
        }
        throw e;
      }
      if (bars.length === 0) break;
      writeFileSync(join(dir, `p${String(page).padStart(3, "0")}.json`), JSON.stringify(bars));
      const first = bars[0].t;
      console.log(`td ${s.sym} side ${page}: ${bars.length} bars ${fmtUtc(first)} → ${fmtUtc(bars[bars.length - 1].t)}`);
      page += 1;
      const next = fmtUtc(first - 1000);
      if (first <= floor || bars.length < 100 || next === cursor) break;
      cursor = next;
      writeFileSync(stateP, JSON.stringify({ cursor, page }));
    }
    writeFileSync(donePath, JSON.stringify({ at: new Date().toISOString(), pages: page }));
  }
}

/** Hent de seneste 5000 timer pr. par igen (opdaterer cachen, fx efter en ny uge). */
async function fetchLatest() {
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) throw new Error("TWELVEDATA_API_KEY mangler i .env.local");
  let lastCall = 0;
  for (const s of SET) {
    const wait = lastCall + 8200 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const { bars } = await fetchHourly(s.td, { apiKey, outputsize: 5000 });
    mkdirSync(join(TD_DIR, s.sym), { recursive: true });
    // p900 sorteres sidst og overskriver derfor ældre (evt. ufærdige) timer med samme tidsstempel
    writeFileSync(join(TD_DIR, s.sym, "p900.json"), JSON.stringify(bars));
    console.log(`td ${s.sym} seneste: ${bars.length} bars → ${fmtUtc(bars[bars.length - 1].t)}`);
  }
}

async function main() {
  const only = process.argv.find((a) => a === "github" || a === "td" || a === "latest");
  if (only === "latest") {
    await fetchLatest();
    console.log("færdig");
    return;
  }
  if (!only || only === "github") await fetchGithub();
  if (!only || only === "td") await fetchTd();
  console.log("færdig");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

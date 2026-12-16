// LAB refresh: pulls FINAL daily bars for the 20 live pairs from Supabase daily_bars (read only), writes them to
// .data/bars-forward.json, then re-runs scripts/lab-evaluate.ts and scripts/round4-surface.ts.
// The research files (.data/bars*.json) are not touched. Afterwards: npm test, then deploy (with the user's yes).
// Run: npx tsx scripts/lab-refresh.ts
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { LIVE_SYMBOLS } from "../src/lib/config";
import { closeTimeMs } from "../src/lib/time";
import { FORWARD_FILE, researchBars } from "./lab-bars";
import { R } from "./round4-common";

const env: Record<string, string> = {};
for (const line of readFileSync(R(".env.local"), "utf8").split("\n")) {
  const i = line.indexOf("=");
  if (i > 0 && !line.trimStart().startsWith("#")) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, "");
}
const url = process.env.SUPABASE_URL ?? env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY missing");
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const base = researchBars();
const syms = LIVE_SYMBOLS.map((s) => s.sym);
const from = syms.reduce((m, s) => {
  const d = base[s]?.at(-1)?.d ?? "0000-00-00";
  return d < m ? d : m;
}, "9999-12-31");
const now = Date.now();
// Final = 60 min after 17:00 NY with a (nearly) full day of hours, or 6 h after close regardless (holidays, short days)
const FINAL_MARGIN_MS = 60 * 60_000;
const LATE_MS = 6 * 3600_000;
const isFinalRow = (r: { d: string; n_hours: number | null }) => {
  const close = closeTimeMs(r.d);
  return now >= close + LATE_MS || (now >= close + FINAL_MARGIN_MS && (r.n_hours ?? 0) >= 23);
};

type Row = { symbol: string; d: string; o: number; h: number; l: number; c: number; n_hours: number | null; source: string };
type Bar = { d: string; o: number; h: number; l: number; c: number; n: number | null; src: string };

async function fetchRows(): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await sb.from("daily_bars").select("symbol,d,o,h,l,c,n_hours,source").in("symbol", syms).gt("d", from).order("d").order("symbol").range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(`daily_bars: ${error.message}`);
    rows.push(...(data as Row[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

function run(rows: Row[]) {
  const bars: Record<string, Bar[]> = {};
  let skippedOpen = 0;
  for (const r of rows) {
    const last = base[r.symbol]?.at(-1)?.d ?? "0000-00-00";
    if (r.d <= last) continue;
    if (!isFinalRow(r)) {
      skippedOpen++;
      continue;
    }
    if (![r.o, r.h, r.l, r.c].every((v) => Number.isFinite(v) && v > 0) || r.h < r.l) throw new Error(`bad bar ${r.symbol} ${r.d}`);
    (bars[r.symbol] ??= []).push({ d: r.d, o: r.o, h: r.h, l: r.l, c: r.c, n: r.n_hours, src: r.source });
  }
  const missing = syms.filter((s) => !bars[s]?.length);
  const asOf = Object.values(bars).reduce((m, b) => (b.at(-1)!.d > m ? b.at(-1)!.d : m), "0000-00-00");
  const f = R(FORWARD_FILE);
  writeFileSync(`${f}.tmp`, JSON.stringify({ fetchedUtc: new Date(now).toISOString(), source: "supabase daily_bars", from, asOf, bars }) + "\n");
  renameSync(`${f}.tmp`, f);
  const total = Object.values(bars).reduce((a, b) => a + b.length, 0);
  console.log(`${FORWARD_FILE}: ${Object.keys(bars).length} pairs, ${total} bars after ${from}, asOf ${asOf}` + (skippedOpen ? `, ${skippedOpen} unfinished bars skipped` : "") + (missing.length ? `, NO new bars: ${missing.join(" ")}` : ""));

  const tsx = R("node_modules/.bin/tsx");
  for (const s of ["scripts/lab-evaluate.ts", "scripts/round4-surface.ts"]) execFileSync(tsx, [R(s)], { stdio: "inherit", cwd: R(".") });
}

fetchRows().then(run, (e) => {
  console.error(e);
  process.exit(1);
});

// Lægger .data/bars.json i Supabase, opretter kontorækken og gemmer et første snapshot.
// Kør:  npx tsx scripts/seed-supabase.ts

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_ACCOUNT } from "../src/lib/config";
import type { Bar } from "../src/lib/quant/engine";
import { buildSnapshot } from "../src/lib/snapshot";

const ROOT = join(import.meta.dirname, "..");
for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY mangler i .env.local");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = { d: string; o: number; h: number; l: number; c: number; n: number; src: string };

async function main() {
  const file = join(ROOT, ".data", "bars.json");
  if (!existsSync(file)) throw new Error("Kør scripts/build-bars.ts først");
  const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, Row[]>;
  // De 10 ekstra par (handles live siden 14. nov. 2026)
  const extra = join(ROOT, ".data", "bars-holdout.json");
  if (existsSync(extra)) Object.assign(raw, JSON.parse(readFileSync(extra, "utf8")) as Record<string, Row[]>);

  const rows = Object.entries(raw).flatMap(([symbol, list]) =>
    list.map((r) => ({ symbol, d: r.d, o: r.o, h: r.h, l: r.l, c: r.c, n_hours: r.n, source: r.src })),
  );
  for (let i = 0; i < rows.length; i += 2000) {
    const { error } = await db.from("daily_bars").upsert(rows.slice(i, i + 2000), { onConflict: "symbol,d" });
    if (error) throw new Error(`upsert: ${error.message}`);
    process.stdout.write(`\rdagsbars ${Math.min(i + 2000, rows.length)}/${rows.length}`);
  }
  console.log();

  const { data: accts, error: e1 } = await db.from("accounts").select("id").eq("archived", false).limit(1);
  if (e1) throw new Error(e1.message);
  if (!accts?.length) {
    const { data: created, error } = await db.from("accounts").insert({ name: "FTMO 10k", settings: DEFAULT_ACCOUNT }).select("id").single();
    if (error) throw new Error(error.message);
    await db.from("balance_history").insert({ account_id: created.id, balance: DEFAULT_ACCOUNT.balance, reason: "startbalance" });
    console.log("konto oprettet med balance", DEFAULT_ACCOUNT.balance);
  } else {
    console.log("konti findes allerede (urørt)");
  }

  // Læs tilbage gennem samme RPC som appen bruger, og byg første snapshot
  const { data: bars, error: e2 } = await db.rpc("get_bars");
  if (e2) throw new Error(`get_bars: ${e2.message}`);
  const series: Record<string, Bar[]> = {};
  for (const [sym, list] of Object.entries(bars as Record<string, [string, number, number, number, number][]>)) {
    series[sym] = list.map((r) => ({ d: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  }
  const total = Object.values(series).reduce((s, a) => s + a.length, 0);
  console.log(`læst tilbage: ${Object.keys(series).length} par, ${total} dagsbars`);
  if (total !== rows.length) throw new Error(`antal afviger: skrev ${rows.length}, læste ${total}`);

  const snap = buildSnapshot({ series, forming: {}, nowMs: Date.now(), source: "Twelve Data · timebars → NY-close" });
  const { error: e3 } = await db
    .from("snapshots")
    .upsert({ id: "latest", asof: new Date(snap.asof).toISOString(), payload: snap }, { onConflict: "id" });
  if (e3) throw new Error(`snapshot: ${e3.message}`);
  console.log(
    `snapshot gemt · lastClosed ${snap.lastClosed} · mangler endelig bar: ${snap.stale.join(", ") || "ingen"} · ${(JSON.stringify(snap).length / 1024).toFixed(0)} KB`,
  );
  for (const s of snap.syms) {
    console.log(
      `  ${s.sym} ${s.day} close ${s.close} regime ${s.regime} z ${s.z} sig ${s.sig} pos ${s.pos}` +
        (s.stop ? ` stop ${s.stop}` : "") +
        ` · trig L ${s.longTrig} S ${s.shortTrig}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

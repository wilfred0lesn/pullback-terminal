// LAB publish: puts research/lab-status.json and research/lab-surface.json into Supabase `snapshots`
// (ids "lab_status" / "lab_surface"), so /api/lab and /api/lab/surface show the new numbers without a deploy.
// The routes validate the row again and fall back to the bundled file if it is missing, invalid or older.
//
// Run after scripts/lab-refresh.ts:
//   npx tsx scripts/lab-publish.ts          dry run: validates the files only, no database access
//   npx tsx scripts/lab-publish.ts --yes    writes to the database in .env.local (= PROD: needs the user's yes)
//   ... --yes --force                       also overwrite a row whose asOf is newer than the file's
// Never prints keys or the database URL.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
// canonJson: Postgres jsonb stores object keys in its own order, so the read-back is compared with sorted keys
import { canonJson as canon, pickLab } from "../src/lib/lab/source";
import { labResponse } from "../src/lib/lab/status";
import { surfaceResponse } from "../src/lib/lab/surface";

const ROOT = join(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
const WRITE = args.has("--yes");
const FORCE = args.has("--force");
for (const a of args) if (!["--yes", "--force"].includes(a)) throw new Error(`unknown argument ${a}`);

type Validated = { asOf: string | null; bad?: number };
interface Item {
  id: "lab_status" | "lab_surface";
  file: string;
  validate: (raw: unknown) => Validated;
  describe: (v: Validated) => string;
}

const ITEMS: Item[] = [
  { id: "lab_status", file: "research/lab-status.json", validate: labResponse, describe: (v) => `${(v as ReturnType<typeof labResponse>).candidates.length} candidates` },
  {
    id: "lab_surface",
    file: "research/lab-surface.json",
    validate: surfaceResponse,
    describe: (v) => {
      const s = v as ReturnType<typeof surfaceResponse>;
      return `${s.streams.length} streams × ${s.months.length} months`;
    },
  },
];

function load(item: Item) {
  const raw = JSON.parse(readFileSync(join(ROOT, item.file), "utf8")) as unknown;
  const v = item.validate(raw);
  if (v.bad !== undefined) throw new Error(`${item.file}: ${v.bad} invalid entries; not publishing (the route would ignore the row)`);
  if (v.asOf === null) throw new Error(`${item.file}: asOf missing; not publishing (the route would ignore the row)`);
  const bytes = Buffer.byteLength(JSON.stringify(raw));
  console.log(`${item.id}: ${item.file} ok, asOf ${v.asOf}, ${item.describe(v)}, ${bytes} bytes`);
  return { raw, v };
}

function client() {
  const env: Record<string, string> = {};
  for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0 && !line.trimStart().startsWith("#")) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
  const url = process.env.SUPABASE_URL ?? env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY missing");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function main() {
  const loaded = ITEMS.map((item) => ({ item, ...load(item) }));
  if (!WRITE) {
    console.log("Dry run: nothing written. Add --yes to upsert both rows (prod database: only with the user's yes).");
    return;
  }
  const sb = client();
  // Check both rows before writing anything
  for (const { item, v } of loaded) {
    const { data, error } = await sb.from("snapshots").select("payload").eq("id", item.id).maybeSingle();
    if (error) throw new Error(`read ${item.id}: ${error.message}`);
    const current = data ? item.validate((data as { payload: unknown }).payload) : null;
    const curAsOf = current && current.bad === undefined ? current.asOf : null;
    if (curAsOf !== null && pickLab(v, data as { payload: unknown }, item.validate).source === "db" && curAsOf !== v.asOf && !FORCE) {
      throw new Error(`${item.id}: the database row (asOf ${curAsOf}) is newer than ${item.file} (asOf ${v.asOf}); use --force to overwrite`);
    }
    console.log(`${item.id}: database row ${data ? `asOf ${curAsOf ?? "invalid"}` : "missing"} → ${v.asOf}`);
  }
  // One upsert with both rows = one SQL statement, so either both are written or none
  const asof = new Date().toISOString();
  const { error: upErr } = await sb.from("snapshots").upsert(loaded.map(({ item, raw }) => ({ id: item.id, asof, payload: raw })), { onConflict: "id" });
  if (upErr) throw new Error(`upsert: ${upErr.message}`);
  for (const { item, v } of loaded) {
    // Read back and run the route's own choice, so we know the route will use the row
    const { data, error: e2 } = await sb.from("snapshots").select("payload").eq("id", item.id).maybeSingle();
    if (e2) throw new Error(`read back ${item.id}: ${e2.message}`);
    const picked = pickLab(v, data as { payload: unknown } | null, item.validate);
    if (picked.source !== "db" || canon(picked.body) !== canon(v)) throw new Error(`${item.id}: read-back does not match the file`);
    console.log(`${item.id}: written and verified (the routes pick it up within 5 min)`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

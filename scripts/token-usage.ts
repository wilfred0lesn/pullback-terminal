// Tæller projektets tokenforbrug i Claude Codes lokale sessionslogs og lægger dagstotaler op til /tokens.
//
//   npx tsx scripts/token-usage.ts          tæller, opdaterer den lokale historik og .data/token-usage.json
//   npx tsx scripts/token-usage.ts --yes    skriver også rækken "token_usage" i databasen (PROD)
//
// Køres hver time af launchd (com.ftmo-qs.token-usage), se scripts/install-mac-jobs.sh.
// Kun dagstotaler forlader maskinen: ingen prompts, sessionsnavne eller stier. Claude Code sletter selv gamle logs,
// så hvert talt svar gemmes i LEDGER, og historikken overlever. Hvert svar tælles én gang (message.id), selv om det
// står flere gange i loggen eller er kopieret til en forgrenet session.
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";
import { canonJson } from "../src/lib/lab/source";
import { compact, danishDay, parseUsage, usageView, type TokenUsage, type UsageDay } from "../src/lib/tokens/usage";

const LOGS = join(homedir(), ".claude", "projects");
const LEDGER_DIR = join(homedir(), "Library", "Application Support", "ftmo-qs-tokens");
const LEDGER = join(LEDGER_DIR, "ledger.json");
const ROOT = join(import.meta.dirname, "..");
const PROJECT = /ftmo-terminal|pullback-terminal|FTMO-QS/i;
/** En session i en fælles mappe hører til projektet, når mindst denne andel af linjerne nævner det */
const MIN_SHARE = 0.15;

type Counted = [day: string, input: number, output: number, cacheWrite: number, cacheRead: number];
const sum = (c: Counted) => c[1] + c[2] + c[3] + c[4];

interface Scan {
  session: string;
  lines: number;
  hits: number;
  msgs: Map<string, Counted>;
}

async function scan(file: string): Promise<Scan> {
  const [dir, name] = relative(LOGS, file).split(sep);
  const s: Scan = { session: `${dir}/${name.replace(/\.jsonl$/, "")}`, lines: 0, hits: 0, msgs: new Map() };
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    s.lines++;
    if (PROJECT.test(line)) s.hits++;
    if (!line.includes('"usage"')) continue;
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue; // halv linje i en session, der kører lige nu
    }
    const u = d.message?.usage;
    if (d.type !== "assistant" || !u || !d.message.id || !d.timestamp) continue;
    const c: Counted = [danishDay(Date.parse(d.timestamp)), u.input_tokens ?? 0, u.output_tokens ?? 0, u.cache_creation_input_tokens ?? 0, u.cache_read_input_tokens ?? 0];
    const old = s.msgs.get(d.message.id);
    if (!old || sum(c) > sum(old)) s.msgs.set(d.message.id, c);
  }
  return s;
}

async function main() {
  const args = process.argv.slice(2);
  for (const a of args) if (a !== "--yes") throw new Error(`ukendt argument ${a}`);

  const files = readdirSync(LOGS, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".jsonl")).map((f) => join(LOGS, f));
  const scans: Scan[] = [];
  for (let i = 0; i < files.length; i += 8) scans.push(...(await Promise.all(files.slice(i, i + 8).map(scan))));

  const share = new Map<string, { lines: number; hits: number }>();
  for (const s of scans) {
    const e = share.get(s.session) ?? { lines: 0, hits: 0 };
    share.set(s.session, { lines: e.lines + s.lines, hits: e.hits + s.hits });
  }
  const mine = (session: string) => {
    const e = share.get(session)!;
    return PROJECT.test(session.split("/")[0]) || e.hits / e.lines >= MIN_SHARE;
  };

  const ledger: Record<string, Counted> = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8")) : {};
  for (const s of scans)
    if (mine(s.session)) for (const [id, c] of s.msgs) if (!ledger[id] || sum(c) > sum(ledger[id])) ledger[id] = c;
  mkdirSync(LEDGER_DIR, { recursive: true });
  writeFileSync(`${LEDGER}.tmp`, JSON.stringify(ledger));
  renameSync(`${LEDGER}.tmp`, LEDGER);

  const days = new Map<string, UsageDay>();
  for (const [d, i, o, w, r] of Object.values(ledger)) {
    const e = days.get(d) ?? [d, 0, 0, 0, 0, 0];
    days.set(d, [d, e[1] + i, e[2] + o, e[3] + w, e[4] + r, e[5] + 1]);
  }
  const usage: TokenUsage = { v: 1, asOf: Date.now(), days: [...days.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
  if (!parseUsage(usage) || !usage.days.length) throw new Error("optællingen er ugyldig eller tom; intet skrevet");
  // Kun i repoet: den installerede kopi (scripts/install-mac-jobs.sh) har ingen lokal udviklingsmappe
  if (existsSync(join(ROOT, "package.json"))) {
    mkdirSync(join(ROOT, ".data"), { recursive: true });
    writeFileSync(join(ROOT, ".data", "token-usage.json"), JSON.stringify(usage));
  }
  console.log(`${[...share.keys()].filter(mine).length} af ${share.size} sessioner, ${Object.keys(ledger).length} svar, ${usage.days.length} dage fra ${usage.days[0][0]}`);
  console.log(`i alt ${compact(usageView(usage, true).total)}, uden genlæst cache ${compact(usageView(usage, false).total)}`);

  if (!args.includes("--yes")) return console.log("Intet lagt op. Tilføj --yes for at skrive til databasen.");
  const env: Record<string, string> = {};
  const envFile = process.env.ENV_FILE ?? join(ROOT, ".env.local");
  if (existsSync(envFile))
    for (const l of readFileSync(envFile, "utf8").split("\n")) {
      const i = l.indexOf("=");
      if (i > 0 && !l.trimStart().startsWith("#")) env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, "");
    }
  const url = process.env.SUPABASE_URL ?? env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY mangler");
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.from("snapshots").upsert({ id: "token_usage", asof: new Date(usage.asOf).toISOString(), payload: usage }, { onConflict: "id" });
  if (error) throw new Error(`upsert: ${error.message}`);
  const back = await sb.from("snapshots").select("payload").eq("id", "token_usage").maybeSingle();
  if (back.error || canonJson(back.data?.payload) !== canonJson(usage)) throw new Error("rækken kunne ikke læses korrekt tilbage");
  console.log("Lagt op og kontrolleret.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

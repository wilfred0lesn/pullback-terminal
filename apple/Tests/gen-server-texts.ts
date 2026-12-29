// Samler alle tekster, som appens API-kald kan få fra serveren, så testen kan kræve, at hver er på engelsk eller kan oversættes.
// De gamle danske tekster ligger fast i fixtures/server-texts-da.json: en ældre server kan stadig sende dem.
// Teksterne læses direkte i kildekoden (en ny tekst kommer altså med) og fra de rigtige funktioner. Kør fra repoets rod:
//   npx tsx apple/Tests/gen-server-texts.ts          (--check: fejl, hvis serverens tekster er ændret siden sidst)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDashboard, captionEdgeBand, captionHorizon, edgeBand, type DashSources } from "../../src/lib/dashboard-calc";
import { mt5Problem, type Mt5Watch } from "../../src/lib/mt5watch";
import { execAdvice } from "../../src/lib/time";

const root = join(__dirname, "..", "..");
const found = new Map<string, string>(); // tekst → hvor den kommer fra
const add = (text: string, from: string) => {
  if (!found.has(text)) found.set(text, from);
};

/** Værdier for udtryk i skabeloner. Et ukendt udtryk stopper scriptet, så intet bliver sprunget over i stilhed. */
const VALUES: Record<string, string[]> = {
  "min": ["15"],
  "snap.params.maxBars": ["10"],
  "snap.params.exitLen": ["7"],
  't.side > 0 ? ">" : "<"': [">", "<"],
  's.exitTrig?.toFixed(s.digits) ?? "–"': ["1.08350", "154.320", "–"],
};

/** Udfold en streng- eller skabelonliteral til alle dens mulige tekster */
function expand(literal: string, from: string): string[] {
  if (!literal.startsWith("`")) return [JSON.parse(literal) as string];
  let out = [""];
  for (const part of literal.slice(1, -1).split(/(\$\{[^}]*\})/)) {
    const expr = /^\$\{(.*)\}$/.exec(part)?.[1];
    const values = expr === undefined ? [part] : VALUES[expr.trim()];
    if (!values) throw new Error(`${from}: ukendt udtryk i skabelon: ${part}. Tilføj det til VALUES.`);
    out = out.flatMap((o) => values.map((v) => o + v));
  }
  return out;
}

const LIT = String.raw`("(?:[^"\\]|\\.)*"|` + "`[^`]*`)";
/** `least`: så mange træf skal der mindst være; ellers er koden skrevet om, og mønsteret skal rettes */
function scan(file: string, pattern: string, least: number): string[] {
  const src = readFileSync(join(root, file), "utf8");
  const hits = [...src.matchAll(new RegExp(pattern.replaceAll("LIT", LIT), "g"))].flatMap((m) => m.slice(1).filter((x) => x !== undefined));
  if (hits.length < least) throw new Error(`${file}: fandt ${hits.length} af mindst ${least} tekster med ${pattern}`);
  return hits.flatMap((h) => expand(h, file));
}
const take = (file: string, pattern: string, least: number) => scan(file, pattern, least).forEach((t) => add(t, file));

const CALC = "src/lib/dashboard-calc.ts";
take(CALC, String.raw`\b(?:fail|empty)(?:<\w+>)?\("\w+", LIT\)`, 8);
take(CALC, String.raw`const (?:LABEL|CAVEAT|CAPTION|MSG|DB|INTERNAL)_?\w* =\s*LIT`, 10);
take(CALC, String.raw`last_error: LIT`, 1);
take("src/lib/load.ts", String.raw`GENERIC_REFRESH_ERROR = LIT`, 1);
take("src/lib/loginGuard.ts", String.raw`error: LIT`, 2);
take("src/lib/tooMany.ts", String.raw`error: LIT`, 1);
take("src/proxy.ts", String.raw`error: LIT`, 1);
take("src/app/api/login/route.ts", String.raw`error: (?:username \? )?LIT(?: : LIT)?`, 3);
take("src/lib/refresh.ts", String.raw`error: LIT`, 1);
take("src/lib/store.ts", String.raw`new Error\((".*is missing")\)`, 1);
take("src/lib/data/twelvedata.ts", String.raw`\?\? ("[^"]*")`, 2); // "HTTP 500" o.l. er allerede ens på engelsk

// Positioner: status-teksterne, og tilføjelsen der hænges bag på "hold"
const DERIVE = "src/lib/derive.ts";
take(DERIVE, String.raw`why: LIT`, 1);
const suffix = scan(DERIVE, String.raw`why \+= LIT`, 1);
const plain = [...scan(DERIVE, String.raw`\bwhy = (?:[^;"` + "`" + String.raw`]*"time" \? )?LIT(?: : LIT)?;`, 5)].filter((t) => t !== "");
for (const t of plain) add(t, DERIVE);
for (const t of plain.filter((x) => x.startsWith("Exit when"))) for (const s of suffix) add(t + s, DERIVE);

// Rigtige funktioner: råd omkring rollover hele året (også ugerne hvor USA og EU skifter tid forskudt)
for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 30 * 60_000) {
  const a = execAdvice(t);
  if (a) add(a, "src/lib/time.ts");
}
for (const n of [10, 49, 120]) add(captionHorizon(n), CALC);
add(captionEdgeBand(edgeBand()), CALC);
add(captionEdgeBand({ mean: -0.01, lo: -0.12, hi: 0.1, n: 1294 }), CALC);

const now = Date.UTC(2026, 11, 8, 15);
const w = (o: Partial<Mt5Watch>): Mt5Watch => ({ v: 1, at: now, running: true, algo: true, ea: true, ...o });
for (const p of [mt5Problem(null, now), mt5Problem(w({ running: false }), now), mt5Problem(w({ algo: false }), now), mt5Problem(w({ ea: false }), now)]) {
  add(p!.short, "src/lib/mt5watch.ts");
  add(p!.fix, "src/lib/mt5watch.ts");
}

/** Alle beskeder i et rigtigt svar, uanset hvor de sidder */
function messages(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((v) => messages(v, out));
  else if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x)) {
      if ((k === "message" || k === "adviceDk" || k === "why" || k === "lastError") && typeof v === "string") out.push(v);
      else if (k === "captions") out.push(...(v as string[]));
      else messages(v, out);
    }
  return out;
}

async function main() {
  // Hele svaret med kilder der fejler, er tomme eller gamle: skannet og svaret skal være enige
  const account = { id: "a", name: "A", settings: { balance: 10000, acctSize: 10000, targetPct: 5, maxLossPct: 10, dayLossPct: 5 }, created_at: "" };
  const base = { snapshot: async () => null, system: async () => null, accounts: async () => [account], trades: async () => [], balances: async () => [] };
  const down = async () => {
    throw new Error("nede");
  };
  const cases: object[] = [{}, { accounts: async () => [] }, { snapshot: down }, { accounts: down }, { trades: down }, { balances: down }, { snapshot: async () => ({ v: -1 }) }];
  for (const c of cases) for (const m of messages(await buildDashboard({ ...base, ...c } as unknown as DashSources, { nowMs: now }))) add(m, "buildDashboard");

  const out = [...found].map(([text, from]) => ({ text, from }));
  const file = join(__dirname, "fixtures", "server-texts.json");
  const json = JSON.stringify(out, null, 1) + "\n";
  if (process.argv.includes("--check")) {
    if (existsSync(file) && readFileSync(file, "utf8") === json) return;
    console.error("Serverens tekster er ændret. Kør: npx tsx apple/Tests/gen-server-texts.ts");
    process.exit(1);
  }
  writeFileSync(file, json);
  console.log(`${out.length} servertekster`);
}
void main();

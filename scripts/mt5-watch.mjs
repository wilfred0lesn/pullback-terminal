// MT5-vagt på Mac'en: aflæser om MT5 kan handle selv og skriver rækken "mt5_watch" i databasen.
// Bagefter registrerer den MT5's handler i journalen (mt5-journal.mjs). Læser kun MT5's egne filer og proceslisten, ændrer intet i MT5.
//   node mt5-watch.mjs --dry    viser kun status
// Køres hvert minut og ved ændringer i MT5 af launchd (com.ftmo-qs.mt5-watch). Ingen pakker, kun mt5-journal.mjs ved siden af.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readLive, syncJournal } from "./mt5-journal.mjs";

const MT5 = process.env.MT5_DIR ?? join(homedir(), "Library/Application Support/net.metaquotes.wine.metatrader5/drive_c/Program Files/MetaTrader 5");
const ENV_FILE = process.env.ENV_FILE ?? join(homedir(), "Developer/ftmo-terminal/.env.local");
const utf16 = (f) => new TextDecoder("utf-16le").decode(readFileSync(f));
const attempt = (f) => {
  try {
    return f();
  } catch {
    return null;
  }
};

// Kører MT5? Wines hjælpeprocesser bliver hængende efter lukning, så kun selve terminalen tæller
const running = /^[A-Z]:\\.*\\terminal64\.exe/im.test(execFileSync("/bin/ps", ["axww", "-o", "command="], { encoding: "utf8", maxBuffer: 1 << 26 }));

// Knappen Algo Trading: MT5 gemmer hvert skift i common.ini med det samme (og det starter dette job via launchd).
// Terminalens log skrives først op til et minut senere, så den bruges kun, hvis common.ini ikke kan læses.
const algo =
  attempt(() => {
    const m = /\[Experts\][^[]*?^Enabled=(\d)/m.exec(utf16(join(MT5, "Config/common.ini")).replace(/\r/g, ""));
    return m ? m[1] === "1" : null;
  }) ??
  attempt(() => {
    const logs = readdirSync(join(MT5, "logs")).filter((f) => /^\d{8}\.log$/.test(f)).sort().reverse();
    for (const f of logs) {
      for (const line of utf16(join(MT5, "logs", f)).split(/\r?\n/).reverse()) {
        const m = /\tExperts\tautomated trading is (enabled|disabled)/.exec(line);
        if (m) return m[1] === "enabled";
        if (/\tTerminal\t.*\bstarted for\b/.test(line)) return null;
      }
    }
    return null;
  });

// EA'en: seneste loaded/removed i terminalens log, dog kun siden MT5 sidst blev startet
const ea = attempt(() => {
  const logs = readdirSync(join(MT5, "logs")).filter((f) => /^\d{8}\.log$/.test(f)).sort().reverse();
  for (const f of logs) {
    for (const line of utf16(join(MT5, "logs", f)).split(/\r?\n/).reverse()) {
      if (/expert FTMO-QS \(.*loaded successfully/.test(line)) return true;
      if (/expert FTMO-QS \(.*removed/.test(line)) return false;
      if (/\tTerminal\t.*\bstarted for\b/.test(line)) return false;
    }
  }
  return null;
});

const payload = { v: 1, at: Date.now(), running, algo, ea };
console.log(new Date().toISOString(), JSON.stringify({ running, algo, ea }));

const dry = process.argv.includes("--dry");
const env = Object.fromEntries(
  readFileSync(ENV_FILE, "utf8")
    .split("\n")
    .filter((l) => /^\w+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const key = env.SUPABASE_SECRET_KEY;
if (!env.SUPABASE_URL || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY mangler");

const stateFile = join(dirname(fileURLToPath(import.meta.url)), "mt5-journal-state.json");
// Kurs og gevinst fra MT5 for de åbne handler, så appen viser samme tal
const quotes = running ? readLive({ mt5: MT5, env, stateFile }) : null;
if (quotes) payload.quotes = quotes;
if (dry) console.log("kurser:", JSON.stringify(quotes));

const sendStatus = async () => {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/snapshots?on_conflict=id`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ id: "mt5_watch", asof: new Date(payload.at).toISOString(), payload }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`databasen svarede ${r.status}`);
};
// Status og journal er uafhængige: fejler den ene, kører den anden stadig
const results = await Promise.allSettled([dry ? null : sendStatus(), syncJournal({ mt5: MT5, env, stateFile, dry })]);
for (const r of results) {
  if (r.status === "rejected") {
    console.error(new Date().toISOString(), r.reason instanceof Error ? r.reason.message : r.reason);
    process.exitCode = 1;
  }
}

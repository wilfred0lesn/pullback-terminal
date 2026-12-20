// Samler alt terminalen skal bruge til ét kald.
import "server-only";

import { existsSync, readFileSync, statSync } from "node:fs";
import { DEFAULT_ACCOUNT } from "./config";
import { localDataPath } from "./localdir";
import type { Bar } from "./quant/engine";
import { repo, type Repo } from "./repo";
import { buildSnapshot, SNAPSHOT_VERSION, type Snapshot } from "./snapshot";
import {
  getBars,
  getEco,
  getSnapshot,
  getSystemState,
  hasDb,
  saveSnapshot,
  type Account,
  type BalancePoint,
  type SystemState,
  type TradeRow,
} from "./store";

export interface TerminalData {
  snapshot: Snapshot | null;
  accounts: Account[];
  trades: TradeRow[];
  balances: BalancePoint[];
  system: SystemState;
  mode: "live" | "local";
}

let localCache: { mtime: number; snap: Snapshot } | null = null;

/** Lokal udvikling: byg snapshot direkte fra .data/bars.json (fra scripts/build-bars.ts). */
function localSnapshot(): Snapshot | null {
  const file = localDataPath("bars.json");
  if (!existsSync(file)) return null;
  const mtime = statSync(file).mtimeMs;
  if (localCache && localCache.mtime === mtime) return localCache.snap;
  const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, Bar[]>;
  const series: Record<string, Bar[]> = {};
  for (const [s, rows] of Object.entries(raw)) series[s] = rows.map((r) => ({ d: r.d, o: r.o, h: r.h, l: r.l, c: r.c }));
  const snap = buildSnapshot({ series, forming: {}, nowMs: Date.now(), source: "lokal fil (.data/bars.json)" });
  localCache = { mtime, snap };
  return snap;
}

/** Snapshot fra databasen; genopbygges fra dagsbars hvis det mangler eller har et ældre format. */
async function dbSnapshot(): Promise<Snapshot | null> {
  const s = await getSnapshot();
  if (s && s.v === SNAPSHOT_VERSION) {
    // Et snapshot bygget før kalenderen var hentet får den med herfra
    if (!s.eco) {
      const eco = await getEco().catch(() => null);
      if (eco) return { ...s, eco };
    }
    return s;
  }
  const series = await getBars();
  if (!Object.values(series).some((b) => b.length > 0)) return null;
  // Kalenderen kan ikke genskabes fra dagsbars → hent den fra sin egen række
  const eco = await getEco().catch(() => null);
  const rebuilt = buildSnapshot({ series, forming: {}, nowMs: Date.now(), source: "Twelve Data · timebars → NY-close", eco });
  await saveSnapshot(rebuilt);
  return rebuilt;
}

export async function loadSnapshot(): Promise<Snapshot | null> {
  return hasDb() ? dbSnapshot() : localSnapshot();
}

/** Der findes altid mindst én konto. */
async function ensureAccounts(r: Repo, list: Account[]): Promise<Account[]> {
  if (list.length) return list;
  await r.createAccount("FTMO 10k", { ...DEFAULT_ACCOUNT });
  return r.listAccounts();
}

/** Samme generiske tekst som /api/state viser inviterede brugere */
export const GENERIC_REFRESH_ERROR = "Seneste opdatering fejlede";

const NO_SYSTEM: SystemState = { refresh_started_at: null, refresh_ok_at: null, last_error: null, credits_left: null };

export async function loadTerminal(uid: string | null): Promise<TerminalData> {
  const r = repo(uid);
  const live = hasDb();
  const [snapshot, accounts, trades, balances, system] = await Promise.all([
    live ? dbSnapshot() : Promise.resolve(localSnapshot()),
    r.listAccounts(),
    r.listTrades(),
    r.getBalanceHistory(),
    live ? getSystemState() : Promise.resolve(NO_SYSTEM),
  ]);
  return {
    snapshot,
    accounts: await ensureAccounts(r, accounts),
    trades,
    balances,
    // Den rå fejltekst (Twelve Data/Postgres) kun til ejeren (uid = null); inviterede brugere får en generisk status
    system: uid === null || !system.last_error ? system : { ...system, last_error: GENERIC_REFRESH_ERROR },
    mode: live ? "live" : "local",
  };
}


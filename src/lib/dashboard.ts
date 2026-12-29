// HM-UI1 (Backend): datakilder til GET /api/dashboard. KUN læsning.
// Drift: getSnapshot / getSystemState / listAccounts / listTrades / getBalanceHistory (ingen loadSnapshot/loadTerminal,
// som kan genopbygge og gemme snapshot eller oprette en standardkonto). Ingen Twelve Data-kald.
// Lokal udvikling uden database: snapshot bygges i hukommelsen fra .data/bars.json og konti læses fra
// .data/local-state.json uden at skrive noget (heller ikke repo.ts' migrering af gammelt filformat).
import "server-only";

import { existsSync, readFileSync, statSync } from "node:fs";
import { DEFAULT_ACCOUNT } from "./config";
import type { DashSources } from "./dashboard-calc";
import { localDataPath } from "./localdir";
import { withLive } from "./mt5watch";
import type { Bar } from "./quant/engine";
import { buildSnapshot, type Snapshot } from "./snapshot";
import * as store from "./store";
import type { Account, BalancePoint, TradeRow } from "./store";

export function dbSources(uid: string | null): DashSources {
  // Konti hentes én gang pr. kald; trades og historik afgrænses til brugerens egne konto-id'er
  let own: Promise<Account[]> | null = null;
  const accounts = () => (own ??= store.listAccounts(uid));
  const mine = async (ids: string[]) => {
    const allowed = new Set((await accounts()).map((a) => a.id));
    return ids.filter((id) => allowed.has(id));
  };
  return {
    snapshot: () => store.getSnapshot(),
    system: () => store.getSystemState(),
    accounts,
    trades: async (ids) => {
      // MT5-vagten hører til ejeren (uid = null). Fejler den, vises handlerne med sidens egen kurs.
      const [trades, watch] = await Promise.all([mine(ids).then(store.listTrades), uid === null ? store.getMt5Watch().catch(() => null) : null]);
      return withLive(trades, watch, Date.now());
    },
    balances: async (ids) => store.getBalanceHistory(await mine(ids)),
  };
}

let localSnap: { mtime: number; snap: Snapshot } | null = null;

function localSnapshotReadOnly(): Snapshot | null {
  const file = localDataPath("bars.json");
  if (!existsSync(file)) return null;
  const mtime = statSync(file).mtimeMs;
  if (localSnap && localSnap.mtime === mtime) return localSnap.snap;
  const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, Bar[]>;
  const series: Record<string, Bar[]> = {};
  for (const [s, rows] of Object.entries(raw)) series[s] = rows.map((r) => ({ d: r.d, o: r.o, h: r.h, l: r.l, c: r.c }));
  const snap = buildSnapshot({ series, forming: {}, nowMs: Date.now(), source: "local file (.data/bars.json)" });
  localSnap = { mtime, snap };
  return snap;
}

interface LocalFile {
  accounts?: (Account & { archived?: boolean; user_id?: string | null })[];
  trades?: TradeRow[];
  balances?: BalancePoint[];
}

function readLocalState(): LocalFile {
  const file = localDataPath("local-state.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as LocalFile;
  } catch {
    return {};
  }
}

export function localSources(uid: string | null): DashSources {
  const accounts = async (): Promise<Account[]> =>
    (readLocalState().accounts ?? [])
      .filter((a) => !a.archived && (a.user_id ?? null) === uid)
      .map((a) => ({ id: a.id, name: a.name, settings: { ...DEFAULT_ACCOUNT, ...a.settings }, created_at: a.created_at }));
  return {
    snapshot: async () => localSnapshotReadOnly(),
    system: async () => null,
    accounts,
    trades: async (ids) => (readLocalState().trades ?? []).filter((t) => ids.includes(t.account_id)),
    balances: async (ids) => (readLocalState().balances ?? []).filter((b) => ids.includes(b.account_id)),
  };
}

export function dashboardSources(uid: string | null): DashSources {
  return store.hasDb() ? dbSources(uid) : localSources(uid);
}

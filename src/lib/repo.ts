// Konti + journal bag ét lille interface: Supabase i drift, lokal JSON-fil under udvikling.
import "server-only";

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_ACCOUNT, type AccountSettings } from "./config";
import { localDataPath } from "./localdir";
import * as store from "./store";
import type { Account, BalancePoint, TradeRow } from "./store";

export interface NewTrade {
  account_id: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entry_px: number;
  stop_px: number;
  risk_usd: number;
  signal_date: string | null;
  note: string | null;
}

export interface ClosePatch {
  exit_px: number;
  pnl_usd: number;
  r_mult: number | null;
  exit_reason: string;
  note: string | null;
}

export interface Repo {
  listAccounts(): Promise<Account[]>;
  createAccount(name: string, settings: AccountSettings): Promise<string>;
  saveAccount(id: string, name: string, a: AccountSettings, reason: string): Promise<void>;
  archiveAccount(id: string): Promise<void>;
  listTrades(): Promise<TradeRow[]>;
  insertTrade(t: NewTrade): Promise<void>;
  closeTrade(id: string, patch: ClosePatch): Promise<TradeRow | null>;
  deleteTrade(id: string): Promise<void>;
  getBalanceHistory(): Promise<BalancePoint[]>;
}

/**
 * Alt er afgrænset til én bruger (uid = null er ejeren): man kan kun se og ændre konti,
 * handler og balancehistorik på sine egne konti.
 */
function supabaseRepo(uid: string | null): Repo {
  const ids = async () => (await store.listAccounts(uid)).map((a) => a.id);
  const own = async (accountId: string) => {
    if (!(await ids()).includes(accountId)) throw new Error("The account does not exist");
  };
  const ownTrade = async (id: string) => (await store.listTrades(await ids())).some((t) => t.id === id);
  return {
    listAccounts: () => store.listAccounts(uid),
    createAccount: (name, settings) => store.createAccount(name, settings, uid),
    async saveAccount(id, name, a, reason) {
      await own(id);
      return store.saveAccount(id, name, a, reason);
    },
    async archiveAccount(id) {
      await own(id);
      return store.archiveAccount(id);
    },
    listTrades: async () => store.listTrades(await ids()),
    async insertTrade(t) {
      await own(t.account_id);
      return store.insertTrade(t);
    },
    async closeTrade(id, patch) {
      if (!(await ownTrade(id))) return null;
      return store.closeTrade(id, patch);
    },
    async deleteTrade(id) {
      if (!(await ownTrade(id))) throw new Error("The trade does not exist");
      return store.deleteTrade(id);
    },
    getBalanceHistory: async () => store.getBalanceHistory(await ids()),
  };
}

// ── Lokal udvikling uden database ──────────────────────────────────────────
interface LocalAccount extends Account {
  archived?: boolean;
  user_id?: string | null;
}

interface LocalState {
  accounts: LocalAccount[];
  trades: TradeRow[];
  balances: BalancePoint[];
}

/** Ældre filformat med én konto */
interface LegacyState {
  account?: Partial<AccountSettings>;
  trades?: (Omit<TradeRow, "account_id"> & { account_id?: string })[];
  balances?: (Omit<BalancePoint, "account_id"> & { account_id?: string })[];
}

const LOCAL_FILE = localDataPath("local-state.json");

function writeLocal(s: LocalState) {
  mkdirSync(localDataPath(), { recursive: true });
  writeFileSync(LOCAL_FILE, JSON.stringify(s, null, 2));
}

function readLocal(): LocalState {
  let raw: Partial<LocalState> & LegacyState = {};
  if (existsSync(LOCAL_FILE)) {
    try {
      raw = JSON.parse(readFileSync(LOCAL_FILE, "utf8")) as Partial<LocalState> & LegacyState;
    } catch {
      raw = {};
    }
  }
  if (Array.isArray(raw.accounts) && raw.accounts.length) {
    return { accounts: raw.accounts, trades: (raw.trades ?? []) as TradeRow[], balances: (raw.balances ?? []) as BalancePoint[] };
  }
  const id = crypto.randomUUID();
  const st: LocalState = {
    accounts: [{ id, name: "FTMO 10k", settings: { ...DEFAULT_ACCOUNT, ...(raw.account ?? {}) }, created_at: new Date().toISOString() }],
    trades: (raw.trades ?? []).map((t) => ({ ...t, account_id: t.account_id ?? id })),
    balances: (raw.balances ?? []).map((b) => ({ ...b, account_id: b.account_id ?? id })),
  };
  writeLocal(st);
  return st;
}

function localRepo(uid: string | null): Repo {
  const mine = (a: LocalAccount) => (a.user_id ?? null) === uid;
  const myIds = (st: LocalState) => new Set(st.accounts.filter(mine).map((a) => a.id));
  return {
  async listAccounts() {
    return readLocal()
      .accounts.filter((a) => !a.archived && mine(a))
      .map((a) => ({ id: a.id, name: a.name, settings: { ...DEFAULT_ACCOUNT, ...a.settings }, created_at: a.created_at }));
  },
  async createAccount(name, settings) {
    const s = readLocal();
    const id = crypto.randomUUID();
    const ts = new Date().toISOString();
    s.accounts.push({ id, name, settings, created_at: ts, user_id: uid });
    s.balances.push({ account_id: id, ts, balance: settings.balance, reason: "konto oprettet" });
    writeLocal(s);
    return id;
  },
  async saveAccount(id, name, a, reason) {
    const s = readLocal();
    const acc = s.accounts.find((x) => x.id === id && mine(x));
    if (!acc) throw new Error("The account does not exist");
    if (Math.abs(acc.settings.balance - a.balance) > 0.004) {
      s.balances.push({ account_id: id, ts: new Date().toISOString(), balance: a.balance, reason });
    }
    acc.name = name;
    acc.settings = a;
    writeLocal(s);
  },
  async archiveAccount(id) {
    const s = readLocal();
    const acc = s.accounts.find((x) => x.id === id && mine(x));
    if (acc) acc.archived = true;
    writeLocal(s);
  },
  async listTrades() {
    const st = readLocal();
    const ok = myIds(st);
    return st.trades.filter((t) => ok.has(t.account_id));
  },
  async insertTrade(t) {
    const s = readLocal();
    if (!myIds(s).has(t.account_id)) throw new Error("The account does not exist");
    s.trades.unshift({
      id: crypto.randomUUID(),
      ...t,
      opened_at: new Date().toISOString(),
      status: "open",
      exit_px: null,
      closed_at: null,
      pnl_usd: null,
      r_mult: null,
      exit_reason: null,
    });
    writeLocal(s);
  },
  async closeTrade(id, patch) {
    const s = readLocal();
    const ok = myIds(s);
    const t = s.trades.find((x) => x.id === id && x.status === "open" && ok.has(x.account_id));
    if (!t) return null;
    Object.assign(t, patch, { status: "closed", closed_at: new Date().toISOString() });
    writeLocal(s);
    return t;
  },
  async deleteTrade(id) {
    const s = readLocal();
    const ok = myIds(s);
    s.trades = s.trades.filter((x) => x.id !== id || !ok.has(x.account_id));
    writeLocal(s);
  },
  async getBalanceHistory() {
    const st = readLocal();
    const ok = myIds(st);
    return st.balances.filter((b) => ok.has(b.account_id));
  },
  };
}

/** Datalaget for én bruger. uid = null er ejeren. */
export function repo(uid: string | null): Repo {
  return store.hasDb() ? supabaseRepo(uid) : localRepo(uid);
}

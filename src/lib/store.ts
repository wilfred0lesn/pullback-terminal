// Server-only datalag mod Supabase (secret key). Må aldrig importeres i klientkode.
import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_ACCOUNT, type AccountSettings } from "./config";
import type { EcoData } from "./data/calendar";
import type { NewsData } from "./data/news";
import type { Bar } from "./quant/engine";
import { parseWatch, type Mt5Watch } from "./mt5watch";
import type { Snapshot } from "./snapshot";

let client: SupabaseClient | null = null;

export function hasDb(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

export function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SECRET_KEY is missing");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Fejl fra databasen. Teksten logges på serveren, men vises aldrig rå til klienten (se actions.ts fail()). */
export class DbError extends Error {}

export function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new DbError(`${what}: ${res.error.message}`);
  return res.data;
}

// ── Dagsbars ───────────────────────────────────────────────────────────────
export async function getBars(): Promise<Record<string, Bar[]>> {
  const raw = must(await db().rpc("get_bars"), "get_bars") as Record<string, [string, number, number, number, number][]> | null;
  const out: Record<string, Bar[]> = {};
  for (const [sym, rows] of Object.entries(raw ?? {})) {
    out[sym] = rows.map((r) => ({ d: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  }
  return out;
}

export interface BarRow {
  symbol: string;
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
  n_hours: number;
  source: string;
}

export async function upsertBars(rows: BarRow[]): Promise<void> {
  const now = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 2000) {
    const chunk = rows.slice(i, i + 2000).map((r) => ({ ...r, updated_at: now }));
    must(await db().from("daily_bars").upsert(chunk, { onConflict: "symbol,d" }), "upsert daily_bars");
  }
}

export async function lastBarDates(): Promise<Record<string, string>> {
  const bars = await getBars();
  const out: Record<string, string> = {};
  for (const [s, b] of Object.entries(bars)) if (b.length) out[s] = b[b.length - 1].d;
  return out;
}

// ── Snapshot ───────────────────────────────────────────────────────────────
export async function getSnapshot(): Promise<Snapshot | null> {
  const row = must(await db().from("snapshots").select("payload").eq("id", "latest").maybeSingle(), "snapshot");
  return (row?.payload as Snapshot | undefined) ?? null;
}

/** Seneste melding fra MT5-vagten (scripts/mt5-watch.mjs) */
export async function getMt5Watch(): Promise<Mt5Watch | null> {
  const row = must(await db().from("snapshots").select("payload").eq("id", "mt5_watch").maybeSingle(), "mt5 watch");
  return parseWatch(row?.payload);
}

/** Økonomisk kalender i sin egen række, så den overlever at snapshot genopbygges fra dagsbars. */
export async function getEco(): Promise<EcoData | null> {
  const row = must(await db().from("snapshots").select("payload").eq("id", "eco").maybeSingle(), "eco");
  const p = row?.payload as EcoData | undefined;
  return p && Array.isArray(p.events) && typeof p.asof === "number" ? p : null;
}

export async function saveEco(eco: EcoData): Promise<void> {
  must(await db().from("snapshots").upsert({ id: "eco", asof: new Date(eco.asof).toISOString(), payload: eco }, { onConflict: "id" }), "save eco");
}

/** Nyhedsoverskrifter i deres egen række (fælles cache for alle åbne vinduer). */
export async function getNews(): Promise<NewsData | null> {
  const row = must(await db().from("snapshots").select("payload").eq("id", "news").maybeSingle(), "news");
  const p = row?.payload as NewsData | undefined;
  return p && Array.isArray(p.items) && typeof p.asof === "number" ? p : null;
}

export async function saveNews(news: NewsData): Promise<void> {
  must(await db().from("snapshots").upsert({ id: "news", asof: new Date(news.asof).toISOString(), payload: news }, { onConflict: "id" }), "save news");
}

export async function getSnapshotAsof(): Promise<number | null> {
  const row = must(await db().from("snapshots").select("asof").eq("id", "latest").maybeSingle(), "snapshot asof");
  return row?.asof ? Date.parse(row.asof as string) : null;
}

export async function saveSnapshot(s: Snapshot): Promise<void> {
  must(
    await db()
      .from("snapshots")
      .upsert({ id: "latest", asof: new Date(s.asof).toISOString(), payload: s }, { onConflict: "id" }),
    "save snapshot",
  );
}

export async function logSignals(s: Snapshot): Promise<void> {
  const rows = s.syms
    .filter((x) => x.day === s.lastClosed)
    .map((x) => ({
      day: x.day,
      symbol: x.sym,
      sig: x.sig,
      pos: x.pos,
      close: x.close,
      stop: x.stop,
      regime: x.regime,
      z: x.z,
    }));
  if (!rows.length) return;
  // Første registrering af en dag står fast (dokumenterer hvad terminalen viste)
  must(await db().from("signal_log").upsert(rows, { onConflict: "day,symbol", ignoreDuplicates: true }), "signal_log");
}

// ── Konti ──────────────────────────────────────────────────────────────────
export interface Account {
  id: string;
  name: string;
  settings: AccountSettings;
  created_at: string;
}

function toAccount(r: Record<string, unknown>): Account {
  return {
    id: String(r.id),
    name: String(r.name),
    settings: { ...DEFAULT_ACCOUNT, ...((r.settings as Partial<AccountSettings> | null) ?? {}) },
    created_at: String(r.created_at),
  };
}

/** Konti for én bruger. uid = null er ejeren (konti uden bruger). */
export async function listAccounts(uid: string | null): Promise<Account[]> {
  const q = db().from("accounts").select("id,name,settings,created_at").eq("archived", false);
  const rows = must(
    await (uid === null ? q.is("user_id", null) : q.eq("user_id", uid)).order("created_at", { ascending: true }),
    "accounts",
  ) as Record<string, unknown>[];
  return rows.map(toAccount);
}

/** Alle aktive konti med ejer — kun til notifikationsjobbet. */
export async function listAllAccounts(): Promise<(Account & { user_id: string | null })[]> {
  const rows = must(
    await db().from("accounts").select("id,name,settings,created_at,user_id").eq("archived", false).order("created_at", { ascending: true }),
    "accounts",
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...toAccount(r), user_id: (r.user_id as string | null) ?? null }));
}

export async function createAccount(name: string, settings: AccountSettings, uid: string | null): Promise<string> {
  const row = must(await db().from("accounts").insert({ name, settings, user_id: uid }).select("id").single(), "create account") as { id: string };
  must(
    await db().from("balance_history").insert({ account_id: row.id, balance: settings.balance, reason: "konto oprettet" }),
    "balance_history",
  );
  return row.id;
}

export async function saveAccount(id: string, name: string, a: AccountSettings, reason: string): Promise<void> {
  const prev = must(await db().from("accounts").select("settings").eq("id", id).maybeSingle(), "account") as {
    settings: Partial<AccountSettings>;
  } | null;
  if (!prev) throw new Error("The account does not exist");
  must(
    await db().from("accounts").update({ name, settings: a, updated_at: new Date().toISOString() }).eq("id", id),
    "save account",
  );
  if (Math.abs(Number(prev.settings.balance) - a.balance) > 0.004) {
    must(await db().from("balance_history").insert({ account_id: id, balance: a.balance, reason }), "balance_history");
  }
}

export async function archiveAccount(id: string): Promise<void> {
  must(
    await db().from("accounts").update({ archived: true, updated_at: new Date().toISOString() }).eq("id", id),
    "archive account",
  );
}

export interface BalancePoint {
  account_id: string;
  ts: string;
  balance: number;
  reason: string | null;
}

export async function getBalanceHistory(accountIds: string[]): Promise<BalancePoint[]> {
  if (!accountIds.length) return [];
  const rows = must(
    await db().from("balance_history").select("account_id,ts,balance,reason").in("account_id", accountIds).order("ts", { ascending: true }).limit(5000),
    "balance_history",
  ) as { account_id: string; ts: string; balance: string | number; reason: string | null }[];
  return rows.map((r) => ({ account_id: String(r.account_id), ts: r.ts, balance: Number(r.balance), reason: r.reason }));
}

// ── Handelsjournal ─────────────────────────────────────────────────────────
export interface TradeRow {
  id: string;
  account_id: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entry_px: number;
  stop_px: number;
  risk_usd: number;
  signal_date: string | null;
  opened_at: string;
  status: "open" | "closed";
  exit_px: number | null;
  closed_at: string | null;
  pnl_usd: number | null;
  r_mult: number | null;
  exit_reason: string | null;
  note: string | null;
  /** Ikke i databasen: MT5's egen kurs og gevinst inkl. swap, når den er frisk (withLive i mt5watch.ts) */
  live?: { px: number; pnl: number };
}

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function toTrade(r: Record<string, unknown>): TradeRow {
  return {
    id: String(r.id),
    account_id: String(r.account_id),
    symbol: String(r.symbol),
    side: num(r.side) > 0 ? 1 : -1,
    lots: num(r.lots),
    entry_px: num(r.entry_px),
    stop_px: num(r.stop_px),
    risk_usd: num(r.risk_usd),
    signal_date: (r.signal_date as string | null) ?? null,
    opened_at: String(r.opened_at),
    status: r.status === "closed" ? "closed" : "open",
    exit_px: numOrNull(r.exit_px),
    closed_at: (r.closed_at as string | null) ?? null,
    pnl_usd: numOrNull(r.pnl_usd),
    r_mult: numOrNull(r.r_mult),
    exit_reason: (r.exit_reason as string | null) ?? null,
    note: (r.note as string | null) ?? null,
  };
}

export async function listTrades(accountIds: string[]): Promise<TradeRow[]> {
  if (!accountIds.length) return [];
  const rows = must(
    await db().from("trades").select("*").in("account_id", accountIds).order("opened_at", { ascending: false }).limit(500),
    "trades",
  ) as Record<string, unknown>[];
  return rows.map(toTrade);
}

export async function insertTrade(t: {
  account_id: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entry_px: number;
  stop_px: number;
  risk_usd: number;
  signal_date: string | null;
  note: string | null;
}): Promise<void> {
  must(await db().from("trades").insert(t), "insert trade");
}

export async function closeTrade(
  id: string,
  patch: { exit_px: number; pnl_usd: number; r_mult: number | null; exit_reason: string; note: string | null },
): Promise<TradeRow | null> {
  const rows = must(
    await db()
      .from("trades")
      .update({ ...patch, status: "closed", closed_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "open")
      .select("*"),
    "close trade",
  ) as Record<string, unknown>[];
  return rows.length ? toTrade(rows[0]) : null;
}

export async function deleteTrade(id: string): Promise<void> {
  must(await db().from("trades").delete().eq("id", id), "delete trade");
}

// ── Systemtilstand / lås ───────────────────────────────────────────────────
export interface SystemState {
  refresh_started_at: string | null;
  refresh_ok_at: string | null;
  last_error: string | null;
  credits_left: number | null;
}

export async function getSystemState(): Promise<SystemState> {
  const row = must(
    await db().from("system_state").select("refresh_started_at,refresh_ok_at,last_error,credits_left").eq("id", 1).maybeSingle(),
    "system_state",
  );
  return (
    (row as SystemState | null) ?? { refresh_started_at: null, refresh_ok_at: null, last_error: null, credits_left: null }
  );
}

export async function tryLockRefresh(staleSeconds = 240): Promise<boolean> {
  return Boolean(must(await db().rpc("try_lock_refresh", { stale_seconds: staleSeconds }), "try_lock_refresh"));
}

/**
 * Opdateringslås med ejer-token (HM-SEC1). Token = refresh_started_at for den kørsel, der tog låsen (sat af databasen),
 * så der kræves ingen ny kolonne eller funktion: både tag, forlæng og slip er betingede UPDATE ... WHERE refresh_started_at = token.
 * En kørsel, hvis lås er udløbet og overtaget, rammer 0 rækker og kan hverken forlænge eller slippe den nyere lås.
 */
export type LockToken = string;

const missingRpc = (e: { code?: string; message: string } | null, name: string) =>
  e !== null && ((e.code ?? "") === "PGRST202" || (e.code ?? "") === "42883" || e.message.includes(name));

export async function acquireRefreshLock(staleSeconds = 240): Promise<LockToken | null> {
  const staleBefore = new Date(Date.now() - staleSeconds * 1000).toISOString();
  const now = new Date().toISOString();
  const rows = must(
    await db()
      .from("system_state")
      .update({ refresh_started_at: now, updated_at: now })
      .eq("id", 1)
      .or(`refresh_started_at.is.null,refresh_started_at.lt.${staleBefore}`)
      .select("refresh_started_at"),
    "acquire lock",
  ) as { refresh_started_at: string }[] | null;
  return rows?.length === 1 ? rows[0].refresh_started_at : null;
}

/** Hjerteslag: forlæng egen lås. Returnerer det nye token, eller null hvis låsen ikke længere er vores. */
export async function heartbeatRefreshLock(token: LockToken): Promise<LockToken | null> {
  const now = new Date().toISOString();
  const rows = must(
    await db().from("system_state").update({ refresh_started_at: now, updated_at: now }).eq("id", 1).eq("refresh_started_at", token).select("refresh_started_at"),
    "heartbeat lock",
  ) as { refresh_started_at: string }[] | null;
  return rows?.length === 1 ? rows[0].refresh_started_at : null;
}

/**
 * Slip egen lås (kun hvis refresh_started_at stadig er vores token). ok = null: rør ikke FX-status (aktiejobbet).
 * Returnerer false, hvis låsen var overtaget af en nyere kørsel; så skrives intet.
 */
export async function releaseRefreshLock(token: LockToken, ok: boolean | null, error: string | null, credits: number | null): Promise<boolean> {
  const patch: Record<string, unknown> = { refresh_started_at: null, updated_at: new Date().toISOString() };
  if (ok !== null) {
    patch.last_error = error;
    if (ok) patch.refresh_ok_at = new Date().toISOString();
  }
  if (credits !== null) patch.credits_left = credits;
  const rows = must(await db().from("system_state").update(patch).eq("id", 1).eq("refresh_started_at", token).select("id"), "release lock") as unknown[] | null;
  return (rows?.length ?? 0) === 1;
}

export async function finishRefresh(ok: boolean, error: string | null, credits: number | null, token?: LockToken | null): Promise<void> {
  if (token) {
    if (!(await releaseRefreshLock(token, ok, error, credits))) console.warn("[refresh] låsen var overtaget af en nyere kørsel; status ikke skrevet");
    return;
  }
  const patch: Record<string, unknown> = {
    refresh_started_at: null,
    last_error: error,
    updated_at: new Date().toISOString(),
  };
  if (ok) patch.refresh_ok_at = new Date().toISOString();
  if (credits !== null) patch.credits_left = credits;
  must(await db().from("system_state").update(patch).eq("id", 1), "finish refresh");
}

// ── Login-forsøg ───────────────────────────────────────────────────────────
export async function recentFailedLogins(ip: string, minutes: number): Promise<number> {
  const since = new Date(Date.now() - minutes * 60000).toISOString();
  const res = await db()
    .from("auth_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip", ip)
    .eq("ok", false)
    .gte("ts", since);
  if (res.error) throw new DbError(`auth_attempts: ${res.error.message}`);
  return res.count ?? 0;
}

export async function recordLogin(ip: string, ok: boolean): Promise<void> {
  must(await db().from("auth_attempts").insert({ ip, ok }), "record login");
}

/** Gem et forsøg som forkert med det samme (reservation før tællingen) og returnér rækkens id. */
export async function reserveAttempt(key: string): Promise<number> {
  const row = must(await db().from("auth_attempts").insert({ ip: key, ok: false }).select("id").single(), "reserve attempt") as { id: number };
  return row.id;
}

/**
 * Atomar reservation (Postgres-funktionen reserve_login_attempt fra migration 20261217000000): insert og tælling i
 * samme transaktion under en lås pr. nøgle. Findes funktionen ikke endnu (migrationen ikke kørt), returneres null,
 * og kalderen bruger den gamle insert+count.
 */
export async function reserveAttemptAtomic(key: string, minutes: number, max: number): Promise<{ id: number | null; n: number } | null> {
  const res = await db().rpc("reserve_login_attempt", { p_key: key, p_minutes: minutes, p_max: max });
  if (res.error) {
    const code = (res.error as { code?: string }).code ?? "";
    if (code === "PGRST202" || code === "42883" || /reserve_login_attempt/.test(res.error.message)) return null;
    throw new DbError(`reserve attempt: ${res.error.message}`);
  }
  const d = res.data as { id?: unknown; n?: unknown } | null;
  if (!d || typeof d !== "object" || typeof d.n !== "number") throw new DbError("reserve attempt: unexpected answer");
  return { id: typeof d.id === "number" ? d.id : null, n: d.n };
}

/** Fjern reservationer (forsøg, der blev afvist af spærringen, skal ikke forlænge den). */
export async function dropAttempts(ids: number[]): Promise<void> {
  must(await db().from("auth_attempts").delete().in("id", ids), "drop attempts");
}

/** Markér reserverede forsøg som vellykkede. */
export async function markAttemptsOk(ids: number[]): Promise<void> {
  must(await db().from("auth_attempts").update({ ok: true }).in("id", ids), "mark attempts ok");
}

/**
 * Slet login-forsøg ældre end `hours` timer, i hold á 1000 rækker og højst `maxBatches` hold pr. kald,
 * så et oprydningskald aldrig bliver langt. id stiger med tiden, så "id ≤ største id i holdet" rammer præcis holdet.
 */
export async function pruneAuthAttempts(hours = 24, maxBatches = 10): Promise<number> {
  const cutoff = new Date(Date.now() - hours * 3600_000).toISOString();
  let deleted = 0;
  for (let i = 0; i < maxBatches; i++) {
    const rows = must(await db().from("auth_attempts").select("id").lt("ts", cutoff).order("id", { ascending: true }).limit(1000), "auth_attempts prune") as { id: number }[] | null;
    if (!rows?.length) break;
    const maxId = rows[rows.length - 1].id;
    must(await db().from("auth_attempts").delete().lte("id", maxId).lt("ts", cutoff), "auth_attempts prune");
    deleted += rows.length;
    if (rows.length < 1000) break;
  }
  return deleted;
}

// ── Notifikationer (web push) ──────────────────────────────────────────────
export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** Kun besked, når der er noget at gøre */
  quiet: boolean;
  label: string | null;
}

/** Én brugers enheder (uid = null er ejeren). */
export async function listPushSubs(uid: string | null): Promise<PushSub[]> {
  const q = db().from("push_subs").select("endpoint,p256dh,auth,quiet,label");
  return (must(await (uid === null ? q.is("user_id", null) : q.eq("user_id", uid)).order("created_at", { ascending: true }), "push_subs") ?? []) as PushSub[];
}

/** Alle enheder med ejer — kun til notifikationsjobbet. */
export async function listAllPushSubs(): Promise<(PushSub & { user_id: string | null })[]> {
  return (must(await db().from("push_subs").select("endpoint,p256dh,auth,quiet,label,user_id").order("created_at", { ascending: true }), "push_subs") ?? []) as (PushSub & {
    user_id: string | null;
  })[];
}

/** Gem/opdatér et abonnement. Et endpoint, der allerede tilhører en anden bruger, overtages ikke: returnerer false. */
export type SavePushResult = "ok" | "taken" | "limit";

/**
 * Gem/opdatér et abonnement atomart (Postgres-funktionen save_push_sub): ejer-tjek, enhedsloft og skrivning under lås,
 * så parallelle kald hverken kan overtage en anden brugers endpoint eller komme over loftet.
 * Returnerer null, hvis funktionen ikke findes endnu (migrationen ikke kørt).
 */
export async function savePushSubAtomic(s: PushSub, uid: string | null, max: number): Promise<SavePushResult | null> {
  const res = await db().rpc("save_push_sub", { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth, p_quiet: s.quiet, p_label: s.label, p_user_id: uid, p_max: max });
  if (res.error) {
    if (missingRpc(res.error as { code?: string; message: string }, "save_push_sub")) return null;
    throw new DbError(`save push_sub: ${res.error.message}`);
  }
  const v = res.data;
  if (v === "ok" || v === "taken" || v === "limit") return v;
  throw new DbError("save push_sub: unexpected answer");
}

export async function savePushSub(s: PushSub, uid: string | null): Promise<boolean> {
  const cur = must(await db().from("push_subs").select("user_id").eq("endpoint", s.endpoint).maybeSingle(), "push_sub owner") as { user_id: string | null } | null;
  if (cur && (cur.user_id ?? null) !== uid) return false;
  must(await db().from("push_subs").upsert({ ...s, user_id: uid, fails: 0 }, { onConflict: "endpoint" }), "save push_sub");
  return true;
}

export async function deletePushSub(endpoint: string): Promise<void> {
  must(await db().from("push_subs").delete().eq("endpoint", endpoint), "delete push_sub");
}

export async function markPushOk(endpoint: string): Promise<void> {
  must(await db().from("push_subs").update({ last_ok_at: new Date().toISOString(), fails: 0 }).eq("endpoint", endpoint), "mark push ok");
}

/** Dagen (lukket handelsdag) der sidst er sendt besked for. */
export async function getAlertDay(): Promise<string | null> {
  const row = must(await db().from("system_state").select("alert_day").eq("id", 1).maybeSingle(), "alert_day") as { alert_day: string | null } | null;
  return row?.alert_day ?? null;
}

export async function setAlertDay(day: string): Promise<void> {
  must(await db().from("system_state").update({ alert_day: day }).eq("id", 1), "set alert_day");
}

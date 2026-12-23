"use server";

import { assertSession } from "@/lib/auth";
import { newAccountSettings, PHASES, SYMBOL_MAP, type AccountSettings, type Phase } from "@/lib/config";
import { loadSnapshot } from "@/lib/load";
import { repo } from "@/lib/repo";
import { DbError, type Account, type BalancePoint, type TradeRow } from "@/lib/store";
import { cleanAvatar, cleanDisplayName, createInvite, inviteStats, updateUser, type User } from "@/lib/users";

export interface ActionState {
  ok: boolean;
  error?: string;
  accounts?: Account[];
  trades?: TradeRow[];
  balances?: BalancePoint[];
  /** Sat når en ny konto er oprettet, så klienten kan skifte til den */
  newAccountId?: string;
}

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cleanName = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 40) : "");

async function state(uid: string | null, extra: Partial<ActionState> = {}): Promise<ActionState> {
  const r = repo(uid);
  const [accounts, trades, balances] = await Promise.all([r.listAccounts(), r.listTrades(), r.getBalanceHistory()]);
  return { ok: true, accounts, trades, balances, ...extra };
}

function fail(e: unknown): ActionState {
  // Egne valideringsfejl vises som de er; database- og andre interne fejl logges og vises generisk.
  if (e instanceof DbError || !(e instanceof Error)) {
    console.error("action:", e);
    return { ok: false, error: "Serverfejl — prøv igen om lidt" };
  }
  return { ok: false, error: e.message };
}

async function findAccount(uid: string | null, id: unknown): Promise<Account> {
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("Ugyldig konto");
  const acc = (await repo(uid).listAccounts()).find((a) => a.id === id);
  if (!acc) throw new Error("Kontoen findes ikke");
  return acc;
}

const LIMITS: Record<keyof Omit<AccountSettings, "phase" | "accType" | "stressCap">, [number, number]> = {
  balance: [0, 10_000_000],
  acctSize: [100, 10_000_000],
  targetPct: [0, 50],
  maxLossPct: [1, 50],
  dayLossPct: [1, 50],
  safetyUsd: [0, 100_000],
  tpBufUsd: [0, 100_000],
  kCush: [0.01, 0.95],
  capPct: [0.001, 0.05],
  lotUnits: [1, 10_000_000],
  lotStep: [0.0001, 100],
  maxOpen: [1, 20],
};

// ── Konti ──────────────────────────────────────────────────────────────────
export async function updateAccountAction(
  accountId: string,
  patch: Partial<AccountSettings>,
  opts: { name?: string; reason?: string } = {},
): Promise<ActionState> {
  try {
    const me = await assertSession();
    const acc = await findAccount(me.uid, accountId);
    const next: AccountSettings = { ...acc.settings };
    for (const [k, lim] of Object.entries(LIMITS) as [keyof typeof LIMITS, [number, number]][]) {
      const v = patch[k];
      if (v === undefined) continue;
      if (!fin(v) || v < lim[0] || v > lim[1]) throw new Error(`Ugyldig værdi for ${k}`);
      next[k] = v;
    }
    if (typeof patch.phase === "string") {
      if (!PHASES.some((p) => p.id === patch.phase)) throw new Error("Ugyldig fase");
      next.phase = patch.phase;
    }
    if (typeof patch.accType === "string") next.accType = patch.accType.slice(0, 20);
    if (typeof patch.stressCap === "boolean") next.stressCap = patch.stressCap;
    next.balance = Math.round(next.balance * 100) / 100;
    const name = cleanName(opts.name) || acc.name;
    const others = (await repo(me.uid).listAccounts()).filter((a) => a.id !== acc.id);
    if (others.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new Error("Der findes allerede en konto med det navn");
    await repo(me.uid).saveAccount(acc.id, name, next, (opts.reason ?? "manuel").slice(0, 80));
    return state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

export interface NewAccountInput {
  name: string;
  acctSize: number;
  phase: Phase;
  accType: string;
  capPct: number;
  balance: number;
}

export async function createAccountAction(inp: NewAccountInput): Promise<ActionState> {
  try {
    const me = await assertSession();
    if (!fin(inp.acctSize) || inp.acctSize < 1000 || inp.acctSize > 2_000_000) throw new Error("Ugyldig kontostørrelse");
    if (!PHASES.some((p) => p.id === inp.phase)) throw new Error("Ugyldig fase");
    if (!fin(inp.capPct) || inp.capPct < 0.001 || inp.capPct > 0.05) throw new Error("Ugyldig risiko pr. handel");
    if (!fin(inp.balance) || inp.balance <= inp.acctSize * 0.9 || inp.balance > inp.acctSize * 2) {
      throw new Error("Startbalancen skal ligge over max loss-gulvet");
    }
    const name = cleanName(inp.name);
    if (!name) throw new Error("Giv kontoen et navn");
    const existing = await repo(me.uid).listAccounts();
    if (existing.length >= 12) throw new Error("Højst 12 aktive konti");
    if (existing.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new Error("Der findes allerede en konto med det navn");
    const settings = newAccountSettings({
      acctSize: Math.round(inp.acctSize),
      phase: inp.phase,
      accType: typeof inp.accType === "string" ? inp.accType.slice(0, 20) : "",
      capPct: inp.capPct,
      balance: Math.round(inp.balance * 100) / 100,
    });
    const id = await repo(me.uid).createAccount(name, settings);
    return state(me.uid, { newAccountId: id });
  } catch (e) {
    return fail(e);
  }
}

export async function archiveAccountAction(accountId: string): Promise<ActionState> {
  try {
    const me = await assertSession();
    const acc = await findAccount(me.uid, accountId);
    const r = repo(me.uid);
    const [accounts, trades] = await Promise.all([r.listAccounts(), r.listTrades()]);
    if (accounts.length <= 1) throw new Error("Du skal have mindst én konto");
    if (trades.some((t) => t.account_id === acc.id && t.status === "open")) {
      throw new Error("Luk eller slet kontoens åbne handler først");
    }
    await r.archiveAccount(acc.id);
    return state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

// ── Handler ────────────────────────────────────────────────────────────────
export interface OpenTradeInput {
  accountId: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entryPx: number;
  stopPx: number;
  signalDate: string | null;
  note?: string;
}

export async function openTradeAction(inp: OpenTradeInput): Promise<ActionState> {
  try {
    const me = await assertSession();
    const spec = SYMBOL_MAP[inp.symbol];
    if (!spec) throw new Error("Ukendt symbol");
    if (inp.side !== 1 && inp.side !== -1) throw new Error("Ugyldig retning");
    if (!fin(inp.lots) || inp.lots <= 0 || inp.lots > 100) throw new Error("Ugyldige lots");
    if (!fin(inp.entryPx) || inp.entryPx <= 0) throw new Error("Ugyldig entrykurs");
    if (!fin(inp.stopPx) || inp.stopPx <= 0) throw new Error("Ugyldigt stop");
    if (inp.side === 1 ? inp.stopPx >= inp.entryPx : inp.stopPx <= inp.entryPx) {
      throw new Error("Stop ligger på den forkerte side af entry");
    }
    if (inp.signalDate && !/^\d{4}-\d{2}-\d{2}$/.test(inp.signalDate)) throw new Error("Ugyldig signaldato");
    const [acc, snap] = await Promise.all([findAccount(me.uid, inp.accountId), loadSnapshot()]);
    const usd = snap?.syms.find((s) => s.sym === inp.symbol)?.usdPerUnit ?? NaN;
    if (!fin(usd)) throw new Error("Mangler kurs til USD-omregning");
    // MT5-synken kan have registreret handlen, før fanen har set det
    const twin = (await repo(me.uid).listTrades()).some(
      (t) =>
        t.account_id === acc.id && t.status === "open" && t.symbol === inp.symbol && t.side === inp.side &&
        Math.abs(t.lots - inp.lots) < 0.005 && Math.abs(t.entry_px / inp.entryPx - 1) < 0.002,
    );
    if (twin) throw new Error("Handlen er allerede i journalen");
    const risk = inp.lots * Math.abs(inp.entryPx - inp.stopPx) * usd * acc.settings.lotUnits;
    await repo(me.uid).insertTrade({
      account_id: acc.id,
      symbol: inp.symbol,
      side: inp.side,
      lots: Math.round(inp.lots * 100) / 100,
      entry_px: inp.entryPx,
      stop_px: inp.stopPx,
      risk_usd: Math.round(risk * 100) / 100,
      signal_date: inp.signalDate,
      note: inp.note?.slice(0, 500) || null,
    });
    return state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

export interface CloseTradeInput {
  id: string;
  exitPx: number;
  pnlUsd: number;
  reason: string;
  note?: string;
  applyToBalance: boolean;
}

export async function closeTradeAction(inp: CloseTradeInput): Promise<ActionState> {
  try {
    const me = await assertSession();
    if (!fin(inp.exitPx) || inp.exitPx <= 0) throw new Error("Ugyldig exitkurs");
    if (!fin(inp.pnlUsd) || Math.abs(inp.pnlUsd) > 1_000_000) throw new Error("Ugyldigt resultat");
    const r = repo(me.uid);
    const open = (await r.listTrades()).find((t) => t.id === inp.id && t.status === "open");
    if (!open) throw new Error("Handlen findes ikke eller er allerede lukket");
    const pnl = Math.round(inp.pnlUsd * 100) / 100;
    const closed = await r.closeTrade(inp.id, {
      exit_px: inp.exitPx,
      pnl_usd: pnl,
      r_mult: open.risk_usd > 0 ? pnl / open.risk_usd : null,
      exit_reason: inp.reason.slice(0, 40),
      note: inp.note?.slice(0, 500) || open.note,
    });
    if (closed && inp.applyToBalance) {
      const acc = await findAccount(me.uid, open.account_id);
      await r.saveAccount(
        acc.id,
        acc.name,
        { ...acc.settings, balance: Math.round((acc.settings.balance + pnl) * 100) / 100 },
        `${open.symbol} ${open.side > 0 ? "long" : "short"} lukket`,
      );
    }
    return state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTradeAction(id: string): Promise<ActionState> {
  try {
    const me = await assertSession();
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("Ugyldigt id");
    await repo(me.uid).deleteTrade(id);
    return state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

/** Kun læsning: frisk journal, når /api/state viser, at den er ændret uden om fanen. */
export async function journalAction(): Promise<ActionState> {
  try {
    const me = await assertSession();
    return await state(me.uid);
  } catch (e) {
    return fail(e);
  }
}

// ── Profil og invitationer ─────────────────────────────────────────────────
export interface ProfileState {
  ok: boolean;
  error?: string;
  profile?: User;
}

export async function updateProfileAction(inp: { name: string; avatar: string | null }): Promise<ProfileState> {
  try {
    const me = await assertSession();
    if (!me.uid) throw new Error("Ejeren har ingen profil");
    const name = cleanDisplayName(inp.name);
    if (!name) throw new Error("Skriv dit navn");
    return { ok: true, profile: await updateUser(me.uid, { name, avatar: cleanAvatar(inp.avatar) }) };
  } catch (e) {
    return fail(e);
  }
}

export async function unlinkLinkedinAction(): Promise<ProfileState> {
  try {
    const me = await assertSession();
    if (!me.uid) throw new Error("Ejeren har ingen profil");
    return { ok: true, profile: await updateUser(me.uid, { linkedin_sub: null }) };
  } catch (e) {
    return fail(e);
  }
}

export interface InviteState {
  ok: boolean;
  error?: string;
  code?: string;
  expires?: string;
  open?: number;
  users?: number;
}

/** Kun ejeren kan invitere. Koden vises én gang; kun dens hash gemmes. */
export async function createInviteAction(note: string): Promise<InviteState> {
  try {
    const me = await assertSession();
    if (me.role !== "owner") throw new Error("Kun ejeren kan invitere");
    const stats = await inviteStats();
    if (stats.open >= 10) throw new Error("Der er allerede 10 ubrugte invitationer");
    if (stats.users >= 25) throw new Error("Højst 25 brugere");
    const inv = await createInvite(cleanDisplayName(note) || null);
    return { ok: true, code: inv.code, expires: inv.expires, open: stats.open + 1, users: stats.users };
  } catch (e) {
    return fail(e);
  }
}

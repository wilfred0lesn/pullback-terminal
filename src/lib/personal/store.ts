// MIN KANT: lagring pr. bruger (ejer = uid null) som én række i snapshots (id "pj:owner" / "pj:<uid>").
// Ingen migration og helt adskilt fra C1's trades/accounts. Højst MAX_TRADES handler (ca. 0,7 MB JSON).
// Nøglen bygges altid af sessionens uid, aldrig af brugerinput, så man kun kan se sine egne data.
import "server-only";

import { createMemo } from "../equity/memo";
import { db, hasDb, must } from "../store";
import { sanitizeAccount, sanitizeTrade, tradesHash, type PersonalAccount, type PersonalTrade } from "./rules";

export interface PersonalData {
  trades: PersonalTrade[];
  account: PersonalAccount | null;
  importedAt: string | null;
  hash: string;
}

interface Row {
  v: 1;
  trades: PersonalTrade[];
  account: PersonalAccount | null;
  importedAt: string | null;
}

const EMPTY: PersonalData = { trades: [], account: null, importedAt: null, hash: tradesHash([]) };
const rowId = (uid: string | null) => `pj:${uid ?? "owner"}`;

/** Lokal tilstand uden database: i processen */
const memory = new Map<string, PersonalData>();
const memo = createMemo(100);
const TTL = 30_000;

/** Gemte data læses også gennem valideringen, så en manipuleret række aldrig når beregningerne */
function fromRow(p: Partial<Row> | null | undefined): PersonalData {
  if (!p) return EMPTY;
  const trades = Array.isArray(p.trades) ? p.trades.flatMap((t) => {
    const r = sanitizeTrade(t);
    return r.ok ? [r.trade] : [];
  }) : [];
  const acc = sanitizeAccount(p.account ?? null);
  return { trades, account: acc.ok ? acc.account : null, importedAt: typeof p.importedAt === "string" ? p.importedAt : null, hash: tradesHash(trades) };
}

export async function getPersonal(uid: string | null): Promise<PersonalData> {
  const id = rowId(uid);
  if (!hasDb()) return memory.get(id) ?? EMPTY;
  return memo.get(id, TTL, async () => {
    const row = must(await db().from("snapshots").select("payload").eq("id", id).maybeSingle(), "min kant") as { payload: Partial<Row> } | null;
    return fromRow(row?.payload);
  });
}

export async function savePersonal(uid: string | null, data: { trades: PersonalTrade[]; account: PersonalAccount | null; importedAt: string | null }): Promise<PersonalData> {
  const id = rowId(uid);
  const next: PersonalData = { ...data, hash: tradesHash(data.trades) };
  if (!hasDb()) {
    memory.set(id, next);
    return next;
  }
  const payload: Row = { v: 1, trades: data.trades, account: data.account, importedAt: data.importedAt };
  must(await db().from("snapshots").upsert({ id, asof: new Date().toISOString(), payload }, { onConflict: "id" }), "gem min kant");
  memo.set(id, next);
  return next;
}

export async function deletePersonal(uid: string | null): Promise<number> {
  const id = rowId(uid);
  const before = (await getPersonal(uid)).trades.length;
  if (!hasDb()) memory.delete(id);
  else must(await db().from("snapshots").delete().eq("id", id), "slet min kant");
  memo.set(id, EMPTY);
  return before;
}

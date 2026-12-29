// Findes brugeren stadig, og hvilken sessionsversion har den? Læses fra users (memoiseret 60 s pr. instans),
// så et slettet eller "logget ud overalt"-brugerkonto mister adgang til API'et inden for et minut.
// Virker også uden kolonnen session_version (migrationen 20261217000000_sec1_missing_schema.sql er ikke kørt): så tjekkes
// kun, at brugeren findes, og versionen er altid 0.
import "server-only";

import { createMemo } from "./equity/memo";
import type { UserSessionState } from "./sessionRules";
import { db, must } from "./store";

const memo = createMemo(500);
export const SESSION_CHECK_TTL = 60_000;
/** Mangler kolonnen, spørges der ikke efter den igen i 10 minutter */
const MISSING_RETRY_MS = 10 * 60_000;
let columnMissingUntil = 0;

async function load(uid: string): Promise<UserSessionState> {
  if (Date.now() >= columnMissingUntil) {
    const r = await db().from("users").select("id,session_version").eq("id", uid).maybeSingle();
    if (!r.error) {
      const row = r.data as { session_version?: unknown } | null;
      return row ? { exists: true, sv: Number(row.session_version ?? 0) || 0 } : { exists: false, sv: 0 };
    }
    if (!/session_version/.test(r.error.message)) throw new Error(`users: ${r.error.message}`);
    columnMissingUntil = Date.now() + MISSING_RETRY_MS;
  }
  const row = must(await db().from("users").select("id").eq("id", uid).maybeSingle(), "users");
  return { exists: row !== null, sv: 0 };
}

export function userSessionState(uid: string): Promise<UserSessionState> {
  return memo.get(`u:${uid}`, SESSION_CHECK_TTL, () => load(uid));
}

/**
 * Log brugeren ud på alle enheder: hæv versionen. Kræver kolonnen session_version (kaster ellers).
 * Andre serverinstanser opdager det inden for SESSION_CHECK_TTL.
 */
export async function revokeSessions(uid: string): Promise<void> {
  const cur = await load(uid);
  if (!cur.exists) return;
  if (Date.now() < columnMissingUntil) throw new Error("The session_version column does not exist yet");
  must(await db().from("users").update({ session_version: cur.sv + 1 }).eq("id", uid), "revoke sessions");
  memo.delete(`u:${uid}`);
}

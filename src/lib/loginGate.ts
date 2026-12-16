// Serverdelen af login-spærringen (src/lib/loginGuard.ts): tællere i auth_attempts og advarsel til ejeren.
import "server-only";

import { ipKey, recordFailure, reserveGate, type Gate, type GuardTarget } from "./loginGuard";
import { sendPush } from "./push";
import { dropAttempts, hasDb, listPushSubs, markAttemptsOk, recentFailedLogins, recordLogin, reserveAttempt } from "./store";

const count = (key: string, minutes: number) => recentFailedLogins(key, minutes);
const record = (key: string) => recordLogin(key, false);

async function alertOwner(): Promise<void> {
  const subs = await listPushSubs(null);
  await sendPush(subs, {
    title: "Mange forkerte login-forsøg",
    body: "Over 50 forkerte forsøg på ejerens adgangskode den seneste time (fra mange IP-adresser). Login er ikke spærret; overvej at skifte adgangskoden.",
    tag: "login-alarm",
    actionable: false,
    url: "/",
  });
}

/** IPv6 tælles pr. /64-net (se ipKey). */
const keyed = (t: GuardTarget): GuardTarget => ({ ...t, ip: ipKey(t.ip) });

export type GateResult = Gate & { ids: number[] };

/**
 * Må forsøget gå videre? Forsøget reserveres i tællerne før de læses (intet kapløb ved parallelle forsøg).
 * Uden database (lokal udvikling) er der ingen spærring.
 */
export async function loginGate(t: GuardTarget): Promise<GateResult> {
  if (!hasDb()) return { ok: true, ids: [] };
  const { gate, ids } = await reserveGate(count, reserveAttempt, keyed(t));
  if (!gate.ok) {
    // Afvist: reservationen fjernes igen (tællingen er allerede læst, så loftet holder stadig), så en spærring
    // altid udløber 15 min efter det sidste forkerte forsøg — også hvis man bliver ved med at prøve.
    if (ids.length) await dropAttempts(ids).catch(() => {});
    return { ...gate, ids: [] };
  }
  return { ...gate, ids };
}

/** Forkert forsøg: IP/brugernavn er allerede talt af loginGate; her tælles kun ejer-advarslen. */
export async function loginFailed(t: GuardTarget): Promise<void> {
  if (hasDb()) await recordFailure(count, record, keyed(t), alertOwner, { reserved: true });
}

/** Vellykket forsøg: de reserverede rækker markeres ok, så de ikke tæller mod spærringen. */
export async function loginSucceeded(ids: number[]): Promise<void> {
  if (hasDb() && ids.length) await markAttemptsOk(ids).catch(() => {});
}

// Serverdelen af login-spærringen (src/lib/loginGuard.ts): tællere i auth_attempts og advarsel til ejeren.
import "server-only";

import { ipKey, recordFailure, reserveGate, reserveGateAtomic, type Gate, type GuardTarget, type Reservation } from "./loginGuard";
import { sendPush } from "./push";
import { dropAttempts, hasDb, listPushSubs, markAttemptsOk, recentFailedLogins, recordLogin, reserveAttempt, reserveAttemptAtomic } from "./store";

const count = (key: string, minutes: number) => recentFailedLogins(key, minutes);
const record = (key: string) => recordLogin(key, false);

async function alertOwner(): Promise<void> {
  const subs = await listPushSubs(null);
  await sendPush(subs, {
    title: "Many failed login attempts",
    body: "More than 50 wrong attempts at the owner's password in the last hour (from many IP addresses). Login is not blocked; consider changing the password.",
    tag: "login-alarm",
    actionable: false,
    url: "/",
  });
}

/** IPv6 tælles pr. /64-net (se ipKey). */
/** Bliver false, hvis reserve_login_attempt ikke findes (migrationen ikke kørt) */
let atomicAvailable = true;

const keyed = (t: GuardTarget): GuardTarget => ({ ...t, ip: ipKey(t.ip) });

export type GateResult = Gate & { ids: number[] };

/**
 * Må forsøget gå videre? Forsøget reserveres og tælles atomart i databasen (reserve_login_attempt), så parallelle
 * forsøg ikke kan komme over loftet. Er migrationen ikke kørt endnu, bruges den gamle insert+count.
 * Uden database (lokal udvikling) er der ingen spærring.
 */
export async function loginGate(t: GuardTarget): Promise<GateResult> {
  if (!hasDb()) return { ok: true, ids: [] };
  const k = keyed(t);
  let res: Reservation;
  if (atomicAvailable) {
    let missing = false;
    res = await reserveGateAtomic(async (key, minutes, max) => {
      const r = await reserveAttemptAtomic(key, minutes, max);
      if (r === null) {
        missing = true;
        throw new Error("reserve_login_attempt mangler");
      }
      return r;
    }, k);
    if (missing) {
      atomicAvailable = false;
      // Reservationer fra den atomare vej, der nåede at blive skrevet, før funktionen manglede, fjernes igen
      if (res.ids.length) await dropAttempts(res.ids).catch(() => {});
      res = await reserveGate(count, reserveAttempt, k);
    }
  } else {
    res = await reserveGate(count, reserveAttempt, k);
  }
  if (!res.gate.ok) {
    // Afvist: reservationen fjernes igen (tællingen er allerede læst, så loftet holder stadig), så en spærring
    // altid udløber 15 min efter det sidste forkerte forsøg — også hvis man bliver ved med at prøve.
    // Den atomare funktion fjerner selv den afviste reservation; her fjernes kun det, der stadig står.
    if (res.ids.length) {
      try {
        await dropAttempts(res.ids);
      } catch (e) {
        // Fejler sletningen, står reservationen tilbage og tæller med: spærringen bliver strengere, ikke løsere
        // (fail safe). Log uden nøgle/IP.
        console.error("[login-guard] kunne ikke fjerne afvist reservation:", e instanceof Error ? e.name : "ukendt fejl");
      }
    }
    return { ...res.gate, ids: [] };
  }
  return { ...res.gate, ids: res.ids };
}

/** Forkert forsøg: IP/brugernavn er allerede talt af loginGate; her tælles kun ejer-advarslen. */
export async function loginFailed(t: GuardTarget): Promise<void> {
  if (hasDb()) await recordFailure(count, record, keyed(t), alertOwner, { reserved: true });
}

/** Vellykket forsøg: de reserverede rækker markeres ok, så de ikke tæller mod spærringen. */
export async function loginSucceeded(ids: number[]): Promise<void> {
  if (hasDb() && ids.length) await markAttemptsOk(ids).catch(() => {});
}

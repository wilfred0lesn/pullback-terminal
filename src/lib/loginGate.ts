// Serverdelen af login-spærringen (src/lib/loginGuard.ts): tællere i auth_attempts og advarsel til ejeren.
import "server-only";

import { checkGate, recordFailure, type Gate, type GuardTarget } from "./loginGuard";
import { sendPush } from "./push";
import { hasDb, listPushSubs, recentFailedLogins, recordLogin } from "./store";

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

/** Må forsøget gå videre? Uden database (lokal udvikling) er der ingen spærring. */
export async function loginGate(t: GuardTarget): Promise<Gate> {
  return hasDb() ? checkGate(count, t) : { ok: true };
}

export async function loginFailed(t: GuardTarget): Promise<void> {
  if (hasDb()) await recordFailure(count, record, t, alertOwner);
}

/** Et vellykket login gemmes også (som før), så historikken viser begge dele. */
export async function loginSucceeded(ip: string): Promise<void> {
  if (hasDb()) await recordLogin(ip, true).catch(() => {});
}

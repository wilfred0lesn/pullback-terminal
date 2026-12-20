// Afsendelse af notifikationer (web push, VAPID). Indholdet krypteres til modtagerens browser;
// push-tjenesten (Google/Apple/Mozilla) kan ikke læse det.
import "server-only";

import webpush from "web-push";
import { composeAlert, type AlertMessage } from "./alerts";
import { composeMt5Alert } from "./mt5watch";
import type { Snapshot } from "./snapshot";
import { deletePushSub, getAlertDay, getMt5Watch, listAllAccounts, listAllPushSubs, listTrades, markPushOk, setAlertDay, type PushSub } from "./store";

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? process.env.VAPID_PUBLIC_KEY : null;
}

/** Afsenderens identitet over for push-tjenesten: terminalens egen adresse. */
function subject(): string {
  const host = process.env.VAPID_SUBJECT ?? process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!host) return "https://localhost";
  return host.startsWith("http") || host.startsWith("mailto:") ? host : `https://${host}`;
}

export interface SendResult {
  sent: number;
  removed: number;
  failed: number;
  errors: string[];
}

export async function sendPush(subs: PushSub[], msg: AlertMessage): Promise<SendResult> {
  const pub = pushPublicKey();
  const out: SendResult = { sent: 0, removed: 0, failed: 0, errors: [] };
  if (!pub || !subs.length) return out;
  const payload = JSON.stringify(msg);
  const options = {
    vapidDetails: { subject: subject(), publicKey: pub, privateKey: process.env.VAPID_PRIVATE_KEY as string },
    TTL: 12 * 3600,
    urgency: "high" as const,
    timeout: 10000,
  };
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, options);
        out.sent++;
        await markPushOk(s.endpoint).catch(() => {});
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          // Abonnementet findes ikke længere (slået fra i browseren)
          await deletePushSub(s.endpoint).catch(() => {});
          out.removed++;
        } else {
          out.failed++;
          out.errors.push(`${code ?? "netværk"}: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`);
        }
      }
    }),
  );
  return out;
}

/**
 * Kaldes efter hver opdatering: første gang en ny handelsdag er lukket med endelige kurser,
 * sendes én besked pr. abonnement. "Stille" abonnementer får kun besked, når der er noget at gøre.
 */
export async function notifyClose(snap: Snapshot): Promise<SendResult | null> {
  if (!pushPublicKey() || !snap.dataFinal) return null;
  if ((await getAlertDay()) === snap.lastClosed) return null;
  // Markér dagen først, så en samtidig eller senere kørsel ikke sender igen
  await setAlertDay(snap.lastClosed);
  const subs = await listAllPushSubs();
  if (!subs.length) return null;
  // Hver bruger får sin egen besked ud fra sine egne konti og handler
  const accounts = await listAllAccounts();
  const total: SendResult = { sent: 0, removed: 0, failed: 0, errors: [] };
  for (const uid of new Set(subs.map((s) => s.user_id))) {
    const mine = accounts.filter((a) => a.user_id === uid);
    if (!mine.length) continue;
    const msg = composeAlert(snap, mine, await listTrades(mine.map((a) => a.id)));
    const to = subs.filter((s) => s.user_id === uid && (msg.actionable || !s.quiet));
    const r = await sendPush(to, msg);
    total.sent += r.sent;
    total.removed += r.removed;
    total.failed += r.failed;
    total.errors.push(...r.errors);
  }
  return total;
}

/** Handelsdag og MT5 handler ikke selv: giv ejeren besked på alle enheder, også de "stille" (der er noget at gøre). */
export async function notifyMt5(now = Date.now()): Promise<{ ok: boolean; alert: string | null; sent: number; failed: number }> {
  const msg = composeMt5Alert(await getMt5Watch(), now);
  if (!msg) return { ok: true, alert: null, sent: 0, failed: 0 };
  const r = await sendPush((await listAllPushSubs()).filter((s) => s.user_id === null), msg);
  return { ok: r.failed === 0, alert: msg.body, sent: r.sent, failed: r.failed };
}

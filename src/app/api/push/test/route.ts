import { NextResponse } from "next/server";
import { composeAlert } from "@/lib/alerts";
import { getSession } from "@/lib/auth";
import { pushPublicKey, sendPush } from "@/lib/push";
import { limitKey, limits } from "@/lib/rateLimit";
import { readJsonCapped } from "@/lib/readJson";
import { tooMany } from "@/lib/tooMany";
import { getSnapshot, hasDb, listAccounts, listPushSubs, listTrades } from "@/lib/store";

/** Send en prøvebesked til én enhed: den besked, der ville være sendt ved seneste close. */
export async function POST(req: Request) {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  // Prøvebeskeder pr. bruger: 3 i træk, derefter én pr. 5. minut
  const lim = limits.pushTest.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  if (!hasDb() || !pushPublicKey()) return NextResponse.json({ ok: false, error: "Notifications are not set up on the server" }, { status: 400 });
  let endpoint: unknown;
  try {
    endpoint = (await readJsonCapped<{ endpoint?: unknown }>(req, 4096))?.endpoint;
  } catch {
    endpoint = null;
  }
  const sub = (await listPushSubs(me.uid)).find((s) => s.endpoint === endpoint);
  if (!sub) return NextResponse.json({ ok: false, error: "The device is not subscribed" }, { status: 404 });
  const [snap, accounts] = await Promise.all([getSnapshot(), listAccounts(me.uid)]);
  const trades = await listTrades(accounts.map((a) => a.id));
  if (!snap) return NextResponse.json({ ok: false, error: "No data yet" }, { status: 400 });
  const msg = composeAlert(snap, accounts, trades);
  const res = await sendPush([sub], { ...msg, title: `TEST · ${msg.title}`, tag: "test" });
  return NextResponse.json({ ok: res.sent === 1, error: res.sent === 1 ? undefined : (res.errors[0] ?? (res.removed ? "The subscription had expired. Turn notifications on again" : "The test message could not be sent")) });
}

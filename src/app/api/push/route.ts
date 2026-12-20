import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { pushPublicKey } from "@/lib/push";
import { limitKey, limits } from "@/lib/rateLimit";
import { readJsonCapped } from "@/lib/readJson";
import { deletePushSub, hasDb, listPushSubs, savePushSub, savePushSubAtomic } from "@/lib/store";

/** Lille JSON-krop: endpoint ≤ 1000 tegn + nøgler */
const JSON_MAX_BYTES = 8192;
const MAX_DEVICES = 20;
const B64URL = /^[A-Za-z0-9_-]{16,200}$/;

/** Kun adresser hos kendte push-tjenester accepteres, så serveren ikke kan bringes til at kalde vilkårlige værter. */
function validEndpoint(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 1000) return false;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return false;
    // Kun de egentlige push-tjenester (Chrome/Edge via FCM, Safari, Firefox, Windows/WNS)
    return (
      u.hostname === "fcm.googleapis.com" ||
      u.hostname === "updates.push.services.mozilla.com" ||
      /(^|\.)push\.apple\.com$/.test(u.hostname) ||
      /(^|\.)notify\.windows\.com$/.test(u.hostname)
    ) && (u.port === "" || u.port === "443");
  } catch {
    return false;
  }
}

/** Status: er notifikationer sat op på serveren, og hvilke enheder abonnerer? */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  const key = pushPublicKey();
  if (!hasDb() || !key) return NextResponse.json({ ok: true, configured: false, publicKey: null, subs: [] });
  const subs = await listPushSubs(me.uid);
  return NextResponse.json({ ok: true, configured: true, publicKey: key, subs: subs.map((s) => ({ endpoint: s.endpoint, quiet: s.quiet, label: s.label })) });
}

/** Gem (eller opdatér) denne enheds abonnement. */
export async function POST(req: Request) {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  const lim = limits.push.take(limitKey(me.uid));
  if (!lim.ok) return NextResponse.json({ ok: false, error: "For mange forsøg — vent lidt" }, { status: 429, headers: { "Retry-After": String(lim.retryAfter) } });
  if (!hasDb() || !pushPublicKey()) return NextResponse.json({ ok: false, error: "Notifikationer er ikke sat op på serveren" }, { status: 400 });
  let body: { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; quiet?: unknown; label?: unknown };
  try {
    body = await readJsonCapped(req, JSON_MAX_BYTES);
    if (!body || typeof body !== "object") throw new Error("ugyldig");
  } catch {
    return NextResponse.json({ ok: false, error: "Ugyldig forespørgsel" }, { status: 400 });
  }
  const sub = body.subscription;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!validEndpoint(sub?.endpoint) || typeof p256dh !== "string" || typeof auth !== "string" || !B64URL.test(p256dh) || !B64URL.test(auth)) {
    return NextResponse.json({ ok: false, error: "Ugyldigt abonnement" }, { status: 400 });
  }
  const row = {
    endpoint: sub!.endpoint as string,
    p256dh,
    auth,
    quiet: body.quiet === true,
    label: typeof body.label === "string" ? body.label.replace(/[\u0000-\u001f]/g, "").slice(0, 60) : null,
  };
  // Atomart: ejer-tjek, enhedsloft og skrivning i én databasetransaktion (save_push_sub)
  let result = await savePushSubAtomic(row, me.uid, MAX_DEVICES);
  if (result === null) {
    // Migrationen er ikke kørt endnu: gammel vej (tjek og skriv hver for sig)
    if ((await listPushSubs(me.uid)).length >= MAX_DEVICES) result = "limit";
    else result = (await savePushSub(row, me.uid)) ? "ok" : "taken";
  }
  if (result === "limit") return NextResponse.json({ ok: false, error: "For mange enheder — slå en fra først" }, { status: 400 });
  if (result === "taken") return NextResponse.json({ ok: false, error: "Enheden er tilknyttet en anden bruger — slå notifikationer fra dér først" }, { status: 409 });
  return NextResponse.json({ ok: true });
}

/** Slå en enhed fra. */
export async function DELETE(req: Request) {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  if (!hasDb()) return NextResponse.json({ ok: false }, { status: 400 });
  let endpoint: unknown;
  try {
    endpoint = (await readJsonCapped<{ endpoint?: unknown }>(req, JSON_MAX_BYTES))?.endpoint;
  } catch {
    endpoint = null;
  }
  if (typeof endpoint !== "string" || endpoint.length > 1000) return NextResponse.json({ ok: false, error: "Ugyldig forespørgsel" }, { status: 400 });
  // Man kan kun slå sine egne enheder fra
  if (!(await listPushSubs(me.uid)).some((s) => s.endpoint === endpoint)) return NextResponse.json({ ok: true });
  await deletePushSub(endpoint);
  return NextResponse.json({ ok: true });
}

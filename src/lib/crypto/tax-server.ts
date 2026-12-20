// CRYPTO · skattelog, serverdelen: faste kilder, lofter og tidsfrister. Kun ejeren kalder dem (se src/app/api/crypto).
import "server-only";

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createLimiter, limitKey } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";

export const NO_STORE = { "Cache-Control": "no-store" };
/** Eget loft for skattelogens ruter: en hel gennemgang tager mange kald, men en løbsk klient bremses */
const limiter = createLimiter({ capacity: 60, refillPerSec: 1 });

/** null = må gerne; ellers svaret, der skal sendes */
export async function ownerOnly(): Promise<NextResponse | null> {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false, error: "Ikke logget ind" }, { status: 401, headers: NO_STORE });
  if (me.role !== "owner") return NextResponse.json({ ok: false, error: "Kun ejeren" }, { status: 403, headers: NO_STORE });
  const lim = limiter.take(limitKey(me.uid));
  return lim.ok ? null : tooMany(lim.retryAfter);
}

export class Upstream extends Error {
  constructor(public status: number) {
    super(`upstream ${status}`);
  }
}
/** Hent JSON fra en fast adresse med tidsfrist og loft over størrelsen */
export async function getJson(url: string, init: RequestInit = {}, ms = 10000, maxBytes = 4_000_000): Promise<unknown> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms), cache: "no-store", redirect: "error" });
  if (!r.ok) throw new Upstream(r.status);
  const text = await r.text();
  if (text.length > maxBytes) throw new Upstream(502);
  return JSON.parse(text);
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

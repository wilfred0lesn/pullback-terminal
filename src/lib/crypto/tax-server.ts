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
  if (!me) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (me.role !== "owner") return NextResponse.json({ ok: false, error: "Only the owner can see this" }, { status: 403, headers: NO_STORE });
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

// Fast offentligt RPC (browseren får 403 der)
const SOL_RPC = "https://api.mainnet-beta.solana.com";
export async function solRpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = (await getJson(SOL_RPC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 12000)) as { result?: T; error?: { code?: number } };
      if (r.error) throw new Upstream(r.error.code === 429 ? 429 : 502);
      return r.result as T;
    } catch (e) {
      if (i >= 3) throw e;
      await sleep(e instanceof Upstream && e.status === 429 ? 2500 * (i + 1) : 800 * (i + 1));
    }
  }
}

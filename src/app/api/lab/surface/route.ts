import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { labSurfaceSource } from "@/lib/lab/store";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * LAB-overflade: {ok, asOf, months, streams, sharpe12, bad?}. Kun for indloggede; eget loft pr. bruger.
 * Kilde: snapshots-rækken "lab_surface" (lagt op med scripts/lab-publish.ts), ellers den bundtede
 * research/lab-surface.json. Cache 5 min pr. instans (src/lib/lab/source.ts).
 */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false, error: "Ikke logget ind" }, { status: 401, headers: NO_STORE });
  const lim = limits.labSurface.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  const { body } = await labSurfaceSource.get();
  return NextResponse.json(body, { headers: NO_STORE });
}

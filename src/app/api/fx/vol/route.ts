import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { fxVol } from "@/lib/data/fxvol";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GARCH-volatilitetskontekst pr. live-par. Svar: {ok, asof, syms, rows: (FxVolCtx | null)[]}
 * (rows i samme rækkefølge som syms; null = for lidt historik eller intet konvergerende fit).
 */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401, headers: NO_STORE });
  const lim = limits.fxVol.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  try {
    const r = await fxVol();
    return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, error: "The volatility could not be calculated" }, { status: 500, headers: NO_STORE });
  }
}

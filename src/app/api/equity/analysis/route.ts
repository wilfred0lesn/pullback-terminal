import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { analyzeSymbol } from "@/lib/equity/analysis";
import { eqLookupAny } from "@/lib/equity/universe";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Quants analyser for én aktie (eller SPY) mod SPY, beregnet fra eq_bars (0 credits).
 * Svar: {ok, sym, asof, n, analyses: AnalysisPanel[]}
 */
export async function GET(req: NextRequest) {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401, headers: NO_STORE });
  const lim = limits.analysis.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  // Kun symboler fra universet (+ SPY): brugerens input bruges aldrig direkte
  const u = eqLookupAny(req.nextUrl.searchParams.get("sym"));
  if (!u) return NextResponse.json({ ok: false, error: "Unknown symbol" }, { status: 400, headers: NO_STORE });
  try {
    const r = await analyzeSymbol(u.sym);
    return NextResponse.json({ ok: true, sym: r.sym, asof: r.asof, n: r.n, analyses: r.analyses }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, error: "The analyses could not be calculated" }, { status: 500, headers: NO_STORE });
  }
}

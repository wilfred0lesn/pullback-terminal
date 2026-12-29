import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { favoritesStructure } from "@/lib/equity/analysis";
import { addFavorite, getFavorites, removeFavorite, toItems, type FavResult } from "@/lib/equity/favorites";
import { limitKey, limits } from "@/lib/rateLimit";
import { readJsonCapped } from "@/lib/readJson";
import { tooMany } from "@/lib/tooMany";

const NO_STORE = { "Cache-Control": "no-store" };
const unauthorized = () => NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401, headers: NO_STORE });

/** Brugerens favoritliste (ejer: uid null). Svar: {ok, items: {sym, benchmark?}[], structure?: AnalysisPanel} */
async function respond(syms: string[]) {
  // PCA/korrelation kun ved ≥ 3 aktier (uden SPY); fejl her må ikke vælte listen
  const structure = await favoritesStructure(syms).catch(() => null);
  return NextResponse.json({ ok: true, items: toItems(syms), ...(structure ? { structure } : {}) }, { headers: NO_STORE });
}

function failed(r: Extract<FavResult, { ok: false }>) {
  return NextResponse.json({ ok: false, error: r.error }, { status: r.status, headers: NO_STORE });
}

export async function GET() {
  const m = await getSession();
  if (!m) return unauthorized();
  const lim = limits.watchlist.take(limitKey(m.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  try {
    return await respond(await getFavorites(m.uid));
  } catch {
    return NextResponse.json({ ok: false, error: "The list could not be loaded" }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: NextRequest) {
  const m = await getSession();
  if (!m) return unauthorized();
  const lim = limits.watchlist.take(limitKey(m.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  let sym: unknown = null;
  try {
    sym = (await readJsonCapped<{ sym?: unknown }>(req, 4096))?.sym;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400, headers: NO_STORE });
  }
  try {
    const r = await addFavorite(m.uid, sym);
    return r.ok ? await respond(r.syms) : failed(r);
  } catch {
    return NextResponse.json({ ok: false, error: "The list could not be saved" }, { status: 500, headers: NO_STORE });
  }
}

export async function DELETE(req: NextRequest) {
  const m = await getSession();
  if (!m) return unauthorized();
  const lim = limits.watchlist.take(limitKey(m.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  try {
    const r = await removeFavorite(m.uid, req.nextUrl.searchParams.get("sym"));
    return r.ok ? await respond(r.syms) : failed(r);
  } catch {
    return NextResponse.json({ ok: false, error: "The list could not be saved" }, { status: 500, headers: NO_STORE });
  }
}

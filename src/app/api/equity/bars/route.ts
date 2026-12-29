import { NextResponse, type NextRequest } from "next/server";
import { hasSession } from "@/lib/auth";
import { localEqBars } from "@/lib/equity/local";
import { getEqBars } from "@/lib/equity/store";
import type { EqBarsResponse } from "@/lib/equity/types";
import { eqLookup } from "@/lib/equity/universe";
import { hasDb } from "@/lib/store";

/** Ca. 2 års dagsbars for én aktie i universet, ældste først. */
export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ ok: false } satisfies EqBarsResponse, { status: 401 });
  // Kun symboler fra universet: brugerens input sendes aldrig videre som det er
  const u = eqLookup(req.nextUrl.searchParams.get("sym"));
  if (!u) return NextResponse.json({ ok: false, error: "Unknown symbol" } satisfies EqBarsResponse, { status: 400 });
  try {
    const since = new Date(Date.now() - 2 * 366 * 86400000).toISOString().slice(0, 10);
    const bars = hasDb() ? await getEqBars(u.sym, since) : localEqBars(u.sym).filter((b) => b.d >= since);
    return NextResponse.json({ ok: true, sym: u.sym, bars } satisfies EqBarsResponse, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Prices could not be loaded" } satisfies EqBarsResponse, { status: 500 });
  }
}

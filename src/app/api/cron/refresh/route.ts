import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runEquityRefresh } from "@/lib/equity/refresh";
import { runRefresh } from "@/lib/refresh";
import { pruneAuthAttempts } from "@/lib/store";

export const maxDuration = 300;

/** Kaldes af Vercel Cron med "Authorization: Bearer $CRON_SECRET". */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret ?? ""}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (!secret || a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  // slot=aktier-* kører aktiejobbet; alle andre slots kører FX-opdateringen som før
  const slot = req.nextUrl.searchParams.get("slot") ?? "";
  const result = slot.startsWith("aktier") ? await runEquityRefresh() : await runRefresh();
  // Morgenkørslen rydder login-forsøg ældre end et døgn op. Må aldrig vælte cron-jobbet.
  let pruned: number | undefined;
  if (slot === "morgen") pruned = await pruneAuthAttempts().catch(() => undefined);
  return NextResponse.json(pruned === undefined ? result : { ...result, pruned }, { status: result.ok ? 200 : 500 });
}

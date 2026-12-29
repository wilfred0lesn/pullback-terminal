import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runTrend } from "@/lib/crypto/trend-server";
import { runEquityRefresh } from "@/lib/equity/refresh";
import { notifyMt5 } from "@/lib/push";
import { runRefresh } from "@/lib/refresh";
import { pruneAuthAttempts } from "@/lib/store";
import { skipBeforeNyClose } from "@/lib/cronGuard";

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
  // mt5-*: er MT5 klar til at handle i dag? Henter ingen kurser
  if (slot.startsWith("mt5")) {
    const r = await notifyMt5();
    return NextResponse.json(r, { status: r.ok ? 200 : 500 });
  }
  // trend-*: papirhandel i krypto efter UTC-døgnets luk. trend-2 er dagens andet og sidste forsøg
  if (slot.startsWith("trend")) {
    const r = await runTrend(slot === "trend-2");
    return NextResponse.json(r, { status: r.ok ? 200 : 500 });
  }
  // 21:07 UTC ligger før 17:00 New York om vinteren: spring FX-kørslen over (22:07 UTC tager den)
  if (skipBeforeNyClose(slot, Date.now())) {
    return NextResponse.json({ ok: true, skipped: "before 17:00 New York" });
  }
  const result = slot.startsWith("aktier") ? await runEquityRefresh() : await runRefresh();
  // Morgenkørslen rydder login-forsøg ældre end et døgn op. Må aldrig vælte cron-jobbet.
  let pruned: number | undefined;
  if (slot === "morgen") pruned = await pruneAuthAttempts().catch(() => undefined);
  return NextResponse.json(pruned === undefined ? result : { ...result, pruned }, { status: result.ok ? 200 : 500 });
}

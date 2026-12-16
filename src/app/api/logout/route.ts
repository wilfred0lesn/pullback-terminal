import { NextResponse, type NextRequest } from "next/server";
import { getSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { revokeSessions } from "@/lib/sessionVersion";
import { hasDb } from "@/lib/store";

/**
 * Log ud. Med ?all=1 logges en inviteret bruger ud på alle enheder (kræver kolonnen session_version).
 * Ejeren logges ud overalt ved at hæve OWNER_SESSION_VERSION i Vercel (eller skifte SESSION_SECRET).
 */
export async function POST(req: NextRequest) {
  let revoked = false;
  if (req.nextUrl.searchParams.get("all") === "1") {
    const me = await getSession();
    if (me?.uid && hasDb()) revoked = await revokeSessions(me.uid).then(() => true, () => false);
  }
  const res = NextResponse.json({ ok: true, revoked });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return res;
}

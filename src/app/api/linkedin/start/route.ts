import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { LI_STATE_COOKIE, linkedinConfigured, redirectUri, signState, type LiMode } from "@/lib/linkedin";

/** Send brugeren til LinkedIn. mode: login (log ind), register (udfyld registreringen), link (knyt til min profil). */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  if (!linkedinConfigured()) return NextResponse.redirect(new URL("/login?li=off", origin));
  const m = req.nextUrl.searchParams.get("mode");
  const mode: LiMode = m === "register" || m === "link" ? m : "login";
  if (mode === "link") {
    const me = await getSession();
    if (!me?.uid) return NextResponse.redirect(new URL("/login", origin));
  }
  const invite = (req.nextUrl.searchParams.get("invite") ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 20);
  const nonce = randomBytes(16).toString("base64url");
  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: process.env.LINKEDIN_CLIENT_ID as string,
    redirect_uri: redirectUri(origin),
    scope: "openid profile",
    state: nonce,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(LI_STATE_COOKIE, await signState({ mode, nonce, invite: invite || undefined }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}

import { jwtVerify } from "jose";
import { NextResponse, type NextRequest } from "next/server";

// Optimistisk adgangstjek før siden rendes. Den egentlige kontrol sker igen
// i server-komponenter, server actions og API-ruter (src/lib/auth.ts).
const SESSION_COOKIE = "qs_session";

export async function proxy(req: NextRequest) {
  const secret = process.env.SESSION_SECRET;
  const configured = Boolean(secret && process.env.TERMINAL_PASSCODE);
  if (!configured) {
    // Lokal udvikling uden adgangskode: åbent. I produktion: lukket.
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return NextResponse.redirect(new URL("/login", req.url));
  }
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
      if (payload.role === "owner" || (payload.role === "user" && typeof payload.uid === "string")) return NextResponse.next();
    } catch {
      // ugyldig eller udløbet → login
    }
  }
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "Ikke logget ind" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

// Offentlige stier springes over. Hvert navn er forankret, så fx en fremtidig side /registerAdmin eller /login-x
// IKKE slipper uden om tjekket. Sider og API-ruter må kun efterfølges af slut, "/" (slut) eller ".rsc" o.l.
// (Nexts transport-varianter) — IKKE af "/noget": en fremtidig under-rute som /api/login/x eller /login/x kræver
// login. Mapperne _next/static, _next/image og icons må have børn. Testet med Nexts egen matcher i
// tests/security.test.ts. API-ruter står med fuld sti, så nye under-ruter (fx /api/invite/ny) automatisk kræver login.
// Skal være en literal (Next læser den statisk ved build).
export const config = {
  matcher: [
    "/((?!(?:(?:login|register|api/login|api/logout|api/register|api/invite/check|api/linkedin/(?:start|callback|pending)|api/cron/refresh|favicon\\.ico|apple-icon\\.png|manifest\\.webmanifest|sw\\.js)(?:/|\\.[A-Za-z0-9]+)?$|(?:_next/static|_next/image|icons)(?:[/.]|$))).*)",
  ],
};

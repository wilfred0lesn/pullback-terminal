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

// Offentlige stier springes over. Hvert navn er forankret (efterfølges af "/", "." eller slut), så fx en
// fremtidig side /registerAdmin eller /login-x IKKE slipper uden om tjekket. "." tillades, fordi Next kan
// spørge efter transport-varianter som /login.rsc. Testet med Nexts egen matcher i tests/proxy.test.ts.
// Skal være en literal (Next læser den statisk ved build).
export const config = {
  matcher: [
    "/((?!(?:login|register|api/login|api/logout|api/register|api/invite|api/linkedin|api/cron|_next/static|_next/image|icons|favicon\\.ico|apple-icon\\.png|manifest\\.webmanifest|sw\\.js)(?:[/.]|$)).*)",
  ],
};

import { NextResponse, type NextRequest } from "next/server";
import { createSessionToken, getSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { exchange, LI_PENDING_COOKIE, LI_STATE_COOKIE, linkedinConfigured, readState } from "@/lib/linkedin";
import { cleanDisplayName, findByLinkedin, getUser, savePending, updateUser } from "@/lib/users";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, origin));
    res.cookies.set(LI_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };
  if (!linkedinConfigured()) return go("/login?li=off");
  const st = await readState(req.cookies.get(LI_STATE_COOKIE)?.value);
  const code = req.nextUrl.searchParams.get("code");
  // state skal matche den cookie, vi selv satte, ellers kommer svaret ikke fra vores egen forespørgsel
  if (!st || !code || code.length > 2000 || req.nextUrl.searchParams.get("state") !== st.nonce) return go("/login?li=fejl");
  const back = st.mode === "register" ? `/register?${st.invite ? `invite=${encodeURIComponent(st.invite)}&` : ""}` : st.mode === "link" ? "/?" : "/login?";
  let p;
  try {
    p = await exchange(code, origin);
  } catch {
    return go(`${back}li=fejl`);
  }

  if (st.mode === "login") {
    const user = await findByLinkedin(p.sub);
    if (!user) return go("/login?li=ukendt");
    const res = go("/");
    res.cookies.set(SESSION_COOKIE, await createSessionToken({ role: "user", uid: user.id }), sessionCookieOptions);
    return res;
  }

  if (st.mode === "link") {
    const me = await getSession();
    const user = me?.uid ? await getUser(me.uid) : null;
    if (!user) return go("/login");
    try {
      // Navn og billede fra LinkedIn udfylder kun det, brugeren ikke selv har sat
      await updateUser(user.id, { linkedin_sub: p.sub, ...(user.avatar || !p.avatar ? {} : { avatar: p.avatar }) });
    } catch {
      return go("/?li=optaget");
    }
    return go("/?li=ok");
  }

  // register: gem oplysningerne kort, så registreringssiden kan udfylde felterne
  if (await findByLinkedin(p.sub)) return go("/login?li=findes");
  const id = await savePending({ sub: p.sub, name: cleanDisplayName(p.name), avatar: p.avatar });
  const res = go(`${back}li=ok`);
  res.cookies.set(LI_PENDING_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 1200 });
  return res;
}

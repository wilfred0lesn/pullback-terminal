import { NextResponse, type NextRequest } from "next/server";
import { readJsonCapped } from "@/lib/readJson";
import { authConfigured, checkPasscode, createSessionToken, OWNER, SESSION_COOKIE, sessionCookieOptions, verifyPassword, type Me } from "@/lib/auth";
import { loginFailed, loginGate, loginSucceeded } from "@/lib/loginGate";
import { clientIp, type GuardTarget } from "@/lib/loginGuard";
import { cleanUsername, findLogin } from "@/lib/users";

export async function POST(req: NextRequest) {
  if (!authConfigured()) {
    return NextResponse.json({ ok: false, error: "Adgangskode er ikke konfigureret" }, { status: 503 });
  }
  const ip = clientIp(req.headers);
  let passcode = "";
  let username = "";
  try {
    const body = await readJsonCapped<{ passcode?: unknown; username?: unknown }>(req, 4096);
    if (typeof body.passcode === "string") passcode = body.passcode.slice(0, 200);
    username = cleanUsername(body.username).slice(0, 40);
  } catch {
    return NextResponse.json({ ok: false, error: "Ugyldig forespørgsel" }, { status: 400 });
  }

  // Med brugernavn: en inviteret bruger. Uden: ejeren med terminalens adgangskode.
  const target: GuardTarget = username ? { kind: "user", ip, username } : { kind: "owner", ip };
  // Spærring pr. IP, pr. brugernavn og samlet for ejeren. Kan den ikke læses: afvis (fail closed).
  const gate = await loginGate(target);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  let me: Me | null = null;
  if (username) {
    const found = await findLogin(username).catch(() => null);
    if ((await verifyPassword(passcode, found?.passHash)) && found) me = { role: "user", uid: found.user.id };
  } else if (checkPasscode(passcode)) {
    me = OWNER;
  }
  if (!me) {
    await loginFailed(target);
    // Fast forsinkelse gør gætteri langsomt
    await new Promise((r) => setTimeout(r, 700));
    return NextResponse.json({ ok: false, error: username ? "Forkert brugernavn eller adgangskode" : "Forkert adgangskode" }, { status: 401 });
  }
  await loginSucceeded(gate.ids);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(me), sessionCookieOptions);
  return res;
}

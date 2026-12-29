import { NextResponse, type NextRequest } from "next/server";
import { readJsonCapped } from "@/lib/readJson";
import { loginFailed, loginGate, loginSucceeded } from "@/lib/loginGate";
import { clientIp } from "@/lib/loginGuard";
import { inviteValid } from "@/lib/users";

/** Er invitationskoden gyldig? Forkerte gæt tæller med i samme spærring som login. */
export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  let code = "";
  try {
    const body = await readJsonCapped<{ code?: unknown }>(req, 2048);
    if (typeof body.code === "string") code = body.code.slice(0, 40);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }
  // Kan spærringen ikke læses, afvises forsøget (fail closed)
  const gate = await loginGate({ kind: "ip", ip });
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const ok = code.length >= 8 && (await inviteValid(code));
  if (!ok) {
    await loginFailed({ kind: "ip", ip });
    await new Promise((r) => setTimeout(r, 500));
    return NextResponse.json({ ok: false, error: "The code is wrong, used or expired" }, { status: 400 });
  }
  await loginSucceeded(gate.ids);
  return NextResponse.json({ ok: true });
}

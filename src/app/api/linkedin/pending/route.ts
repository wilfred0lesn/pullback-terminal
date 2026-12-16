import { NextResponse, type NextRequest } from "next/server";
import { LI_PENDING_COOKIE } from "@/lib/linkedin";
import { getPending } from "@/lib/users";

/** Navn og billede hentet fra LinkedIn under en igangværende registrering (kun for den browser, der hentede dem). */
export async function GET(req: NextRequest) {
  const id = req.cookies.get(LI_PENDING_COOKIE)?.value;
  const p = id && /^[0-9a-f-]{36}$/i.test(id) ? await getPending(id).catch(() => null) : null;
  return NextResponse.json({ ok: true, pending: p ? { name: p.name, avatar: p.avatar } : null }, { headers: { "Cache-Control": "no-store" } });
}

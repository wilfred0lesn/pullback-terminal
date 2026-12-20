import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getMt5Watch, hasDb } from "@/lib/store";

const NO_STORE = { "Cache-Control": "no-store" };

/** Seneste melding fra MT5-vagten på ejerens Mac. Kun ejeren. */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
  if (me.role !== "owner") return NextResponse.json({ ok: false }, { status: 403, headers: NO_STORE });
  return NextResponse.json({ ok: true, watch: hasDb() ? await getMt5Watch() : null }, { headers: NO_STORE });
}

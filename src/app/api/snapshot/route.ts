import { NextResponse } from "next/server";
import { hasSession } from "@/lib/auth";
import { loadSnapshot } from "@/lib/load";

export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ ok: false }, { status: 401 });
  const snapshot = await loadSnapshot();
  return NextResponse.json({ ok: true, snapshot }, { headers: { "Cache-Control": "no-store" } });
}

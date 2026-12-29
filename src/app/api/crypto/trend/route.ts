import { NextResponse } from "next/server";
import { NO_STORE, ownerOnly } from "@/lib/crypto/tax-server";
import { getTrend } from "@/lib/crypto/trend-server";

/** GET → { state }. Papirkontoen for TREND; null før første kørsel. Kun ejeren. */
export async function GET() {
  const deny = await ownerOnly();
  if (deny) return deny;
  try {
    return NextResponse.json({ ok: true, state: await getTrend() }, { headers: NO_STORE });
  } catch (e) {
    console.error("trend", e);
    return NextResponse.json({ ok: false, error: "The account could not be loaded" }, { status: 500, headers: NO_STORE });
  }
}

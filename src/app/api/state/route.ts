import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { localEqSnapshot } from "@/lib/equity/local";
import { getEqAsof } from "@/lib/equity/store";
import { getSnapshotAsof, getSystemState, hasDb } from "@/lib/store";

/** Let status-kald som klienten poller: er der kommet et nyt snapshot? */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  if (!hasDb()) {
    return NextResponse.json({ ok: true, asof: null, refreshing: false, lastError: null, okAt: null, equityAsof: localEqSnapshot()?.asof ?? null });
  }
  const [asof, sys, equityAsof] = await Promise.all([getSnapshotAsof(), getSystemState(), getEqAsof().catch(() => null)]);
  const started = sys.refresh_started_at ? Date.parse(sys.refresh_started_at) : 0;
  return NextResponse.json({
    ok: true,
    asof,
    refreshing: started > Date.now() - 240000,
    // Den rå fejltekst (Twelve Data/Postgres) kun til ejeren; inviterede brugere får en generisk status
    lastError: sys.last_error ? (me.role === "owner" ? sys.last_error : "Seneste opdatering fejlede") : null,
    okAt: sys.refresh_ok_at ? Date.parse(sys.refresh_ok_at) : null,
    credits: sys.credits_left,
    equityAsof,
  });
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { localEqSnapshot } from "@/lib/equity/local";
import { getEqAsof } from "@/lib/equity/store";
import { journalStamp } from "@/lib/journalStamp";
import { repo } from "@/lib/repo";
import { getSnapshotAsof, getSystemState, hasDb } from "@/lib/store";

/** Stempel for brugerens konti og handler, så fanen kan se ændringer udefra (fx MT5-synken) */
async function journalOf(uid: string | null): Promise<string> {
  const r = repo(uid);
  const [accounts, trades] = await Promise.all([r.listAccounts(), r.listTrades()]);
  return journalStamp(accounts, trades);
}

/** Let status-kald som klienten poller: er der kommet et nyt snapshot? */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  if (!hasDb()) {
    return NextResponse.json({ ok: true, asof: null, refreshing: false, lastError: null, okAt: null, equityAsof: localEqSnapshot()?.asof ?? null, journal: null });
  }
  const [asof, sys, equityAsof, journal] = await Promise.all([
    getSnapshotAsof(),
    getSystemState(),
    getEqAsof().catch(() => null),
    journalOf(me.uid).catch(() => null),
  ]);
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
    journal,
  });
}

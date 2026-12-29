import { NextResponse } from "next/server";
import { hasSession } from "@/lib/auth";
import { localEqSnapshot } from "@/lib/equity/local";
import { eqMemo, TTL } from "@/lib/equity/memo";
import { getEqSnapshot } from "@/lib/equity/store";
import type { EqSnapshotResponse } from "@/lib/equity/types";
import { hasDb } from "@/lib/store";

/** Aktie-snapshot (fælles markedsdata for alle brugere). snapshot = null indtil første opdatering. */
export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ ok: false, snapshot: null } satisfies EqSnapshotResponse, { status: 401 });
  try {
    // Kort cache: snapshottet ændres kun af natjobbet, og en løbsk klient må ikke give ét DB-kald pr. forespørgsel
    const snapshot = hasDb() ? await eqMemo.get("eqsnap", TTL.snapshot, getEqSnapshot) : localEqSnapshot();
    return NextResponse.json({ ok: true, snapshot } satisfies EqSnapshotResponse, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, snapshot: null, error: "Stock data could not be loaded" } satisfies EqSnapshotResponse, {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

import { after, NextResponse } from "next/server";
import { hasSession } from "@/lib/auth";
import { runRefresh } from "@/lib/refresh";
import { ON_DEMAND_MIN_INTERVAL_MS, ON_DEMAND_RUNS_PER_DAY, takeSlot } from "@/lib/refreshBudget";
import { db, getSnapshotAsof, hasDb, must } from "@/lib/store";

export const maxDuration = 300;

/** Døgnets forbrug af on-demand-kørsler ligger som en række i snapshots (ingen migration nødvendig). */
const BUDGET_ID = "refresh_budget";

export async function POST() {
  if (!(await hasSession())) return NextResponse.json({ ok: false }, { status: 401 });
  if (!hasDb()) return NextResponse.json({ ok: false, error: "Ingen database i lokal tilstand" }, { status: 400 });
  const now = Date.now();
  const asof = await getSnapshotAsof();
  if (asof && now - asof < ON_DEMAND_MIN_INTERVAL_MS) {
    return NextResponse.json({
      ok: true,
      started: false,
      reason: `Data er under ${ON_DEMAND_MIN_INTERVAL_MS / 60000} minutter gamle`,
    });
  }
  const row = must(await db().from("snapshots").select("payload").eq("id", BUDGET_ID).maybeSingle(), "refresh budget");
  const slot = takeSlot(row?.payload ?? null, now);
  if (!slot.ok) {
    return NextResponse.json({
      ok: true,
      started: false,
      reason: `Dagens ${ON_DEMAND_RUNS_PER_DAY} opdateringer er brugt (sparer API-credits til nattens jobs)`,
    });
  }
  must(
    await db()
      .from("snapshots")
      .upsert({ id: BUDGET_ID, asof: new Date(now).toISOString(), payload: slot.next }, { onConflict: "id" }),
    "save refresh budget",
  );
  // Kører videre efter svaret er sendt (ca. 2 minutter: 20 par i hold á 8 pga. API'ets minutgrænse)
  after(async () => {
    await runRefresh();
  });
  return NextResponse.json({ ok: true, started: true }, { status: 202 });
}

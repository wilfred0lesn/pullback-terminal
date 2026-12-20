import { connection, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { dashboardSources } from "@/lib/dashboard";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";
import { buildDashboard } from "@/lib/dashboard-calc";
import type { DashboardResponse } from "@/lib/dashboard-types";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Overblik (HM-UI1): friskhed, session, signaler og pr. konto buffer/tabsgrænser/pass/positioner.
 * Kun læsning, ingen Twelve Data-kald. Auth som /api/snapshot og /api/state (hasSession() = getSession() !== null;
 * getSession bruges her for at kende brugerens uid).
 */
export async function GET() {
  // Altid ved forespørgslen (Cache Components): uden adgangskode lokalt læses ingen cookies
  await connection();
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false } satisfies DashboardResponse, { status: 401, headers: NO_STORE });
  // Loft pr. bruger (token bucket i processen), som /api/lab
  const lim = limits.dashboard.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  const dashboard = await buildDashboard(dashboardSources(me.uid), {
    onError: (where, e) => console.error(`[dashboard] ${where}:`, e instanceof Error ? e.message : String(e)),
    owner: me.role === "owner",
  });
  return NextResponse.json({ ok: true, dashboard } satisfies DashboardResponse, { headers: NO_STORE });
}

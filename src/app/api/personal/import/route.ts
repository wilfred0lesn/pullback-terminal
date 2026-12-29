import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { csvZone } from "@/lib/personal/engine";
import { importCsv } from "@/lib/personal/importer";
import { CSV_MAX_BYTES, readCapped } from "@/lib/personal/rules";
import { getPersonal, savePersonal } from "@/lib/personal/store";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

/**
 * MIN KANT: importér FTMO trading-journal.csv. Krop = rå CSV (text/csv eller text/plain), højst 1 MB.
 * Svar: {ok, added, duplicates, rejected (højst 50), rejectedCount, total}
 */
export async function POST(req: NextRequest) {
  const me = await getSession();
  if (!me) return fail("Not signed in", 401);
  const lim = limits.personalImport.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "text/csv" && type !== "text/plain" && type !== "application/vnd.ms-excel") return fail("Send the file as CSV (text/csv)", 415);
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > CSV_MAX_BYTES) return fail("The file is larger than 1 MB", 413);
  // Tæl bytes undervejs: stopper ved 1 MB, også hvis content-length mangler eller lyver
  const text = await readCapped(req.body, CSV_MAX_BYTES);
  if (text === null) return fail("The file is larger than 1 MB", 413);
  try {
    const cur = await getPersonal(me.uid);
    const r = importCsv(text, cur.trades, csvZone(cur.account));
    if (!r.ok) return fail(r.error, r.status);
    const saved = r.added ? await savePersonal(me.uid, { trades: r.trades, account: cur.account, importedAt: new Date().toISOString() }) : cur;
    return NextResponse.json(
      { ok: true, added: r.added, duplicates: r.duplicates, rejected: r.rejected, rejectedCount: r.rejectedCount, total: saved.trades.length },
      { headers: NO_STORE },
    );
  } catch {
    return fail("The trades could not be saved", 500);
  }
}

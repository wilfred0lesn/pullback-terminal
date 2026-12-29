import { NextResponse, type NextRequest } from "next/server";
import { getSession, type Me } from "@/lib/auth";
import { localSources } from "@/lib/dashboard";
import { currentTrading, type CurrentSource } from "@/lib/personal/current";
import { personalReport } from "@/lib/personal/engine";
import { modelTrading } from "@/lib/personal/model";
import { sanitizeAccount } from "@/lib/personal/rules";
import { readJsonCapped } from "@/lib/readJson";
import { deletePersonal, getPersonal, savePersonal, type PersonalData } from "@/lib/personal/store";
import { limitKey, limits } from "@/lib/rateLimit";
import { getSnapshot, hasDb, listAccounts, listTrades } from "@/lib/store";
import { tooMany } from "@/lib/tooMany";

/** Lille JSON-krop (kontoindstillinger / bekræftelse) */
const JSON_MAX_BYTES = 4096;
const NO_STORE = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

/** Fælles for alle metoder: session + loft pr. bruger. Data hentes altid for sessionens egen bruger. */
async function gate(): Promise<{ me: Me } | { res: NextResponse }> {
  const me = await getSession();
  if (!me) return { res: fail("Ikke logget ind", 401) };
  const lim = limits.personal.take(limitKey(me.uid));
  if (!lim.ok) return { res: tooMany(lim.retryAfter) };
  return { me };
}

/** Lokal udvikling uden database læser konti fra filen uden at skrive i den */
const currentSource = (): CurrentSource =>
  hasDb() ? { listAccounts, listTrades } : { listAccounts: (uid) => localSources(uid).accounts(), listTrades: (ids) => localSources(null).trades(ids) };

async function respond(uid: string | null, d: PersonalData, summaryOnly: boolean) {
  const full = await personalReport(d.hash, d.trades, d.account);
  // report.trades (AnalyzedTrade[], ca. 350 B pr. handel, højst ~0,7 MB) bruges af siden; ?summary=1 udelader den
  const report = full && summaryOnly ? { ...full, trades: [] } : full;
  const cur = await currentTrading(uid, full?.trades ?? [], currentSource());
  const model = await modelTrading(full?.trades ?? [], cur?.accounts ?? [], hasDb() ? getSnapshot : localSources(null).snapshot);
  if (model && summaryOnly) for (const m of [model.journal, ...Object.values(model.accounts)]) if (m) m.trades = [];
  const current = cur && summaryOnly ? { accounts: cur.accounts.map((a) => ({ ...a, trades: [] })) } : cur;
  return NextResponse.json(
    { ok: true, account: d.account, importedAt: d.importedAt, count: d.trades.length, report, current, model },
    { headers: NO_STORE },
  );
}

/** MIN KANT: {ok, account, importedAt, count, report, current, model} (alle trades udelades ved ?summary=1; current/model = null, når konti eller modellens handler ikke kan læses) */
export async function GET(req: NextRequest) {
  const g = await gate();
  if ("res" in g) return g.res;
  try {
    return await respond(g.me.uid, await getPersonal(g.me.uid), req.nextUrl.searchParams.get("summary") === "1");
  } catch {
    return fail("Kunne ikke hente dine handler", 500);
  }
}

/** Kontoindstillinger: body {account: {size, phase, dailyLossPct, maxLossPct} | null}. Svar som GET. */
export async function PUT(req: NextRequest) {
  const g = await gate();
  if ("res" in g) return g.res;
  let body: { account?: unknown };
  try {
    body = await readJsonCapped<{ account?: unknown }>(req, JSON_MAX_BYTES);
    if (!body || typeof body !== "object") return fail("Ugyldig forespørgsel", 400);
  } catch {
    return fail("Ugyldig forespørgsel", 400);
  }
  const a = sanitizeAccount(body.account === undefined ? undefined : body.account);
  if (!a.ok) return fail(a.error, 400);
  try {
    const cur = await getPersonal(g.me.uid);
    const saved = await savePersonal(g.me.uid, { trades: cur.trades, account: a.account, importedAt: cur.importedAt });
    return await respond(g.me.uid, saved, req.nextUrl.searchParams.get("summary") === "1");
  } catch {
    return fail("Kunne ikke gemme kontoen", 500);
  }
}

/** Slet alle egne handler og kontoindstillinger. Kræver body {confirm: "SLET"}. */
export async function DELETE(req: NextRequest) {
  const g = await gate();
  if ("res" in g) return g.res;
  let confirm: unknown = null;
  try {
    confirm = (await readJsonCapped<{ confirm?: unknown }>(req, JSON_MAX_BYTES))?.confirm;
  } catch {
    confirm = null;
  }
  if (confirm !== "SLET") return fail('Bekræft med {"confirm": "SLET"}', 400);
  try {
    return NextResponse.json({ ok: true, deleted: await deletePersonal(g.me.uid) }, { headers: NO_STORE });
  } catch {
    return fail("Kunne ikke slette", 500);
  }
}

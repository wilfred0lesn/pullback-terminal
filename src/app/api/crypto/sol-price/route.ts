import { NextResponse, type NextRequest } from "next/server";
import { getJson, NO_STORE, ownerOnly, sleep } from "@/lib/crypto/tax-server";

// SOL i USD pr. 5 minutter fra Coinbases åbne kurser. Kun til at sætte kroner på handler, der ikke er mod USDC/USDT.
const CB = "https://api.exchange.coinbase.com/products/SOL-USD/candles";
const MAX_DAYS = 4;
const past = new Map<string, [number, number][]>();

async function day(d: string): Promise<[number, number][]> {
  const hit = past.get(d);
  if (hit) return hit;
  const start = Date.parse(`${d}T00:00:00Z`);
  const url = `${CB}?granularity=300&start=${new Date(start).toISOString()}&end=${new Date(start + 86400000 - 300000).toISOString()}`;
  let rows: unknown = null;
  for (let i = 0; i < 3 && rows === null; i++) {
    try {
      rows = await getJson(url, { headers: { Accept: "application/json", "User-Agent": "terminal-tax/1" } }, 10000, 200_000);
    } catch {
      await sleep(600 * (i + 1));
    }
  }
  if (!Array.isArray(rows)) throw new Error("ingen kurser");
  const out = rows
    .filter((r): r is number[] => Array.isArray(r) && r.length >= 5 && r.every((x) => typeof x === "number" && Number.isFinite(x)) && r[4] > 0)
    .map((r) => [r[0], r[4]] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  // Kun hele, afsluttede dage gemmes
  if (start + 86400000 < Date.now() - 3600000 && out.length) {
    past.set(d, out);
    while (past.size > 400) past.delete(past.keys().next().value as string);
  }
  return out;
}

/** ?days=2026-12-01,2026-12-02 (UTC-dage, højst 4): { dag: [[unix sek, lukkekurs], …] }. Kun ejeren. */
export async function GET(req: NextRequest) {
  const deny = await ownerOnly();
  if (deny) return deny;
  const days = [...new Set((req.nextUrl.searchParams.get("days") ?? "").split(","))];
  const today = new Date().toISOString().slice(0, 10);
  if (!days.length || days.length > MAX_DAYS || days.some((d) => !/^20\d\d-\d\d-\d\d$/.test(d) || Number.isNaN(Date.parse(d)) || d < "2020-04-10" || d > today)) {
    return NextResponse.json({ ok: false, error: "Ugyldige dage" }, { status: 400, headers: NO_STORE });
  }
  const prices: Record<string, [number, number][]> = {};
  try {
    for (const d of days) prices[d] = await day(d);
  } catch {
    return NextResponse.json({ ok: false, error: "Kurserne kunne ikke hentes" }, { status: 502, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, source: "Coinbase SOL-USD", prices }, { headers: NO_STORE });
}

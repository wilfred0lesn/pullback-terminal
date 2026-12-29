import { NextResponse } from "next/server";
import { parseNbRates } from "@/lib/crypto/tax";
import { getJson, NO_STORE, ownerOnly } from "@/lib/crypto/tax-server";

// Danmarks Nationalbanks dagskurser for USD (kr. pr. 100 USD). Ingen CORS, derfor hentes de her.
const NB = "https://www.nationalbanken.dk/api/currencyrates?format=json&lang=da&isoCodes=USD";
const TTL = 6 * 3600000;
let cache: { at: number; rates: [string, number][] } | null = null;

/** USD i kroner pr. bankdag siden 2010, ældste først: [dag, kr. pr. 1 USD]. Kun ejeren. */
export async function GET() {
  const deny = await ownerOnly();
  if (deny) return deny;
  if (!cache || Date.now() - cache.at > TTL) {
    try {
      const rates = parseNbRates(await getJson(NB, { headers: { Accept: "application/json" } }, 15000, 3_000_000));
      if (rates.length > 100) cache = { at: Date.now(), rates };
    } catch {
      // svarer ikke: brug den gamle cache, hvis der er en
    }
  }
  if (!cache) return NextResponse.json({ ok: false, error: "The Danish central bank is not answering. Try again shortly." }, { status: 502, headers: NO_STORE });
  return NextResponse.json({ ok: true, source: "Danmarks Nationalbank", asOf: cache.at, rates: cache.rates }, { headers: NO_STORE });
}

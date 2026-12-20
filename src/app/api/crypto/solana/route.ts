import { NextResponse, type NextRequest } from "next/server";
import { isSolAddress, type Chain } from "@/lib/crypto/tax";
import { parseSolanaTx, unread, type SolTx } from "@/lib/crypto/tax-solana";
import { getJson, NO_STORE, ownerOnly, sleep, Upstream } from "@/lib/crypto/tax-server";

// Én side af en wallets Solana-historik, nyeste først, læst som skattehændelser.
// Fast offentligt RPC (browseren får 403 der). Kun offentlige adresser; ingen adresse fra brugeren bruges som URL.
const RPC = "https://api.mainnet-beta.solana.com";
const PAGE = 15;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = (await getJson(RPC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 12000)) as { result?: T; error?: { code?: number } };
      if (r.error) throw new Upstream(r.error.code === 429 ? 429 : 502);
      return r.result as T;
    } catch (e) {
      if (i >= 3) throw e;
      await sleep(e instanceof Upstream && e.status === 429 ? 2500 * (i + 1) : 800 * (i + 1));
    }
  }
}

interface Sig {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
  transactionIndex?: number;
}

/** GET ?address=…&before=…&until=… → { entries, next (fortsæt med before=next, null = færdig), top (nyeste signatur på siden) } */
export async function GET(req: NextRequest) {
  const deny = await ownerOnly();
  if (deny) return deny;
  const q = req.nextUrl.searchParams;
  const address = q.get("address") ?? "";
  const before = q.get("before");
  const until = q.get("until");
  if (!isSolAddress(address) || (before && !SIG.test(before)) || (until && !SIG.test(until))) {
    return NextResponse.json({ ok: false, error: "Ugyldig adresse" }, { status: 400, headers: NO_STORE });
  }
  try {
    const sigs = await rpc<Sig[]>("getSignaturesForAddress", [address, { limit: PAGE, commitment: "finalized", ...(before ? { before } : {}), ...(until ? { until } : {}) }]);
    if (!Array.isArray(sigs)) throw new Upstream(502);
    const entries: Chain[] = [];
    // Én ad gangen med pause: det offentlige RPC giver 429 ved små byger af samme metode
    for (const [i, s] of sigs.entries()) {
      if (i) await sleep(250);
      const tx = await rpc<SolTx | null>("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
      const ord = s.slot * 10000 + (typeof s.transactionIndex === "number" ? Math.min(9999, s.transactionIndex) : PAGE - i);
      const t = (s.blockTime ?? 0) * 1000;
      const e = tx ? parseSolanaTx(s.signature, tx, address, t, ord) : unread(s.signature, address, t, ord);
      if (e && e.t > 0) entries.push(e);
    }
    return NextResponse.json(
      { ok: true, entries, top: sigs[0]?.signature ?? null, next: sigs.length === PAGE ? sigs[sigs.length - 1].signature : null },
      { headers: NO_STORE },
    );
  } catch (e) {
    const busy = e instanceof Upstream && e.status === 429;
    return NextResponse.json({ ok: false, error: busy ? "Solana-netværket beder os vente. Prøv igen om et minut." : "Solana svarer ikke lige nu" }, { status: busy ? 429 : 502, headers: { ...NO_STORE, ...(busy ? { "Retry-After": "30" } : {}) } });
  }
}

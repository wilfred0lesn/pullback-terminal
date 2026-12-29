import { NextResponse, type NextRequest } from "next/server";
import { isSolAddress, type Chain } from "@/lib/crypto/tax";
import { parseSolanaTx, unread, type SolTx } from "@/lib/crypto/tax-solana";
import { NO_STORE, ownerOnly, sleep, solRpc, Upstream } from "@/lib/crypto/tax-server";

// Én side af en wallets Solana-historik, nyeste først, læst som skattehændelser.
// Kun offentlige adresser; ingen adresse fra brugeren bruges som URL.
const PAGE = 15;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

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
    return NextResponse.json({ ok: false, error: "Invalid address" }, { status: 400, headers: NO_STORE });
  }
  try {
    const sigs = await solRpc<Sig[]>("getSignaturesForAddress", [address, { limit: PAGE, commitment: "finalized", ...(before ? { before } : {}), ...(until ? { until } : {}) }]);
    if (!Array.isArray(sigs)) throw new Upstream(502);
    const entries: Chain[] = [];
    // Én ad gangen med pause: det offentlige RPC giver 429 ved små byger af samme metode
    for (const [i, s] of sigs.entries()) {
      if (i) await sleep(250);
      const tx = await solRpc<SolTx | null>("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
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
    return NextResponse.json({ ok: false, error: busy ? "The Solana network asks us to wait. Try again in a minute." : "Solana is not answering right now" }, { status: busy ? 429 : 502, headers: { ...NO_STORE, ...(busy ? { "Retry-After": "30" } : {}) } });
  }
}

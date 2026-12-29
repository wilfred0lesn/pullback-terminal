import { NextResponse, type NextRequest } from "next/server";
import { walletBalance, type TokenAccount } from "@/lib/crypto/balance";
import { isSolAddress } from "@/lib/crypto/tax";
import { NO_STORE, ownerOnly, solRpc, Upstream } from "@/lib/crypto/tax-server";

const PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

/** GET ?address=… → { sol, tokens }. Kun ejeren, kun offentlige adresser. */
export async function GET(req: NextRequest) {
  const deny = await ownerOnly();
  if (deny) return deny;
  const address = req.nextUrl.searchParams.get("address") ?? "";
  if (!isSolAddress(address)) return NextResponse.json({ ok: false, error: "Invalid address" }, { status: 400, headers: NO_STORE });
  try {
    const opt = { encoding: "jsonParsed", commitment: "confirmed" };
    const [bal, ...accounts] = await Promise.all([
      solRpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }]),
      ...PROGRAMS.map((programId) => solRpc<{ value: TokenAccount[] }>("getTokenAccountsByOwner", [address, { programId }, opt])),
    ]);
    return NextResponse.json({ ok: true, ...walletBalance(bal.value, accounts.flatMap((a) => a.value)) }, { headers: NO_STORE });
  } catch (e) {
    const busy = e instanceof Upstream && e.status === 429;
    return NextResponse.json({ ok: false, error: busy ? "The Solana network asks us to wait. Try again in a minute." : "Solana is not answering right now" }, { status: busy ? 429 : 502, headers: { ...NO_STORE, ...(busy ? { "Retry-After": "30" } : {}) } });
  }
}

// CRYPTO · skattelog: læs én Solana-transaktion set fra én wallet. Ren logik.
// Alt udledes af saldi før og efter, så det virker uanset hvilken børs eller router handlen gik igennem.
import { USDC, USDT, type Chain, type Leg } from "./tax";

export const WSOL = "So11111111111111111111111111111111111111112";
/** Små SOL-beløb ud ved siden af et bytte er drikkepenge til netværket eller depositum */
const TIP = 0.02;
/** Under dette er "token ind, SOL ud" for tvetydigt til at kalde et køb */
const MIN_BUY = 0.003;

interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}
export interface SolTx {
  blockTime?: number | null;
  slot: number;
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBalance[] | null; postTokenBalances?: TokenBalance[] | null } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } };
}

export const asset = (mint: string) => (mint === USDC ? "USDC" : mint === USDT ? "USDT" : mint);

/** Findes, men kunne ikke læses: skal stå i loggen, så den ikke forsvinder i stilhed */
export function unread(sig: string, addr: string, t: number, ord = 0): Chain {
  return { id: `sol:${sig}:${addr}`, t, ord, addr, ref: sig, src: "sol", kind: "other", out: [], in: [], fees: [], note: "The transaction could not be read. Look it up yourself" };
}

/**
 * Én transaktion som hændelse for `addr`. null: den ændrede ikke noget i walletten.
 * `time` (ms) bruges, hvis transaktionen selv mangler tid; `ord` holder rækkefølgen inden for samme sekund.
 */
export function parseSolanaTx(sig: string, tx: SolTx, addr: string, time: number, ord = 0): Chain | null {
  const meta = tx?.meta;
  const keys = tx?.transaction?.message?.accountKeys;
  const t = tx?.blockTime ? tx.blockTime * 1000 : time;
  if (!meta || !Array.isArray(keys)) return unread(sig, addr, t, ord);
  const me = keys.findIndex((k) => k.pubkey === addr);
  const paid = me === 0 ? meta.fee : 0;
  const base = { id: `sol:${sig}:${addr}`, t, ord, addr, ref: sig, src: "sol" as const };
  const fees: Leg[] = paid ? [{ a: "SOL", q: paid / 1e9 }] : [];
  if (meta.err) return paid ? { ...base, kind: "fee", out: [], in: [], fees, note: "The transaction failed but still cost a fee" } : null;

  // Wallettens egne SOL plus SOL bundet i dens tokenkonti: depositum og indpakket SOL går dermed lige op
  const mine = new Set<number>(me < 0 ? [] : [me]);
  const raw = new Map<string, { n: bigint; d: number }>();
  const read = (list: TokenBalance[] | null | undefined, sign: bigint) => {
    for (const b of list ?? []) {
      if (b.owner !== addr) continue;
      mine.add(b.accountIndex);
      if (b.mint === WSOL) continue;
      const a = asset(b.mint);
      raw.set(a, { n: (raw.get(a)?.n ?? BigInt(0)) + sign * BigInt(b.uiTokenAmount.amount), d: b.uiTokenAmount.decimals });
    }
  };
  read(meta.preTokenBalances, BigInt(-1));
  read(meta.postTokenBalances, BigInt(1));
  let lamports = paid;
  for (const i of mine) lamports += (meta.postBalances[i] ?? 0) - (meta.preBalances[i] ?? 0);
  const sol = lamports / 1e9;

  const out: Leg[] = [];
  const got: Leg[] = [];
  for (const [a, { n, d }] of raw) {
    if (n === BigInt(0)) continue;
    const q = Number(n) / 10 ** d;
    if (q < 0) out.push({ a, q: -q });
    else got.push({ a, q });
  }
  const tokens = out.length + got.length;
  const signed = me >= 0 && keys[me].signer;
  const entry = (kind: Chain["kind"], note?: string): Chain => ({ ...base, kind, out, in: got, fees, ...(note ? { note } : {}) });

  if (tokens && sol < 0 && sol >= -TIP && out.length) fees.push({ a: "SOL", q: -sol });
  else if (tokens && sol < 0 && sol > -MIN_BUY && got.length) {
    out.push({ a: "SOL", q: -sol });
    return entry("other", "Token in and a very small SOL amount out: a buy or a free airdrop. Review it yourself");
  } else if (sol < 0) out.push({ a: "SOL", q: -sol });
  else if (sol > 0) got.push({ a: "SOL", q: sol });

  if (out.length === 1 && got.length === 1) return signed ? entry("swap") : entry("other", "A swap the wallet did not sign itself. Review it yourself");
  if (out.length && got.length) return entry("other", "Several tokens at once, for example liquidity. Review it yourself");
  if (got.length) return entry("in");
  if (out.length) return entry("out");
  return fees.length ? entry("fee") : null;
}

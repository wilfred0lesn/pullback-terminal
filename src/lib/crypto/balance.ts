// CRYPTO · hvad der ligger på en offentlig Solana-adresse lige nu. Ren logik, kun visning.
import { asset, WSOL } from "./tax-solana";

export interface TokenAccount {
  account: { data: { parsed?: { info?: { mint?: string; tokenAmount?: { amount: string; decimals: number } } } } };
}
export interface WalletBalance {
  sol: number;
  /** a = USDC, USDT eller mint-adressen */
  tokens: { a: string; q: number }[];
}

/** Lægger tokenkonti sammen pr. mint. Tomme konti og NFT'er (ét stykke uden decimaler) er ikke med. */
export function walletBalance(lamports: number, accounts: TokenAccount[]): WalletBalance {
  const sum = new Map<string, number>();
  for (const x of accounts) {
    const info = x.account?.data?.parsed?.info;
    const amt = info?.tokenAmount;
    if (!info?.mint || !amt || amt.amount === "0" || (amt.decimals === 0 && amt.amount === "1")) continue;
    const q = Number(amt.amount) / 10 ** amt.decimals;
    if (Number.isFinite(q)) sum.set(info.mint, (sum.get(info.mint) ?? 0) + q);
  }
  const wrapped = sum.get(WSOL) ?? 0;
  sum.delete(WSOL);
  const rank = (a: string) => (a.length > 30 ? 1 : 0);
  return {
    sol: lamports / 1e9 + wrapped,
    tokens: [...sum].map(([m, q]) => ({ a: asset(m), q })).sort((x, y) => rank(x.a) - rank(y.a) || (x.a < y.a ? -1 : 1)),
  };
}

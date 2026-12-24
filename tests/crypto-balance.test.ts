import assert from "node:assert/strict";
import { test } from "node:test";
import { walletBalance } from "../src/lib/crypto/balance";
import { USDC } from "../src/lib/crypto/tax";

const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const acc = (mint: string, amount: string, decimals: number) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals } } } } } });

test("saldo: samme token lægges sammen, tomme konti og NFT'er er ikke med", () => {
  const b = walletBalance(1_500_000_000, [acc(MINT, "2500000", 6), acc(MINT, "500000", 6), acc(USDC, "12340000", 6), acc("a".repeat(44), "0", 6), acc("b".repeat(44), "1", 0)]);
  assert.deepEqual(b, { sol: 1.5, tokens: [{ a: "USDC", q: 12.34 }, { a: MINT, q: 3 }] });
});

test("saldo: indpakket SOL tæller som SOL, og ulæselige konti springes over", () => {
  assert.deepEqual(walletBalance(1e9, [acc("So11111111111111111111111111111111111111112", "250000000", 9), { account: { data: {} } }]), { sol: 1.25, tokens: [] });
});

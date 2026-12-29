"use client";

import { useState } from "react";
import type { WalletBalance } from "@/lib/crypto/balance";
import { symbol } from "@/lib/crypto/tax";
import { Area } from "../timeluck/bits";

interface Provider {
  isPhantom?: boolean;
  connect(): Promise<{ publicKey: { toString(): string } }>;
  disconnect(): Promise<void>;
}
const provider = () => (window as unknown as { phantom?: { solana?: Provider } }).phantom?.solana;

const amount = (q: number) => q.toLocaleString("en-US", { maximumSignificantDigits: 6 });

/** Kun visning: henter wallettens offentlige adresse og saldo. Her findes ingen kode, der kan signere eller flytte penge. */
export function Wallet() {
  const [addr, setAddr] = useState("");
  const [msg, setMsg] = useState("");
  const [bal, setBal] = useState<WalletBalance | null>(null);
  const connect = async () => {
    const p = provider();
    if (!p?.isPhantom) return setMsg("Phantom was not found. It needs Phantom in your browser on the computer. On a phone it only works inside Phantom's own browser.");
    try {
      const a = (await p.connect()).publicKey.toString();
      setAddr(a);
      setBal(null);
      setMsg("");
      const r = await fetch(`/api/crypto/balance?address=${a}`).then((x) => x.json() as Promise<WalletBalance & { ok: boolean; error?: string }>, () => null);
      if (r?.ok) setBal(r);
      else setMsg(r?.error ?? "The balance could not be loaded.");
    } catch {
      setMsg("The connection was refused.");
    }
  };
  return (
    <Area title="Phantom" aside="view only">
      <div className="tools">
        {addr ? (
          <>
            <span className="white">{addr.slice(0, 4)}…{addr.slice(-4)} is connected</span>
            <button type="button" className="btn" onClick={() => { void provider()?.disconnect().catch(() => {}); setAddr(""); setBal(null); }}>Disconnect</button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => void connect()}>Connect Phantom</button>
        )}
      </div>
      {bal && addr && <p className="white">{[{ a: "SOL", q: bal.sol }, ...bal.tokens].map((t) => `${amount(t.q)} ${symbol(t.a)}`).join(", ")}</p>}
      {msg && <p className="note" role="status">{msg}</p>}
      <p className="note">The page can only see your public address and balance. It cannot trade or move money. Never type your seed phrase or private key here or anywhere else in the terminal.</p>
    </Area>
  );
}

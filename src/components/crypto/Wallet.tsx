"use client";

import { useState } from "react";
import type { WalletBalance } from "@/lib/crypto/balance";
import { symbol } from "@/lib/crypto/tax";

interface Provider {
  isPhantom?: boolean;
  connect(): Promise<{ publicKey: { toString(): string } }>;
  disconnect(): Promise<void>;
}
const provider = () => (window as unknown as { phantom?: { solana?: Provider } }).phantom?.solana;

const amount = (q: number) => q.toLocaleString("da-DK", { maximumSignificantDigits: 6 });

/** Kun visning: henter wallettens offentlige adresse og saldo. Her findes ingen kode, der kan signere eller flytte penge. */
export function Wallet() {
  const [addr, setAddr] = useState("");
  const [msg, setMsg] = useState("");
  const [bal, setBal] = useState<WalletBalance | null>(null);
  const connect = async () => {
    const p = provider();
    if (!p?.isPhantom) return setMsg("Phantom blev ikke fundet. Det kræver Phantom i din browser på computeren. På telefonen virker det kun inde i Phantoms egen browser.");
    try {
      const a = (await p.connect()).publicKey.toString();
      setAddr(a);
      setBal(null);
      setMsg("");
      const r = await fetch(`/api/crypto/balance?address=${a}`).then((x) => x.json() as Promise<WalletBalance & { ok: boolean; error?: string }>, () => null);
      if (r?.ok) setBal(r);
      else setMsg(r?.error ?? "Saldoen kunne ikke hentes.");
    } catch {
      setMsg("Forbindelsen blev afvist.");
    }
  };
  return (
    <section className="bl-dom cr-wallet">
      <h2>PHANTOM · KUN VISNING</h2>
      <div className="bl-actions">
        {addr ? (
          <>
            <span className="cr-addr">{addr.slice(0, 4)}…{addr.slice(-4)} er forbundet</span>
            <button type="button" className="btn" onClick={() => { void provider()?.disconnect().catch(() => {}); setAddr(""); setBal(null); }}>AFBRYD</button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => void connect()}>FORBIND PHANTOM</button>
        )}
      </div>
      {bal && addr && <p className="cr-addr">{[{ a: "SOL", q: bal.sol }, ...bal.tokens].map((t) => `${amount(t.q)} ${symbol(t.a)}`).join(" · ")}</p>}
      {msg && <p className="bl-note" role="status">{msg}</p>}
      <p className="bl-note">Siden kan kun se din offentlige adresse og saldo. Den kan ikke handle eller flytte penge. Skriv aldrig din seed phrase eller private nøgle her eller andre steder i terminalen.</p>
    </section>
  );
}

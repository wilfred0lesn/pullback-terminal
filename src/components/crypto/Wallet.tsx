"use client";

import { useState } from "react";

interface Provider {
  isPhantom?: boolean;
  connect(): Promise<{ publicKey: { toString(): string } }>;
  disconnect(): Promise<void>;
}
const provider = () => (window as unknown as { phantom?: { solana?: Provider } }).phantom?.solana;

/** Kun visning: henter wallettens offentlige adresse. Her findes ingen kode, der kan signere eller flytte penge. */
export function Wallet() {
  const [addr, setAddr] = useState("");
  const [msg, setMsg] = useState("");
  const connect = async () => {
    const p = provider();
    if (!p?.isPhantom) return setMsg("Phantom blev ikke fundet. Det kræver Phantom i din browser på computeren. På telefonen virker det kun inde i Phantoms egen browser.");
    try {
      setAddr((await p.connect()).publicKey.toString());
      setMsg("");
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
            <button type="button" className="btn" onClick={() => { void provider()?.disconnect().catch(() => {}); setAddr(""); }}>AFBRYD</button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => void connect()}>FORBIND PHANTOM</button>
        )}
      </div>
      {msg && <p className="bl-note" role="status">{msg}</p>}
      <p className="bl-note">Siden kan kun se din offentlige adresse. Den kan ikke handle eller flytte penge. Skriv aldrig din seed phrase eller private nøgle her eller andre steder i terminalen.</p>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const LI_MSG: Record<string, string> = {
  ukendt: "Ingen bruger er knyttet til den LinkedIn-profil. Log ind med brugernavn, og tilknyt LinkedIn under PROFIL.",
  fejl: "LinkedIn-login blev afbrudt. Prøv igen.",
  findes: "LinkedIn-profilen har allerede en bruger. Log ind her.",
  off: "LinkedIn-login er ikke sat op.",
};

export default function LoginForm({ linkedin, li }: { linkedin: boolean; li: string | null }) {
  const [owner, setOwner] = useState(false);
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(li ? (LI_MSG[li] ?? null) : null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(owner ? { passcode: code } : { username, passcode: code }),
      });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (body?.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      // 503: login er midlertidigt utilgængeligt (serverens tekst vises); 429: for mange forsøg lige nu
      setErr(
        body?.error ??
          (res.status === 503
            ? "Login er midlertidigt utilgængeligt. Prøv igen om lidt."
            : res.status === 429
              ? "For mange forsøg. Vent et øjeblik, og prøv igen."
              : "Adgang nægtet"),
      );
    } catch {
      setErr("Ingen forbindelse");
    }
    setBusy(false);
  };

  const ready = code.length > 0 && (owner || username.trim().length > 0);

  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS TERMINAL</span>
          <span className="m">{owner ? "EJER-LOGIN" : "LOG IND"}</span>
        </div>
        <div className="boot-b">
          <div className="dim">Trend-pullback · CPPI · 20 FX-par · daglig</div>
          <form className="auth-form" onSubmit={submit}>
            {!owner && (
              <input
                id="login-user"
                className="inp"
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                aria-label="Brugernavn"
                placeholder="BRUGERNAVN"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
            <input
              id="login-pass"
              className="inp"
              type="password"
              autoComplete="current-password"
              aria-label="Adgangskode"
              placeholder={owner ? "TERMINALENS ADGANGSKODE" : "ADGANGSKODE"}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button className="btn pri" disabled={busy || !ready}>
              {busy ? "TJEKKER…" : "LOG IND"}
            </button>
          </form>
          {err && <div className="err">{err}</div>}
          {linkedin && !owner && (
            <a className="btn li-btn" href="/api/linkedin/start?mode=login">
              <b>in</b> LOG IND MED LINKEDIN
            </a>
          )}
          <div className="auth-links">
            <span>
              Har du en invitation? <Link href="/register">Opret profil</Link>
            </span>
            <button
              type="button"
              className="linklike"
              onClick={() => {
                setOwner((o) => !o);
                setErr(null);
              }}
            >
              {owner ? "← Bruger-login" : "Ejer-login"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

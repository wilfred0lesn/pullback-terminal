"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyPlates } from "./EmptyPlates";

const LI_MSG: Record<string, string> = {
  ukendt: "No user is linked to that LinkedIn profile. Log in with your username, and link LinkedIn under Profile.",
  fejl: "The LinkedIn login was cancelled. Try again.",
  findes: "The LinkedIn profile already has a user. Log in here.",
  off: "LinkedIn login is not set up.",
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
            ? "Login is temporarily unavailable. Try again shortly."
            : res.status === 429
              ? "Too many attempts. Wait a moment and try again."
              : "Access denied"),
      );
    } catch {
      setErr("No connection");
    }
    setBusy(false);
  };

  const ready = code.length > 0 && (owner || username.trim().length > 0);

  return (
    <main className="lg">
      <EmptyPlates />
      <div className="lg-f">
        <p>Pullback Terminal</p>
        <h1>{owner ? "Log in as owner" : "Log in"}</h1>
        <form onSubmit={submit}>
          {!owner && (
            <label>
              Username
              <input id="login-user" className="inp" autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
            </label>
          )}
          <label>
            {owner ? "The terminal's password" : "Password"}
            <input id="login-pass" className="inp" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button className="btn pri" disabled={busy || !ready}>
            {busy ? "Checking…" : "Log in"}
          </button>
        </form>
        <p className="lg-err" role="alert">
          {err}
        </p>
        {linkedin && !owner && (
          <a className="btn li-btn" href="/api/linkedin/start?mode=login">
            <b>in</b> Log in with LinkedIn
          </a>
        )}
        <p className="lg-links">
          <span>
            Do you have an invitation? <Link href="/register">Create profile</Link>
          </span>
          <button
            type="button"
            onClick={() => {
              setOwner((o) => !o);
              setErr(null);
            }}
          >
            {owner ? "Log in as user" : "Log in as owner"}
          </button>
        </p>
      </div>
    </main>
  );
}

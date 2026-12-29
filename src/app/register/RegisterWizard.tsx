"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar, AvatarPicker } from "@/components/avatar";
import { parseMoney } from "@/components/calc/parse";
import { StepNumber } from "@/components/drawing";
import { AccountDrawing } from "./AccountDrawing";

interface PhaseOpt {
  id: string;
  short: string;
  targetPct: number;
}

const STEPS = ["Invitation", "Profile", "FTMO account", "Confirm"] as const;
const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;
const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const sizeLabel = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));
const parse = parseMoney;

const PHASE_HELP: Record<string, string> = {
  Challenge: "First step. You need to earn 10% without breaking the rules.",
  Verification: "Second step. You need to earn 5%.",
  Funded: "You have passed and trade FTMO's money. No target.",
};

export default function RegisterWizard(props: { initialInvite: string; linkedin: boolean; li: string | null; sizes: number[]; phases: PhaseOpt[] }) {
  const [step, setStep] = useState(0);
  const head = useRef<HTMLHeadingElement>(null);
  // Trin 1 og 2 sætter selv markøren i et felt. De to sidste begynder ved overskriften, så skiftet også bliver læst op.
  useEffect(() => {
    if (step >= 2) head.current?.focus();
  }, [step]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(props.li === "fejl" ? "LinkedIn was interrupted. You can fill in the fields yourself." : null);

  const [invite, setInvite] = useState(props.initialInvite);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [fromLi, setFromLi] = useState(false);

  const [size, setSize] = useState(100000);
  const [customStr, setCustomStr] = useState("");
  const [phase, setPhase] = useState("Challenge");
  const [accType, setAccType] = useState("Swing");
  const [balStr, setBalStr] = useState("");

  const acctSize = customStr.trim() ? parse(customStr) : size;
  const balance = balStr.trim() ? parse(balStr) : acctSize;
  const validSize = Number.isFinite(acctSize) && acctSize >= 1000 && acctSize <= 2_000_000;
  const floor = acctSize * 0.9;
  const validBal = validSize && Number.isFinite(balance) && balance > floor && balance <= acctSize * 2;
  const ph = props.phases.find((p) => p.id === phase) ?? props.phases[0];
  const uname = username.trim().toLowerCase();

  // Tilbage fra LinkedIn: hent navn og billede, og spring invitationstrinnet over, hvis koden stadig er gyldig
  useEffect(() => {
    if (props.li !== "ok") return;
    let off = false;
    void (async () => {
      try {
        const res = await fetch("/api/linkedin/pending");
        const body = (await res.json()) as { pending: { name: string; avatar: string | null } | null };
        if (off || !body.pending) return;
        setFromLi(true);
        setName((n) => n || body.pending!.name);
        setAvatar((a) => a ?? body.pending!.avatar);
        if (props.initialInvite) setStep(1);
      } catch {
        // uden LinkedIn-data udfylder brugeren selv
      }
    })();
    return () => {
      off = true;
    };
  }, [props.li, props.initialInvite]);

  const checkInvite = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/invite/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: invite }) });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (body?.ok) setStep(1);
      else
        setErr(
          body?.error ??
            (res.status === 503
              ? "Registration is temporarily unavailable. Try again shortly."
              : res.status === 429
                ? "Too many attempts. Wait a moment and try again."
                : "The code could not be used"),
        );
    } catch {
      setErr("No connection");
    }
    setBusy(false);
  };

  const profileErr = !name.trim()
    ? "Enter your name"
    : !USERNAME_RE.test(uname)
      ? "Username: 3–24 characters, only a–z, 0–9, full stop, hyphen and underscore"
      : password.length < 10
        ? "The password must be at least 10 characters"
        : password.toLowerCase().includes(uname)
          ? "The password must not contain your username"
          : null;

  const next = () => {
    setErr(null);
    if (step === 0) return void checkInvite();
    if (step === 1 && profileErr) return setErr(profileErr);
    if (step === 2 && !validSize) return setErr("Choose an account size between $1,000 and $2,000,000");
    if (step === 2 && !validBal) return setErr(`The balance must be above ${usd(floor)} (the max loss floor)`);
    setStep((s) => Math.min(3, s + 1));
  };

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invite, name: name.trim(), username: uname, password, avatar, acctSize, phase, accType, balance }),
      });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (body?.ok) {
        // Fuld sideindlæsning, så terminalen starter med den nye session
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/");
        return;
      }
      setErr(
        body?.error ??
          (res.status === 503
            ? "Registration is temporarily unavailable. Try again shortly."
            : res.status === 429
              ? "Too many attempts. Wait a moment and try again."
              : "The profile could not be created"),
      );
    } catch {
      setErr("No connection");
    }
    setBusy(false);
  };

  return (
    <div className="sheet sheet-lang rg">
      <header className="hr">
        <div className="hr-t">
          <h1>Create profile</h1>
          <p>Pullback Terminal</p>
        </div>
      </header>
      <main className="rg-m">
        <ol className="rg-steps" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : undefined} aria-current={i === step ? "step" : undefined}>
              <StepNumber n={i + 1} full={i === step}>{i < step ? "✓" : i + 1}</StepNumber>
              {s}
            </li>
          ))}
        </ol>
        <form
          className="rg-f"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 3) void submit();
            else next();
          }}
        >
          {step === 0 && (
            <>
              <h2 className="rg-h">Welcome</h2>
              <p className="dim">The terminal is private. Enter the invitation code you were given to create your own profile with your own FTMO account.</p>
              <label className="rg-l">
                Invitation code
                <input id="reg-invite" className="inp" autoFocus autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX" value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} />
              </label>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="rg-h">Your profile</h2>
              {props.linkedin && !fromLi && (
                <a className="btn li-btn" href={`/api/linkedin/start?mode=register&invite=${encodeURIComponent(invite)}`}>
                  <b>in</b> Get name and picture from LinkedIn
                </a>
              )}
              {fromLi && <div className="note">✓ Name and picture are loaded from LinkedIn. You can also log in with LinkedIn from now on.</div>}
              <AvatarPicker name={name} value={avatar} onChange={setAvatar} />
              <label className="rg-l">
                Name
                <input id="reg-name" className="inp" autoFocus autoComplete="name" maxLength={40} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="rg-l">
                Username (for login)
                <input id="reg-user" className="inp" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={24} placeholder="e.g. anders.j" value={username} onChange={(e) => setUsername(e.target.value)} />
              </label>
              <label className="rg-l">
                Password (at least 10 characters)
                <input id="reg-pass" className="inp" type="password" autoComplete="new-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h2 ref={head} tabIndex={-1} className="rg-h">Your FTMO account</h2>
              <p className="dim">The terminal calculates lots and risk from your account. Everything can be changed later, and you can add more accounts.</p>
              <div className="rg-l">
                Account size
                <div className="pick rg-pick" role="group" aria-label="Account size">
                  {props.sizes.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={!customStr.trim() && size === n ? "on" : undefined}
                      aria-pressed={!customStr.trim() && size === n}
                      onClick={() => {
                        setSize(n);
                        setCustomStr("");
                      }}
                    >
                      ${sizeLabel(n)}
                    </button>
                  ))}
                  <input id="reg-size" className="inp" style={{ width: 120 }} inputMode="decimal" placeholder="other amount" aria-label="Other amount in dollars" value={customStr} onChange={(e) => setCustomStr(e.target.value)} />
                </div>
              </div>
              <div className="rg-l">
                Which phase are you in?
                <div className="pick col" role="group" aria-label="Phase">
                  {props.phases.map((p) => (
                    <button key={p.id} type="button" className={phase === p.id ? "on" : undefined} aria-pressed={phase === p.id} onClick={() => setPhase(p.id)}>
                      {p.id} {p.short !== p.id && <small>{p.short}</small>}
                      <span className="rg-help">{PHASE_HELP[p.id] ?? ""}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="rg-l">
                Account type at FTMO
                <div className="pick rg-pick" role="group" aria-label="Account type">
                  {[
                    ["Swing", "may hold over weekends and news"],
                    ["Normal", "standard account"],
                  ].map(([x, h]) => (
                    <button key={x} type="button" className={accType === x ? "on" : undefined} aria-pressed={accType === x} onClick={() => setAccType(x)}>
                      {x} <small>{h}</small>
                    </button>
                  ))}
                </div>
              </div>
              <label className="rg-l">
                Balance right now (empty = new account of {validSize ? usd(acctSize) : "…"})
                <input id="reg-bal" className="inp" inputMode="decimal" placeholder={validSize ? String(acctSize) : ""} value={balStr} onChange={(e) => setBalStr(e.target.value)} />
              </label>
            </>
          )}

          {step === 3 && (
            <>
              <h2 ref={head} tabIndex={-1} className="rg-h">Does this look right?</h2>
              <div className="rg-sum">
                <Avatar name={name} src={avatar} size={56} />
                <div>
                  <div className="white b">{name.trim()}</div>
                  <div className="dim">@{uname}{fromLi ? ", LinkedIn linked" : ""}</div>
                </div>
              </div>
              <dl className="kv">
                <dt>Account</dt>
                <dd>FTMO {sizeLabel(acctSize)}, {accType}</dd>
                <dt>Phase</dt>
                <dd>{ph.id}{ph.targetPct > 0 ? `, target +${ph.targetPct}% (${usd(acctSize * (1 + ph.targetPct / 100))})` : ", no target"}</dd>
                <dt>Balance</dt>
                <dd>{usd(balance)}</dd>
                <dt>Max loss floor</dt>
                <dd>{usd(floor)}</dd>
              </dl>
              <p className="note">The terminal shows signals and suggests lots. It does not trade for you and has no access to your FTMO account.</p>
            </>
          )}

          {err && <div className="err" role="alert">{err}</div>}
          <div className="rg-nav">
            {step > 0 ? (
              <button type="button" className="btn" disabled={busy} onClick={() => { setErr(null); setStep((s) => s - 1); }}>
                ← Back
              </button>
            ) : (
              <Link className="linklike" href="/login">Already have a profile? Log in</Link>
            )}
            <button className="btn pri" disabled={busy || (step === 0 && invite.trim().length < 8)}>
              {busy ? "Wait…" : step === 3 ? "Create profile" : "Continue →"}
            </button>
          </div>
        </form>
        <aside className="rg-side" aria-label="Your account as a drawing">
          {step >= 2 && validBal ? (
            <AccountDrawing size={acctSize} balance={balance} floor={floor} target={ph.targetPct > 0 ? acctSize * (1 + ph.targetPct / 100) : null} />
          ) : (
            <p className="note">{step >= 2 ? "The account is drawn here when size and balance fit together." : "The account is drawn here in step 3."}</p>
          )}
        </aside>
      </main>
      <div className="boot-tb" aria-hidden>
        <span>Pullback Terminal</span>
        <span>Step {step + 1} of {STEPS.length}</span>
      </div>
    </div>
  );
}

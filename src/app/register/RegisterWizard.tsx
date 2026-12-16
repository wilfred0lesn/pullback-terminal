"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, AvatarPicker } from "@/components/avatar";

interface PhaseOpt {
  id: string;
  short: string;
  targetPct: number;
}

const STEPS = ["INVITATION", "PROFIL", "FTMO-KONTO", "BEKRÆFT"] as const;
const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;
const usd = (n: number) => "$" + Math.round(n).toLocaleString("da-DK");
const sizeLabel = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));
const parse = (s: string) => Number(s.replace(/\s|\$/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));

const PHASE_HELP: Record<string, string> = {
  Challenge: "Første trin. Du skal tjene 10 % uden at bryde reglerne.",
  Verification: "Andet trin. Du skal tjene 5 %.",
  Funded: "Du har bestået og handler FTMO's penge. Intet target.",
};

export default function RegisterWizard(props: { initialInvite: string; linkedin: boolean; li: string | null; sizes: number[]; phases: PhaseOpt[] }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(props.li === "fejl" ? "LinkedIn blev afbrudt. Du kan udfylde felterne selv." : null);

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
              ? "Registrering er midlertidigt utilgængelig. Prøv igen om lidt."
              : res.status === 429
                ? "For mange forsøg. Vent et øjeblik, og prøv igen."
                : "Koden kunne ikke bruges"),
        );
    } catch {
      setErr("Ingen forbindelse");
    }
    setBusy(false);
  };

  const profileErr = !name.trim()
    ? "Skriv dit navn"
    : !USERNAME_RE.test(uname)
      ? "Brugernavn: 3–24 tegn, kun a–z, 0–9, punktum, bindestreg og understreg"
      : password.length < 10
        ? "Adgangskoden skal være på mindst 10 tegn"
        : password.toLowerCase().includes(uname)
          ? "Adgangskoden må ikke indeholde dit brugernavn"
          : null;

  const next = () => {
    setErr(null);
    if (step === 0) return void checkInvite();
    if (step === 1 && profileErr) return setErr(profileErr);
    if (step === 2 && !validSize) return setErr("Vælg en kontostørrelse mellem $1.000 og $2.000.000");
    if (step === 2 && !validBal) return setErr(`Balancen skal være over ${usd(floor)} (max loss-gulvet)`);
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
            ? "Registrering er midlertidigt utilgængelig. Prøv igen om lidt."
            : res.status === 429
              ? "For mange forsøg. Vent et øjeblik, og prøv igen."
              : "Profilen kunne ikke oprettes"),
      );
    } catch {
      setErr("Ingen forbindelse");
    }
    setBusy(false);
  };

  return (
    <div className="boot">
      <div className="boot-box reg">
        <div className="panel-h">
          <span className="t">FTMO-QS TERMINAL</span>
          <span className="m">OPRET PROFIL</span>
        </div>
        <ol className="steps" aria-label="Trin">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : i < step ? "done" : undefined} aria-current={i === step ? "step" : undefined}>
              <b>{i < step ? "✓" : i + 1}</b>
              {s}
            </li>
          ))}
        </ol>
        <form
          className="boot-b"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 3) void submit();
            else next();
          }}
        >
          {step === 0 && (
            <>
              <h1 className="reg-h">Velkommen</h1>
              <p className="dim">Terminalen er privat. Indtast den invitationskode, du har fået, for at oprette din egen profil med din egen FTMO-konto.</p>
              <label className="reg-f">
                INVITATIONSKODE
                <input id="reg-invite" className="inp big-inp" autoFocus autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX" value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} />
              </label>
            </>
          )}

          {step === 1 && (
            <>
              <h1 className="reg-h">Din profil</h1>
              {props.linkedin && !fromLi && (
                <a className="btn li-btn" href={`/api/linkedin/start?mode=register&invite=${encodeURIComponent(invite)}`}>
                  <b>in</b> HENT NAVN OG BILLEDE FRA LINKEDIN
                </a>
              )}
              {fromLi && <div className="note ok-note">✓ Navn og billede er hentet fra LinkedIn. Du kan også logge ind med LinkedIn fremover.</div>}
              <AvatarPicker name={name} value={avatar} onChange={setAvatar} />
              <label className="reg-f">
                NAVN
                <input id="reg-name" className="inp" autoFocus autoComplete="name" maxLength={40} placeholder="Dit navn" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="reg-f">
                BRUGERNAVN (til login)
                <input id="reg-user" className="inp" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={24} placeholder="fx anders.j" value={username} onChange={(e) => setUsername(e.target.value)} />
              </label>
              <label className="reg-f">
                ADGANGSKODE (mindst 10 tegn)
                <input id="reg-pass" className="inp" type="password" autoComplete="new-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h1 className="reg-h">Din FTMO-konto</h1>
              <p className="dim">Terminalen regner lots og risiko ud fra din konto. Alt kan ændres senere, og du kan tilføje flere konti.</p>
              <div className="reg-f">
                KONTOSTØRRELSE
                <div className="pick" role="group" aria-label="Kontostørrelse">
                  {props.sizes.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={!customStr.trim() && size === n ? "on" : undefined}
                      onClick={() => {
                        setSize(n);
                        setCustomStr("");
                      }}
                    >
                      ${sizeLabel(n)}
                    </button>
                  ))}
                  <input id="reg-size" className="inp" style={{ width: 120 }} inputMode="decimal" placeholder="andet beløb" aria-label="Andet beløb i dollar" value={customStr} onChange={(e) => setCustomStr(e.target.value)} />
                </div>
              </div>
              <div className="reg-f">
                HVOR ER DU I FORLØBET?
                <div className="pick col" role="group" aria-label="Fase">
                  {props.phases.map((p) => (
                    <button key={p.id} type="button" className={phase === p.id ? "on" : undefined} onClick={() => setPhase(p.id)}>
                      {p.id} <small>{p.short}</small>
                      <span className="pick-help">{PHASE_HELP[p.id] ?? ""}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="reg-f">
                KONTOTYPE HOS FTMO
                <div className="pick" role="group" aria-label="Kontotype">
                  {[
                    ["Swing", "må holde over weekend og nyheder"],
                    ["Normal", "standardkonto"],
                  ].map(([x, h]) => (
                    <button key={x} type="button" className={accType === x ? "on" : undefined} onClick={() => setAccType(x)}>
                      {x} <small>{h}</small>
                    </button>
                  ))}
                </div>
              </div>
              <label className="reg-f">
                BALANCE LIGE NU (tom = ny konto på {validSize ? usd(acctSize) : "…"})
                <input id="reg-bal" className="inp" inputMode="decimal" placeholder={validSize ? String(acctSize) : ""} value={balStr} onChange={(e) => setBalStr(e.target.value)} />
              </label>
            </>
          )}

          {step === 3 && (
            <>
              <h1 className="reg-h">Ser det rigtigt ud?</h1>
              <div className="reg-sum">
                <Avatar name={name} src={avatar} size={56} />
                <div>
                  <div className="white b">{name.trim()}</div>
                  <div className="dim">@{uname}{fromLi ? " · LinkedIn tilknyttet" : ""}</div>
                </div>
              </div>
              <dl className="kv reg-kv">
                <dt>KONTO</dt>
                <dd>FTMO {sizeLabel(acctSize)} · {accType}</dd>
                <dt>FASE</dt>
                <dd>{ph.id}{ph.targetPct > 0 ? ` · target +${ph.targetPct} % (${usd(acctSize * (1 + ph.targetPct / 100))})` : " · intet target"}</dd>
                <dt>BALANCE</dt>
                <dd>{usd(balance)}</dd>
                <dt>MAX LOSS-GULV</dt>
                <dd>{usd(floor)}</dd>
              </dl>
              <p className="note">Terminalen viser signaler og foreslår lots. Den handler ikke for dig og har ikke adgang til din FTMO-konto.</p>
            </>
          )}

          {err && <div className="err" role="alert">{err}</div>}
          <div className="reg-nav">
            {step > 0 ? (
              <button type="button" className="btn" disabled={busy} onClick={() => { setErr(null); setStep((s) => s - 1); }}>
                ← TILBAGE
              </button>
            ) : (
              <Link className="linklike" href="/login">Har du allerede en profil? Log ind</Link>
            )}
            <button className="btn pri" disabled={busy || (step === 0 && invite.trim().length < 8)}>
              {busy ? "VENT…" : step === 3 ? "OPRET PROFIL" : "FORTSÆT →"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

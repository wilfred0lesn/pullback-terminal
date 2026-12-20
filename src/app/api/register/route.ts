import { NextResponse, type NextRequest } from "next/server";
import { readJsonCapped } from "@/lib/readJson";
import { authConfigured, createSessionToken, hashPassword, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { newAccountSettings, PHASES, type Phase } from "@/lib/config";
import { LI_PENDING_COOKIE } from "@/lib/linkedin";
import { repo } from "@/lib/repo";
import { DbError } from "@/lib/store";
import { loginFailed, loginGate, loginSucceeded } from "@/lib/loginGate";
import { clientIp } from "@/lib/loginGuard";
import { AVATAR_MAX, cleanAvatar, cleanDisplayName, cleanUsername, consumeInvite, createUser, deletePending, deleteUser, getPending, inviteValid, USERNAME_RE, usernameTaken } from "@/lib/users";

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Opret profil + første FTMO-konto med en invitationskode, og log brugeren ind. */
export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production" && !authConfigured()) return bad("Registrering er ikke sat op", 503);
  const ip = clientIp(req.headers);
  let b: Record<string, unknown>;
  try {
    // Avataren må fylde op til AVATAR_MAX tegn; resten af felterne er små
    b = await readJsonCapped<Record<string, unknown>>(req, AVATAR_MAX + 16_384);
    if (!b || typeof b !== "object" || Array.isArray(b)) return bad("Ugyldig forespørgsel");
  } catch {
    return bad("Ugyldig forespørgsel");
  }
  // Samme IP-spærring som login; kan den ikke læses, afvises forsøget (fail closed)
  const gate = await loginGate({ kind: "ip", ip });
  if (!gate.ok) return bad(gate.error, gate.status);

  const invite = typeof b.invite === "string" ? b.invite.slice(0, 40) : "";
  if (invite.length < 8 || !(await inviteValid(invite))) {
    await loginFailed({ kind: "ip", ip });
    return bad("Invitationskoden er forkert, brugt eller udløbet");
  }
  // Koden er gyldig: herefter er det formularfejl, ikke gætteri, så forsøget tæller ikke mod spærringen
  await loginSucceeded(gate.ids);

  // Profil
  const name = cleanDisplayName(b.name);
  const username = cleanUsername(b.username);
  const password = typeof b.password === "string" ? b.password : "";
  if (!name) return bad("Skriv dit navn");
  if (!USERNAME_RE.test(username)) return bad("Brugernavn: 3–24 tegn, kun a–z, 0–9, punktum, bindestreg og understreg");
  if (password.length < 10 || password.length > 200) return bad("Adgangskoden skal være på mindst 10 tegn");
  if (password.toLowerCase().includes(username)) return bad("Adgangskoden må ikke indeholde dit brugernavn");
  let avatar: string | null;
  try {
    avatar = cleanAvatar(b.avatar);
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Ugyldigt billede");
  }

  // Konto
  const acctSize = b.acctSize;
  const phase = b.phase;
  const balance = b.balance;
  if (!fin(acctSize) || acctSize < 1000 || acctSize > 2_000_000) return bad("Ugyldig kontostørrelse");
  if (typeof phase !== "string" || !PHASES.some((p) => p.id === phase)) return bad("Ugyldig fase");
  if (!fin(balance) || balance <= acctSize * 0.9 || balance > acctSize * 2) return bad("Balancen skal ligge over max loss-gulvet (90 % af kontostørrelsen)");
  const accType = b.accType === "Normal" ? "Normal" : "Swing";
  const accountName = cleanDisplayName(b.accountName) || `FTMO ${Math.round(acctSize / 1000)}k`;

  if (await usernameTaken(username)) return bad("Brugernavnet er optaget");

  // LinkedIn-profil hentet tidligere i samme browser (valgfrit)
  const pendingId = req.cookies.get(LI_PENDING_COOKIE)?.value;
  const pending = pendingId && /^[0-9a-f-]{36}$/i.test(pendingId) ? await getPending(pendingId).catch(() => null) : null;

  let user;
  try {
    user = await createUser({ username, name, passHash: await hashPassword(password), avatar, linkedinSub: pending?.sub ?? null });
  } catch (e) {
    // Egne beskeder ("Brugernavnet er optaget") vises; databasefejl logges og vises generisk
    if (e instanceof DbError || !(e instanceof Error)) {
      console.error("register:", e instanceof Error ? e.message : String(e));
      return bad("Kunne ikke oprette bruger", 500);
    }
    return bad(e.message);
  }
  // Invitationen bruges først nu; nåede en anden den i mellemtiden, rulles brugeren tilbage
  if (!(await consumeInvite(invite, user.id))) {
    await deleteUser(user.id).catch(() => {});
    return bad("Invitationskoden er lige blevet brugt af en anden");
  }
  try {
    // Fasens anbefalede loft: 2,2 % (gap-sikret) for Funded, ellers standardloftet for en ny konto
    const settings = newAccountSettings({ acctSize: Math.round(acctSize), phase: phase as Phase, accType, capPct: 0.022, balance: Math.round(balance * 100) / 100 });
    await repo(user.id).createAccount(accountName, settings);
  } catch {
    // Profilen findes; kontoen oprettes automatisk med standardværdier ved første login
  }
  if (pendingId && pending) await deletePending(pendingId).catch(() => {});

  const res = NextResponse.json({ ok: true });
  if (authConfigured()) res.cookies.set(SESSION_COOKIE, await createSessionToken({ role: "user", uid: user.id }), sessionCookieOptions);
  res.cookies.set(LI_PENDING_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

// Adgang: ejeren logger ind med terminalens adgangskode, inviterede brugere med brugernavn + egen adgangskode
// (eller LinkedIn). Begge får en signeret, httpOnly session-cookie (30 dage).
import "server-only";

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ownerVersion, tokenVersion, userSessionValid } from "./sessionRules";
import { userSessionState } from "./sessionVersion";
import { hasDb } from "./store";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = "qs_session";
const MAX_AGE = 60 * 60 * 24 * 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hvem er logget ind. Ejerens data har ingen bruger-id (uid = null). */
export interface Me {
  role: "owner" | "user";
  uid: string | null;
}

export const OWNER: Me = { role: "owner", uid: null };

export function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET mangler eller er for kort");
  return new TextEncoder().encode(s);
}

export function authConfigured(): boolean {
  return Boolean(process.env.SESSION_SECRET && process.env.TERMINAL_PASSCODE);
}

export function checkPasscode(input: string): boolean {
  const want = process.env.TERMINAL_PASSCODE;
  if (!want) return false;
  const a = createHash("sha256").update(input.trim()).digest();
  const b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}

// ── Brugernes egne adgangskoder (scrypt, salt pr. bruger) ──────────────────
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `s1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const parts = (stored ?? "").split("$");
  if (parts.length !== 3 || parts[0] !== "s1") {
    // Brug samme tid, så svartiden ikke afslører, om brugeren findes
    await scrypt(pw, Buffer.alloc(16), 32);
    return false;
  }
  const want = Buffer.from(parts[2], "base64url");
  const got = await scrypt(pw, Buffer.from(parts[1], "base64url"), 32);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Sessionsversionen for en ny session (se sessionRules.ts). Kan den ikke læses, bruges 0. */
async function currentVersion(me: Me): Promise<number> {
  if (me.role === "owner") return ownerVersion(process.env.OWNER_SESSION_VERSION);
  if (!me.uid || !hasDb()) return 0;
  return (await userSessionState(me.uid).catch(() => null))?.sv ?? 0;
}

export async function createSessionToken(me: Me = OWNER): Promise<string> {
  const sv = await currentVersion(me);
  return new SignJWT(me.role === "user" ? { role: "user", uid: me.uid, sv } : { role: "owner", sv })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
}

/** Kun signatur og form (ingen database). Bruges af getSession, der derefter tjekker versionen. */
async function readToken(token: string | undefined): Promise<{ me: Me; sv: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const sv = tokenVersion(payload.sv);
    if (payload.role === "owner") return { me: OWNER, sv };
    if (payload.role === "user" && typeof payload.uid === "string" && UUID_RE.test(payload.uid)) {
      return { me: { role: "user", uid: payload.uid }, sv };
    }
    return null;
  } catch {
    return null;
  }
}

export async function verifySessionToken(token: string | undefined): Promise<Me | null> {
  return (await readToken(token))?.me ?? null;
}

/**
 * Gælder sessionen stadig? Ejeren: versionen skal matche OWNER_SESSION_VERSION. Bruger: brugeren skal
 * findes, og versionen matche databasen (memoiseret 60 s). Kan databasen ikke svare, gælder signaturen.
 */
async function stillValid(t: { me: Me; sv: number }): Promise<boolean> {
  if (t.me.role === "owner") return t.sv === ownerVersion(process.env.OWNER_SESSION_VERSION);
  if (!t.me.uid || !hasDb()) return true;
  return userSessionValid(t.sv, await userSessionState(t.me.uid).catch(() => null));
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
};

/** Den aktuelle session. Uden konfigureret adgangskode (lokal udvikling) er alt åbent som ejer. */
export async function getSession(): Promise<Me | null> {
  if (!authConfigured()) return process.env.NODE_ENV !== "production" ? OWNER : null;
  const jar = await cookies();
  const t = await readToken(jar.get(SESSION_COOKIE)?.value);
  return t && (await stillValid(t)) ? t.me : null;
}

export async function hasSession(): Promise<boolean> {
  return (await getSession()) !== null;
}

export async function requireSession(): Promise<Me> {
  const me = await getSession();
  if (!me) redirect("/login");
  return me;
}

/** Til server actions og API-ruter: kast i stedet for redirect. */
export async function assertSession(): Promise<Me> {
  const me = await getSession();
  if (!me) throw new Error("Ikke logget ind");
  return me;
}

// "Sign in with LinkedIn" (OpenID Connect). Slået fra, indtil LINKEDIN_CLIENT_ID og LINKEDIN_CLIENT_SECRET er sat.
import "server-only";

import { jwtVerify, SignJWT } from "jose";
import { secret } from "./auth";

export const LI_STATE_COOKIE = "qs_li_state";
export const LI_PENDING_COOKIE = "qs_li";
export type LiMode = "login" | "register" | "link";

export function linkedinConfigured(): boolean {
  return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET && process.env.SESSION_SECRET);
}

export const redirectUri = (origin: string) => `${origin}/api/linkedin/callback`;

export async function signState(s: { mode: LiMode; nonce: string; invite?: string }): Promise<string> {
  return new SignJWT(s).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
}

export async function readState(token: string | undefined): Promise<{ mode: LiMode; nonce: string; invite?: string } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const mode = payload.mode;
    if ((mode !== "login" && mode !== "register" && mode !== "link") || typeof payload.nonce !== "string") return null;
    return { mode, nonce: payload.nonce, invite: typeof payload.invite === "string" ? payload.invite : undefined };
  } catch {
    return null;
  }
}

export interface LiProfile {
  sub: string;
  name: string;
  avatar: string | null;
}

/** Hent profilbilledet som lille data-URL. Kun LinkedIns egne billedservere, kun små billeder. */
async function fetchAvatar(url: unknown): Promise<string | null> {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !/(^|\.)licdn\.com$/.test(u.hostname)) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(6000), redirect: "error" });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    // Større billeder skaleres ikke på serveren: så beholder brugeren sit nuværende eller vælger selv et
    if (buf.length === 0 || buf.length > 55_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/** Byt koden fra LinkedIn til brugerens navn og billede. */
export async function exchange(code: string, origin: string): Promise<LiProfile> {
  const tok = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(origin),
      client_id: process.env.LINKEDIN_CLIENT_ID as string,
      client_secret: process.env.LINKEDIN_CLIENT_SECRET as string,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const tj = (await tok.json().catch(() => ({}))) as { access_token?: unknown };
  if (!tok.ok || typeof tj.access_token !== "string") throw new Error("LinkedIn rejected the login");
  const info = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${tj.access_token}` },
    signal: AbortSignal.timeout(8000),
  });
  const ij = (await info.json().catch(() => ({}))) as { sub?: unknown; name?: unknown; picture?: unknown };
  if (!info.ok || typeof ij.sub !== "string" || !ij.sub || ij.sub.length > 100) throw new Error("LinkedIn returned no profile");
  const name = typeof ij.name === "string" ? ij.name : "";
  return { sub: ij.sub, name, avatar: await fetchAvatar(ij.picture) };
}

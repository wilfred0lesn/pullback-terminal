// Login: ét POST til /api/login, og aldrig et nyt forsøg af sig selv: for mange forkerte spærrer hele hjemmets
// internetadresse i et kvarter. Kun cookien returneres; adgangskoden gemmes og logges aldrig.

import { ApiError, isRedirect, networkError, normalizeServer, readCapped, SESSION_COOKIE, validCookie, type Session } from "./client";
import { english } from "./danish";

export interface LoginInput {
  server: string;
  /** Tom = ejeren */
  username?: string;
  passcode: string;
  timeoutMs?: number;
}

/** Serverens egen fejltekst på engelsk, eller originalen tydeligt mærket. Aldrig med adgangskoden i. */
async function serverText(r: Response, passcode: string): Promise<string | null> {
  try {
    const { error } = JSON.parse(await readCapped(r)) as { error?: unknown };
    if (typeof error !== "string") return null;
    const text = error.replace(/[\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, 300);
    if (!text || text.includes(passcode)) return null;
    const en = english(text);
    return en ? (/[.!?]$/.test(en) ? en : `${en}.`) : `Login failed (HTTP ${r.status}). The server said, in its original Danish: "${text}"`;
  } catch {
    return null;
  }
}

export async function login({ server, username, passcode, timeoutMs = 20_000 }: LoginInput): Promise<Session> {
  const origin = normalizeServer(server);
  if (!origin) throw new ApiError("server", "The address is not valid. It must start with https:// (http only works for localhost).");
  let r: Response;
  try {
    r = await fetch(`${origin}/api/login`, {
      method: "POST",
      redirect: "manual", // adgangskoden må aldrig følge med til en anden adresse
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ passcode, ...(username?.trim() ? { username: username.trim() } : {}) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw networkError(e);
  }
  if (isRedirect(r)) throw new ApiError("redirect", "The server redirects to another address. Use the address you see in the browser when the trading terminal is open.");
  if (r.status !== 200) {
    const said = await serverText(r, passcode);
    if (said) throw new ApiError(r.status === 429 ? "rate" : r.status === 401 ? "login" : "server", said);
  } else await r.body?.cancel().catch(() => {});
  if (r.status === 401) throw new ApiError("login", username?.trim() ? "Wrong username or password." : "Wrong password.");
  if (r.status === 429) throw new ApiError("rate", "Too many attempts. Wait 15 minutes before trying again.");
  if (r.status !== 200) throw new ApiError("server", `Login failed (HTTP ${r.status}).`);
  for (const line of r.headers.getSetCookie()) {
    const m = /^\s*([^=;\s]+)=([^;]*)/.exec(line);
    if (m?.[1] === SESSION_COOKIE && validCookie(m[2])) return { server: origin, cookie: m[2] };
  }
  throw new ApiError("server", "The server did not return a login. Is the address correct?");
}

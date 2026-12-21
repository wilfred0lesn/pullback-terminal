// Sessionen i macOS' nøglering via /usr/bin/security.
// Ved skrivning sendes kommandoen på stdin (`security -i`), så cookien aldrig står i en proces' argumenter.

import { spawn } from "node:child_process";
import { ApiError, normalizeServer, validCookie, type Session } from "./client";

export const KEYCHAIN_SERVICE = "pullback-terminal-mcp";
const ACCOUNT = "session";
const SECURITY = "/usr/bin/security";
/** security's afslutningskode, når posten ikke findes (errSecItemNotFound) */
const NOT_FOUND = 44;

function security(args: string[], stdin = ""): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(SECURITY, args, { stdio: ["pipe", "pipe", "ignore"], timeout: 60_000 });
    let out = "";
    p.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    p.stdin.on("error", () => {}); // lukker security før tid, ses det på koden
    p.on("error", () => reject(new ApiError("login", "The Keychain could not be opened. This program only works on macOS.")));
    p.on("close", (code) => resolve({ code: code ?? -1, out }));
    p.stdin.end(stdin);
  });
}

const checkService = (s: string) => {
  if (!/^[A-Za-z0-9-]+$/.test(s)) throw new Error("Invalid Keychain name.");
};

export async function loadSession(service = KEYCHAIN_SERVICE): Promise<Session | null> {
  checkService(service);
  const { code, out } = await security(["find-generic-password", "-s", service, "-a", ACCOUNT, "-w"]);
  if (code === NOT_FOUND) return null;
  if (code !== 0) throw new ApiError("login", "The Keychain could not be read. Unlock the Mac and try again.");
  try {
    const v = JSON.parse(out) as Partial<Session> | null;
    const server = typeof v?.server === "string" ? normalizeServer(v.server) : null;
    return server && validCookie(v?.cookie) ? { server, cookie: v.cookie } : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: Session, service = KEYCHAIN_SERVICE): Promise<void> {
  checkService(service);
  const hex = Buffer.from(JSON.stringify({ server: session.server, cookie: session.cookie })).toString("hex");
  const line = `add-generic-password -U -s ${service} -a ${ACCOUNT} -X ${hex}\n`;
  // security -i læser højst ca. 4096 tegn pr. linje
  if (line.length > 4000) throw new ApiError("login", "The login is too long to be stored.");
  await security(["-i"], line);
  // security -i melder ikke altid fejl i afslutningskoden, så der læses tilbage
  const saved = await loadSession(service);
  if (saved?.cookie !== session.cookie || saved.server !== session.server) throw new ApiError("login", "The login could not be stored in the Keychain.");
}

/** true = slettet, false = der var ikke noget at slette */
export async function deleteSession(service = KEYCHAIN_SERVICE): Promise<boolean> {
  checkService(service);
  const { code } = await security(["delete-generic-password", "-s", service, "-a", ACCOUNT]);
  if (code !== 0 && code !== NOT_FOUND) throw new ApiError("login", "The login could not be deleted from the Keychain.");
  return code === 0;
}

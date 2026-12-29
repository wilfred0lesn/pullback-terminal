// Brugere, invitationer og LinkedIn-forbindelser. Supabase i drift, lokal JSON-fil under udvikling.
import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { localDataPath } from "./localdir";
import { db, DbError, hasDb, must } from "./store";

export interface User {
  id: string;
  username: string;
  name: string;
  /** Lille kvadratisk billede som data-URL (højst ca. 60 kB) */
  avatar: string | null;
  linkedin: boolean;
  created_at: string;
}

interface UserRow {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
  pass_hash: string | null;
  linkedin_sub: string | null;
  created_at: string;
}

export interface Pending {
  sub: string;
  name: string;
  avatar: string | null;
}

const INVITE_DAYS = 14;
const PENDING_MIN = 20;

// ── Validering (bruges af både API og formularer) ──────────────────────────
export const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
export const AVATAR_MAX = 80_000;

export const cleanUsername = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");
export const cleanDisplayName = (v: unknown): string =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f<>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40)
    : "";

/** Kun små billeder som data-URL accepteres — aldrig en adresse, serveren eller browseren skal hente. */
export function cleanAvatar(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  if (v.length > AVATAR_MAX || !AVATAR_RE.test(v)) throw new Error("The picture could not be used. Try another one.");
  return v;
}

const hashCode = (code: string) => createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
const toUser = (r: UserRow): User => ({ id: r.id, username: r.username, name: r.name, avatar: r.avatar, linkedin: Boolean(r.linkedin_sub), created_at: r.created_at });

// ── Lokal fil (kun uden database) ──────────────────────────────────────────
interface LocalInvite {
  code_hash: string;
  expires_at: string;
  used_by: string | null;
  note: string | null;
  created_at: string;
}
interface LocalUsers {
  users: UserRow[];
  invites: LocalInvite[];
  pending: (Pending & { id: string; created_at: string })[];
}
const FILE = localDataPath("users.json");
function readLocal(): LocalUsers {
  if (!existsSync(FILE)) return { users: [], invites: [], pending: [] };
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as Partial<LocalUsers>;
    return { users: raw.users ?? [], invites: raw.invites ?? [], pending: raw.pending ?? [] };
  } catch {
    return { users: [], invites: [], pending: [] };
  }
}
function writeLocal(s: LocalUsers) {
  mkdirSync(localDataPath(), { recursive: true });
  writeFileSync(FILE, JSON.stringify(s, null, 2));
}

const COLS = "id,username,name,avatar,pass_hash,linkedin_sub,created_at";

// ── Brugere ────────────────────────────────────────────────────────────────
async function rowBy(col: "id" | "username" | "linkedin_sub", val: string): Promise<UserRow | null> {
  if (!hasDb()) return readLocal().users.find((u) => u[col] === val) ?? null;
  return (must(await db().from("users").select(COLS).eq(col, val).maybeSingle(), "user") as UserRow | null) ?? null;
}

export async function getUser(id: string): Promise<User | null> {
  const r = await rowBy("id", id);
  return r ? toUser(r) : null;
}

export async function findLogin(username: string): Promise<{ user: User; passHash: string | null } | null> {
  const r = await rowBy("username", username);
  return r ? { user: toUser(r), passHash: r.pass_hash } : null;
}

export async function findByLinkedin(sub: string): Promise<User | null> {
  const r = await rowBy("linkedin_sub", sub);
  return r ? toUser(r) : null;
}

export async function usernameTaken(username: string): Promise<boolean> {
  return (await rowBy("username", username)) !== null;
}

export async function createUser(u: { username: string; name: string; passHash: string | null; avatar: string | null; linkedinSub: string | null }): Promise<User> {
  const row = { username: u.username, name: u.name, pass_hash: u.passHash, avatar: u.avatar, linkedin_sub: u.linkedinSub };
  if (!hasDb()) {
    const s = readLocal();
    if (s.users.some((x) => x.username === u.username)) throw new Error("The username is taken");
    const full: UserRow = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
    s.users.push(full);
    writeLocal(s);
    return toUser(full);
  }
  const res = await db().from("users").insert(row).select(COLS).single();
  if (res.error) {
    if (res.error.code === "23505") throw new Error("The username is taken");
    // Databasens fejltekst logges på serveren, men vises aldrig til klienten
    console.error("create user:", res.error.message);
    throw new DbError("The user could not be created");
  }
  return toUser(res.data as UserRow);
}

export async function deleteUser(id: string): Promise<void> {
  if (!hasDb()) {
    const s = readLocal();
    s.users = s.users.filter((u) => u.id !== id);
    return writeLocal(s);
  }
  must(await db().from("users").delete().eq("id", id), "delete user");
}

export async function updateUser(id: string, patch: { name?: string; avatar?: string | null; linkedin_sub?: string | null; pass_hash?: string }): Promise<User> {
  if (!hasDb()) {
    const s = readLocal();
    const u = s.users.find((x) => x.id === id);
    if (!u) throw new Error("The user does not exist");
    if (patch.linkedin_sub && s.users.some((x) => x.id !== id && x.linkedin_sub === patch.linkedin_sub)) throw new Error("The LinkedIn profile is already linked to another user");
    Object.assign(u, patch);
    writeLocal(s);
    return toUser(u);
  }
  const res = await db().from("users").update(patch).eq("id", id).select(COLS).single();
  if (res.error) {
    if (res.error.code === "23505") throw new Error("The LinkedIn profile is already linked to another user");
    console.error("update user:", res.error.message);
    throw new DbError("The profile could not be saved");
  }
  return toUser(res.data as UserRow);
}

// ── Invitationer (engangskoder, kun hash gemmes) ───────────────────────────
export async function createInvite(note: string | null): Promise<{ code: string; expires: string }> {
  // 10 tegn uden forvekslelige bogstaver/tal
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from(randomBytes(10), (b) => abc[b % abc.length]).join("");
  const expires = new Date(Date.now() + INVITE_DAYS * 86400000).toISOString();
  const row = { code_hash: hashCode(code), expires_at: expires, note };
  if (!hasDb()) {
    const s = readLocal();
    s.invites.push({ ...row, used_by: null, created_at: new Date().toISOString() });
    writeLocal(s);
  } else {
    must(await db().from("invites").insert(row), "create invite");
  }
  return { code: `${code.slice(0, 5)}-${code.slice(5)}`, expires };
}

const normCode = (code: string) => code.replace(/[^A-Za-z0-9]/g, "");

export async function inviteValid(code: string): Promise<boolean> {
  const h = hashCode(normCode(code));
  const now = new Date().toISOString();
  if (!hasDb()) return readLocal().invites.some((i) => i.code_hash === h && !i.used_by && i.expires_at > now);
  const row = must(await db().from("invites").select("code_hash").eq("code_hash", h).is("used_by", null).gt("expires_at", now).maybeSingle(), "invite");
  return row !== null;
}

/** Brug invitationen for denne bruger. Returnerer false, hvis en anden nåede det først. */
export async function consumeInvite(code: string, uid: string): Promise<boolean> {
  const h = hashCode(normCode(code));
  const now = new Date().toISOString();
  if (!hasDb()) {
    const s = readLocal();
    const inv = s.invites.find((i) => i.code_hash === h && !i.used_by && i.expires_at > now);
    if (!inv) return false;
    inv.used_by = uid;
    writeLocal(s);
    return true;
  }
  const rows = must(
    await db().from("invites").update({ used_by: uid, used_at: now }).eq("code_hash", h).is("used_by", null).gt("expires_at", now).select("code_hash"),
    "consume invite",
  ) as unknown[];
  return rows.length === 1;
}

export async function inviteStats(): Promise<{ open: number; users: number }> {
  const now = new Date().toISOString();
  if (!hasDb()) {
    const s = readLocal();
    return { open: s.invites.filter((i) => !i.used_by && i.expires_at > now).length, users: s.users.length };
  }
  const [a, b] = await Promise.all([
    db().from("invites").select("code_hash", { count: "exact", head: true }).is("used_by", null).gt("expires_at", now),
    db().from("users").select("id", { count: "exact", head: true }),
  ]);
  return { open: a.count ?? 0, users: b.count ?? 0 };
}

// ── LinkedIn-oplysninger, der venter på at registreringen bliver færdig ────
export async function savePending(p: Pending): Promise<string> {
  if (!hasDb()) {
    const s = readLocal();
    const id = crypto.randomUUID();
    s.pending = s.pending.filter((x) => Date.parse(x.created_at) > Date.now() - PENDING_MIN * 60000);
    s.pending.push({ id, created_at: new Date().toISOString(), ...p });
    writeLocal(s);
    return id;
  }
  await db().from("li_pending").delete().lt("created_at", new Date(Date.now() - PENDING_MIN * 60000).toISOString());
  const row = must(await db().from("li_pending").insert(p).select("id").single(), "li_pending") as { id: string };
  return row.id;
}

export async function getPending(id: string): Promise<Pending | null> {
  const since = new Date(Date.now() - PENDING_MIN * 60000).toISOString();
  if (!hasDb()) {
    const p = readLocal().pending.find((x) => x.id === id && x.created_at > since);
    return p ? { sub: p.sub, name: p.name, avatar: p.avatar } : null;
  }
  return (must(await db().from("li_pending").select("sub,name,avatar").eq("id", id).gt("created_at", since).maybeSingle(), "li_pending") as Pending | null) ?? null;
}

export async function deletePending(id: string): Promise<void> {
  if (!hasDb()) {
    const s = readLocal();
    s.pending = s.pending.filter((x) => x.id !== id);
    return writeLocal(s);
  }
  await db().from("li_pending").delete().eq("id", id);
}

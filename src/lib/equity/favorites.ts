// Favoritliste pr. bruger (ejer = uid null). Gemmes som en række i snapshots (id "eq_fav:owner" /
// "eq_fav:<uid>"), så der ikke kræves nogen migration. SPY er altid med som benchmark og kan ikke fjernes.
// Kun symboler fra universet accepteres, så brugerinput aldrig sendes videre til datakilden.
import "server-only";

import { db, hasDb, must } from "../store";
import { eqMemo, TTL } from "./memo";
import { EQ_BENCHMARK, eqLookup } from "./universe";

export const FAV_MAX = 20;
/** Startliste indtil brugeren ændrer noget. sanitize() udelader stille dem, der ikke er i universet. */
export const FAV_DEFAULT = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "JPM", "XOM"] as const;

export interface FavItem {
  sym: string;
  benchmark?: true;
}

interface FavRow {
  v: 1;
  syms: string[];
}

/** Lokal tilstand uden database: i processen */
const memory = new Map<string, string[]>();

const rowId = (uid: string | null) => `eq_fav:${uid ?? "owner"}`;

/** Kun kendte, unikke symboler fra universet, højst FAV_MAX, SPY fjernet (den tilføjes altid forrest). */
export function sanitize(syms: unknown): string[] {
  if (!Array.isArray(syms)) return [];
  const out: string[] = [];
  for (const s of syms) {
    const u = eqLookup(typeof s === "string" ? s : null);
    if (u && !out.includes(u.sym)) out.push(u.sym);
    if (out.length >= FAV_MAX) break;
  }
  return out;
}

export function toItems(syms: string[]): FavItem[] {
  return [{ sym: EQ_BENCHMARK.sym, benchmark: true }, ...syms.map((sym) => ({ sym }))];
}

export async function getFavorites(uid: string | null): Promise<string[]> {
  if (!hasDb()) return memory.get(rowId(uid)) ?? sanitize([...FAV_DEFAULT]);
  return eqMemo.get(`fav:${rowId(uid)}`, TTL.favorites, async () => {
    const row = must(await db().from("snapshots").select("payload").eq("id", rowId(uid)).maybeSingle(), "favoritter") as {
      payload: Partial<FavRow>;
    } | null;
    // Ingen række endnu: startlisten (gemmes først, når brugeren ændrer noget)
    return row ? sanitize(row.payload?.syms) : sanitize([...FAV_DEFAULT]);
  });
}

async function save(uid: string | null, syms: string[]): Promise<void> {
  if (!hasDb()) {
    memory.set(rowId(uid), syms);
    return;
  }
  const payload: FavRow = { v: 1, syms };
  must(
    await db().from("snapshots").upsert({ id: rowId(uid), asof: new Date().toISOString(), payload }, { onConflict: "id" }),
    "gem favoritter",
  );
  // Skriv igennem: næste læsning i denne instans viser den nye liste med det samme
  eqMemo.set(`fav:${rowId(uid)}`, syms);
}

export type FavResult = { ok: true; syms: string[] } | { ok: false; error: string; status: number };

export async function addFavorite(uid: string | null, input: unknown): Promise<FavResult> {
  const raw = typeof input === "string" ? input : "";
  if (raw.trim().toUpperCase() === EQ_BENCHMARK.sym) return { ok: false, error: "SPY is the benchmark and is always included", status: 400 };
  const u = eqLookup(raw);
  if (!u) return { ok: false, error: "Unknown symbol", status: 400 };
  const syms = await getFavorites(uid);
  if (syms.includes(u.sym)) return { ok: true, syms };
  if (syms.length >= FAV_MAX) return { ok: false, error: `At most ${FAV_MAX} stocks on the list`, status: 400 };
  const next = [...syms, u.sym];
  await save(uid, next);
  return { ok: true, syms: next };
}

export async function removeFavorite(uid: string | null, input: unknown): Promise<FavResult> {
  const raw = typeof input === "string" ? input.trim().toUpperCase() : "";
  if (raw === EQ_BENCHMARK.sym) return { ok: false, error: "SPY is the benchmark and cannot be removed", status: 400 };
  const u = eqLookup(raw);
  if (!u) return { ok: false, error: "Unknown symbol", status: 400 };
  const syms = await getFavorites(uid);
  const next = syms.filter((s) => s !== u.sym);
  if (next.length !== syms.length) await save(uid, next);
  return { ok: true, syms: next };
}

// Aktiedata i Supabase: dagsbars (eq_bars), snapshot og jobtilstand (rækker i snapshots).
import "server-only";

import { db, must, releaseRefreshLock } from "../store";
import type { EqMeta } from "./build";
import type { EqBar, EqSnapshot } from "./types";

const SNAP_ID = "equity";
const STATE_ID = "equity_state";

type RawBar = [string, number, number, number, number, number | null];

function toBar(r: RawBar): EqBar {
  return { d: String(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: r[5] === null ? null : Number(r[5]) };
}

/** Alle aktiers dagsbars fra og med `since` (YYYY-MM-DD), ældste først. */
export async function getEqSeries(since: string): Promise<Record<string, EqBar[]>> {
  const raw = must(await db().rpc("get_eq_bars", { since }), "get_eq_bars") as Record<string, RawBar[]> | null;
  const out: Record<string, EqBar[]> = {};
  for (const [sym, rows] of Object.entries(raw ?? {})) out[sym] = rows.map(toBar);
  return out;
}

/** Én akties dagsbars fra og med `since`, ældste først. Hentes i sider à 1000 (REST-API'ets rækkegrænse). */
export async function getEqBars(sym: string, since: string): Promise<EqBar[]> {
  const PAGE = 1000;
  const out: EqBar[] = [];
  for (let from = 0; from < 20000; from += PAGE) {
    const rows = must(
      await db()
        .from("eq_bars")
        .select("d,o,h,l,c,v")
        .eq("symbol", sym)
        .gte("d", since)
        .order("d", { ascending: true })
        .range(from, from + PAGE - 1),
      "eq_bars",
    ) as { d: string; o: number; h: number; l: number; c: number; v: number | null }[];
    for (const r of rows) out.push(toBar([r.d, r.o, r.h, r.l, r.c, r.v]));
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function upsertEqBars(sym: string, bars: EqBar[]): Promise<number> {
  if (!bars.length) return 0;
  const now = new Date().toISOString();
  const rows = bars.map((b) => ({ symbol: sym, d: b.d, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, source: "twelvedata", updated_at: now }));
  for (let i = 0; i < rows.length; i += 1000) {
    must(await db().from("eq_bars").upsert(rows.slice(i, i + 1000), { onConflict: "symbol,d" }), "upsert eq_bars");
  }
  return rows.length;
}

export async function getEqSnapshot(): Promise<EqSnapshot | null> {
  const row = must(await db().from("snapshots").select("payload").eq("id", SNAP_ID).maybeSingle(), "equity snapshot");
  const p = row?.payload as EqSnapshot | undefined;
  return p && p.v === 1 && Array.isArray(p.rows) ? p : null;
}

export async function getEqAsof(): Promise<number | null> {
  const row = must(await db().from("snapshots").select("asof").eq("id", SNAP_ID).maybeSingle(), "equity asof");
  return row?.asof ? Date.parse(row.asof as string) : null;
}

export async function saveEqSnapshot(s: EqSnapshot): Promise<void> {
  must(
    await db().from("snapshots").upsert({ id: SNAP_ID, asof: new Date(s.asof).toISOString(), payload: s }, { onConflict: "id" }),
    "save equity snapshot",
  );
}

/** Jobtilstand: forsøg pr. symbol (højst to pr. forventet handelsdag), kildens børs/valuta, seneste fejl. */
export interface EqState {
  tries: Record<string, { day: string; n: number }>;
  meta: Record<string, EqMeta>;
  errors: Record<string, string>;
  lastRunAt: number | null;
  lastError: string | null;
  /** Symboler med 5 års historik hentet: dato for hentningen */
  deep: Record<string, string>;
  /** Seneste dag et dybt backfill blev forsøgt (højst ét forsøg pr. dag) */
  deepTried: Record<string, string>;
}

export const EMPTY_EQ_STATE: EqState = { tries: {}, meta: {}, errors: {}, lastRunAt: null, lastError: null, deep: {}, deepTried: {} };

export async function getEqState(): Promise<EqState> {
  const row = must(await db().from("snapshots").select("payload").eq("id", STATE_ID).maybeSingle(), "equity state");
  const p = (row?.payload ?? {}) as Partial<EqState>;
  return {
    tries: p.tries && typeof p.tries === "object" ? p.tries : {},
    meta: p.meta && typeof p.meta === "object" ? p.meta : {},
    errors: p.errors && typeof p.errors === "object" ? p.errors : {},
    lastRunAt: typeof p.lastRunAt === "number" ? p.lastRunAt : null,
    lastError: typeof p.lastError === "string" ? p.lastError : null,
    deep: p.deep && typeof p.deep === "object" ? p.deep : {},
    deepTried: p.deepTried && typeof p.deepTried === "object" ? p.deepTried : {},
  };
}

export async function saveEqState(s: EqState): Promise<void> {
  must(
    await db().from("snapshots").upsert({ id: STATE_ID, asof: new Date().toISOString(), payload: s }, { onConflict: "id" }),
    "save equity state",
  );
}

/**
 * Slip den fælles opdateringslås (samme lås som FX-jobbet, fordi begge deler nøglens minutgrænse)
 * uden at røre FX-jobbets status (refresh_ok_at / last_error). Kun hvis låsen stadig er denne kørsels
 * (token = refresh_started_at, se releaseRefreshLock); returnerer false, hvis en nyere kørsel har overtaget den.
 */
export async function releaseSharedLock(credits: number | null, token: string): Promise<boolean> {
  return releaseRefreshLock(token, null, null, credits);
}

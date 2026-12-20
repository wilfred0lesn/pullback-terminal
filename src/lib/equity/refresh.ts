// Natligt aktiejob: hent dagsbars for de aktier der mangler den seneste handelsdag → gem → byg snapshot.
// Gratisplanen tillader 8 credits/minut, og en Vercel-funktion må højst køre 300 s, så hver kørsel
// tager højst 4 hold á 8 symboler. Flere cron-slots i løbet af natten når hele universet.
import "server-only";

import { acquireRefreshLock, heartbeatRefreshLock } from "../store";
import { buildEquitySnapshot } from "./build";
import { DEEP_BARS, pickDeep, pickDue, expectedDay, sourceRebased } from "./schedule";
import { EqSourceError, fetchDailyBatch, isFinalDay } from "./source";
import { getEqSeries, getEqState, releaseSharedLock, saveEqSnapshot, saveEqState, upsertEqBars } from "./store";
import type { EqBar } from "./types";
import { EQ_FETCH, EQ_UNIVERSE, type EqUniverseEntry } from "./universe";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BATCH = 8;
const MAX_BATCHES = 4;
const GAP_MS = 61500;
/** Start ikke et nyt hold, hvis kørslen så kan ramme maxDuration (300 s) */
const BUDGET_MS = 235000;
/** Låsen regnes som forældet efter 240 s (try_lock_refresh); hjerteslaget holder den i live mindst så ofte */
export const LOCK_STALE_S = 240;
const HEARTBEAT_MS = 60_000;
/** Nye symboler får straks den dybe historik (5 år); eksisterende får den i ledig kapacitet (pickDeep) */
const BACKFILL = DEEP_BARS;
/** Dage der skal indlæses til snapshot (252 handelsdage + helligdage) */
const SERIES_DAYS = 400;
export const EQ_SOURCE = "Twelve Data · dagsbars (US)";

export interface EqRefreshResult {
  ok: boolean;
  skipped?: string;
  error?: string;
  fetched?: number;
  barsWritten?: number;
  due?: number;
  missing?: number;
  credits?: number | null;
  ms?: number;
}

export async function runEquityRefresh(): Promise<EqRefreshResult> {
  const t0 = Date.now();
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) return { ok: false, error: "TWELVEDATA_API_KEY mangler" };

  const state = await getEqState();
  const since = new Date(t0 - SERIES_DAYS * 86400000).toISOString().slice(0, 10);
  const series = await getEqSeries(since);
  const lastDates: Record<string, string> = {};
  for (const [s, b] of Object.entries(series)) if (b.length) lastDates[s] = b[b.length - 1].d;
  const day = expectedDay(t0);
  // Først den seneste handelsdag for universet + SPY; ledig kapacitet bruges til 5 års backfill.
  // Loftet BATCH × MAX_BATCHES (32 credits) pr. kørsel og 6 slots giver højst 192 credits pr. døgn til aktier.
  const daily = pickDue(EQ_FETCH, lastDates, state.tries, day, BATCH * MAX_BATCHES);
  const deepPick = pickDeep(EQ_FETCH, state.deep, state.deepTried, day, new Set(daily.map((u) => u.sym)), BATCH * MAX_BATCHES - daily.length);
  // Credits tælles pr. symbol, ikke pr. bar: et symbol uden 5 års historik hentes altid med den dybe længde
  const needsDeep = (sym: string) => !state.deep[sym];
  const due: EqUniverseEntry[] = [...daily, ...deepPick];
  if (!due.length) return { ok: true, skipped: "intet at hente", due: 0, ms: Date.now() - t0 };

  // Samme lås som FX-jobbet: de deler nøglens minutgrænse
  let lock = await acquireRefreshLock(LOCK_STALE_S);
  if (!lock) return { ok: true, skipped: "en anden opdatering kører" };
  // Hjerteslag: kørslen kan vare op til maxDuration (300 s), altså længere end låsens 240 s. Uden hjerteslag
  // kunne en anden opdatering overtage låsen midt i kørslen (og bruge credits dobbelt).
  let beatAt = Date.now();
  let lost = false;
  const heartbeat = async (force = false) => {
    if (lost || lock === null) return;
    if (!force && Date.now() - beatAt < HEARTBEAT_MS) return;
    try {
      const next = await heartbeatRefreshLock(lock);
      if (next === null) {
        lost = true;
        console.warn("[equity] opdateringslåsen er overtaget af en nyere kørsel");
        return;
      }
      lock = next;
      beatAt = Date.now();
    } catch {
      // Hjerteslaget fejlede (forbigående DB-fejl): prøv igen næste gang; låsen udløber først efter 240 s
    }
  };

  let credits: number | null = null;
  let fetched = 0;
  let written = 0;
  let fatal: string | null = null;
  try {
    for (let i = 0; i < due.length; i += BATCH) {
      await heartbeat();
      if (lost) break;
      if (i > 0) {
        if (Date.now() - t0 + GAP_MS > BUDGET_MS) break;
        await sleep(GAP_MS);
        await heartbeat(true);
        if (lost) break;
      }
      const group = due.slice(i, i + BATCH);
      const outputsize = Math.max(...group.map((u) => (needsDeep(u.sym) ? BACKFILL : 15)));
      let res: Awaited<ReturnType<typeof fetchDailyBatch>> | null = null;
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        try {
          res = await fetchDailyBatch(
            group.map((u) => u.td),
            { apiKey, outputsize, signal: AbortSignal.timeout(30000) },
          );
        } catch (e) {
          // Minutgrænsen: vent én gang, hvis tiden rækker
          if (e instanceof EqSourceError && e.code === 429 && attempt === 0 && Date.now() - t0 + GAP_MS + 30000 < BUDGET_MS) {
            await sleep(GAP_MS);
            continue;
          }
          throw e;
        }
      }
      if (!res) break;
      credits = res.creditsLeft ?? credits;
      const now = Date.now();
      for (const u of group) {
        const prev = state.tries[u.sym];
        const n = prev && prev.day === day ? prev.n : 0;
        const got = res.data[u.td];
        const wasDeep = needsDeep(u.sym);
        if (wasDeep) state.deepTried[u.sym] = day;
        // Et dybt svar markeres færdigt, også når kilden har kortere historik (nyere børsnotering)
        if (got && wasDeep && got.bars.length > 0) state.deep[u.sym] = day;
        if (!got) {
          state.errors[u.sym] = (res.errors[u.td] ?? "ukendt fejl").slice(0, 160);
          state.tries[u.sym] = { day, n: n + 1 };
          continue;
        }
        delete state.errors[u.sym];
        state.meta[u.sym] = got.meta;
        const final: EqBar[] = got.bars.filter((b) => isFinalDay(b.d, now));
        // Kilden har omregnet historikken (fx split): gem intet nu, og hent 5 år forfra i næste kørsel
        if (!wasDeep && sourceRebased(series[u.sym] ?? [], final)) {
          delete state.deep[u.sym];
          delete state.deepTried[u.sym];
          state.errors[u.sym] = "kurshistorik omregnet hos kilden (split?): hentes forfra";
          state.tries[u.sym] = { day, n: n + 1 };
          continue;
        }
        written += await upsertEqBars(u.sym, final);
        fetched++;
        // Mangler dagen stadig (forsinket kilde eller helligdag), prøves én gang mere i en senere kørsel
        state.tries[u.sym] = { day, n: n + 1 };
        const merged = new Map((series[u.sym] ?? []).map((b) => [b.d, b]));
        for (const b of final) if (b.d >= since) merged.set(b.d, b);
        series[u.sym] = [...merged.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
      }
    }
  } catch (e) {
    fatal = (e instanceof Error ? e.message : String(e)).slice(0, 300);
  }

  try {
    if (fetched > 0) {
      const snap = buildEquitySnapshot({ universe: EQ_UNIVERSE, series, nowMs: Date.now(), source: EQ_SOURCE, meta: state.meta });
      await saveEqSnapshot(snap);
    }
    state.lastRunAt = Date.now();
    state.lastError = fatal;
    // Ryd forsøg for dage der er passeret, så tilstanden ikke vokser
    for (const [s, t] of Object.entries(state.tries)) if (t.day < day) delete state.tries[s];
    for (const [s, d] of Object.entries(state.deepTried)) if (d < day) delete state.deepTried[s];
    await saveEqState(state);
  } finally {
    await heartbeat(true);
    if (lock !== null) await releaseSharedLock(credits, lock).catch(() => false);
  }
  return {
    ok: fatal === null,
    error: fatal ?? undefined,
    fetched,
    barsWritten: written,
    due: due.length,
    credits,
    ms: Date.now() - t0,
  };
}

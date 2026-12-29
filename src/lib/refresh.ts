// Opdateringsjob: hent timebars → gem endelige dagsbars → genberegn snapshot.
import "server-only";

import { LIVE_SYMBOLS as SYMBOLS } from "./config";
import { aggregateDays, isFinal, type DayBar, type HourBar } from "./data/aggregate";
import { calendarStale, fetchCalendar, type EcoData } from "./data/calendar";
import { cleanUniverse } from "./data/clean";
import { fetchHourlyBatch, TwelveDataError } from "./data/twelvedata";
import { notifyClose } from "./push";
import { buildSnapshot, type Snapshot } from "./snapshot";
import {
  acquireRefreshLock,
  finishRefresh,
  getBars,
  getEco,
  logSignals,
  saveEco,
  saveSnapshot,
  upsertBars,
  type BarRow,
} from "./store";
import { closeTimeMs } from "./time";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RefreshResult {
  ok: boolean;
  skipped?: string;
  error?: string;
  lastClosed?: string;
  stale?: string[];
  barsWritten?: number;
  credits?: number | null;
  ms?: number;
}

/** Gratisplanen tillader 8 credits/minut (1 pr. symbol), så parrene hentes i hold á 8. */
const FIRST_BATCH = 8;

export async function runRefresh(): Promise<RefreshResult> {
  const t0 = Date.now();
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) return { ok: false, error: "TWELVEDATA_API_KEY is missing" };
  const lock = await acquireRefreshLock();
  if (!lock) return { ok: true, skipped: "already running" };

  let credits: number | null = null;
  try {
    const stored = await getBars();
    const now = Date.now();

    // Hvor mange timer skal hentes? Fra seneste gemte dag (minus margin) til nu.
    let oldestLast = now;
    for (const s of SYMBOLS) {
      const b = stored[s.sym];
      const t = b?.length ? closeTimeMs(b[b.length - 1].d) : now - 200 * 86400000;
      if (t < oldestLast) oldestLast = t;
    }
    const hoursNeeded = Math.ceil((now - oldestLast) / 3600000) + 96;
    const outputsize = Math.max(240, Math.min(5000, hoursNeeded));

    const hourlyRaw: Record<string, HourBar[]> = {};
    // Hold á 8 symboler (8 credits/minut på gratisplanen): 20 par = 3 hold ≈ 2 minutter
    const groups: (typeof SYMBOLS)[] = [];
    for (let i = 0; i < SYMBOLS.length; i += FIRST_BATCH) groups.push(SYMBOLS.slice(i, i + FIRST_BATCH));
    for (let gi = 0; gi < groups.length; gi++) {
      if (gi > 0) await sleep(61500);
      const g = groups[gi];
      let attempt = 0;
      for (;;) {
        try {
          const r = await fetchHourlyBatch(
            g.map((s) => s.td),
            { apiKey, outputsize },
          );
          credits = r.creditsLeft ?? credits;
          for (const s of g) if (r.data[s.td]) hourlyRaw[s.sym] = r.data[s.td];
          break;
        } catch (e) {
          attempt++;
          if (e instanceof TwelveDataError && e.code === 429 && attempt <= 2) {
            await sleep(62000);
            continue;
          }
          throw e;
        }
      }
    }

    // Fjern fejlticks (kræver alle par samtidig, så beslægtede par kan bekræfte ægte spikes)
    const cleaned = cleanUniverse(hourlyRaw, SYMBOLS);
    const hourly: Record<string, DayBar[]> = {};
    for (const [sym, bars] of Object.entries(cleaned.bars)) hourly[sym] = aggregateDays(bars);

    // Endelige dagsbars → DB; den dannende dag holdes i hukommelsen
    const nowAfter = Date.now();
    const rows: BarRow[] = [];
    const forming: Record<string, DayBar | null> = {};
    const series = stored;
    for (const s of SYMBOLS) {
      const days = hourly[s.sym];
      forming[s.sym] = null;
      if (!days?.length) continue;
      const have = new Map((series[s.sym] ?? []).map((b) => [b.d, b]));
      const lastStored = series[s.sym]?.length ? series[s.sym][series[s.sym].length - 1].d : "";
      // Første dag i svaret kan være afkortet af outputsize → spring den over
      for (let i = 1; i < days.length; i++) {
        const d = days[i];
        if (!isFinal(d, nowAfter)) {
          if (i === days.length - 1 && nowAfter < closeTimeMs(d.d)) {
            forming[s.sym] = { ...d, o: +d.o.toFixed(s.digits), h: +d.h.toFixed(s.digits), l: +d.l.toFixed(s.digits), c: +d.c.toFixed(s.digits) };
          }
          continue;
        }
        if (d.nHours < 4) continue;
        const prev = have.get(d.d);
        const isNew = d.d > lastStored;
        const changed = prev && (Math.abs(prev.c - d.c) > s.pip * 0.05 || Math.abs(prev.h - d.h) > s.pip * 0.05 || Math.abs(prev.l - d.l) > s.pip * 0.05);
        // Kun nye dage og rettelser i de seneste dage (historik fra backfill røres ikke)
        const recent = closeTimeMs(d.d) > nowAfter - 6 * 86400000;
        if (isNew || (changed && recent)) {
          // Afrund én gang, så snapshot og database regner på præcis samme tal
          const bar = {
            d: d.d,
            o: +d.o.toFixed(s.digits),
            h: +d.h.toFixed(s.digits),
            l: +d.l.toFixed(s.digits),
            c: +d.c.toFixed(s.digits),
          };
          rows.push({ symbol: s.sym, ...bar, n_hours: d.nHours, source: "twelvedata" });
          have.set(d.d, bar);
        }
      }
      series[s.sym] = [...have.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
    }
    if (rows.length) await upsertBars(rows);

    // Økonomisk kalender: hentes højst hver 6. time; ved fejl beholdes den forrige
    let eco: EcoData | null = await getEco().catch(() => null);
    if (calendarStale(eco, Date.now())) {
      try {
        eco = await fetchCalendar();
        await saveEco(eco);
      } catch {
        // kilden er nede eller har begrænset os: prøv igen ved næste opdatering
      }
    }

    const snap: Snapshot = buildSnapshot({
      series,
      forming,
      nowMs: Date.now(),
      source: "Twelve Data · timebars → NY-close",
      credits,
      eco,
    });
    await saveSnapshot(snap);
    await logSignals(snap);
    // ALRT: besked første gang en ny dag er lukket (fejl her må ikke vælte opdateringen)
    await notifyClose(snap).catch(() => null);
    await finishRefresh(true, null, credits, lock);
    return {
      ok: true,
      lastClosed: snap.lastClosed,
      stale: snap.stale,
      barsWritten: rows.length,
      credits,
      ms: Date.now() - t0,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await finishRefresh(false, msg.slice(0, 500), credits, lock).catch(() => {});
    return { ok: false, error: msg, ms: Date.now() - t0 };
  }
}

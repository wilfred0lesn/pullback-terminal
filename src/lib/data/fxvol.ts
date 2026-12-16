// GARCH-volatilitetskontekst pr. live FX-par (Quants fxVolContext) fra de gemte NY-close-dagsbars.
// Ren læsning: ingen kald til datakilden og ingen skrivning. Resultatet ændres kun, når en ny dag er lukket,
// så det caches pr. seneste dagsbar; selve bar-læsningen caches kort, så en løbsk klient ikke rammer databasen.
import "server-only";

import { existsSync, readFileSync } from "node:fs";
import { LIVE_SYMBOLS } from "../config";
import { eqMemo } from "../equity/memo";
import { localDataPath } from "../localdir";
import type { Bar } from "../quant/engine";
import { fxVolContext, RISKREF_VERSION, type FxVolCtx } from "../quant/riskref";
import { db, hasDb, must } from "../store";

/** 1260 afkast kræver 1261 lukkekurser */
const CLOSES = 1261;
/** Kalenderdage bag seneste lukkede dag, der rækker til CLOSES handelsdage (FX: ~260/år) + margin */
const WINDOW_DAYS = 1830;
/** Markøren (seneste lukkede dag) læses højst så tit pr. instans */
const MARKER_TTL = 60_000;
const RESULT_TTL = 24 * 3600_000;
const PAGE = 1000;

export interface FxVolData {
  /** Seneste lukkede dag i dataene (YYYY-MM-DD) */
  asof: string;
  syms: string[];
  rows: (FxVolCtx | null)[];
}

function localBars(): Record<string, Bar[]> {
  const out: Record<string, Bar[]> = {};
  for (const f of ["bars.json", "bars-holdout.json"]) {
    const p = localDataPath(f);
    if (!existsSync(p)) continue;
    try {
      Object.assign(out, JSON.parse(readFileSync(p, "utf8")) as Record<string, Bar[]>);
    } catch {
      // ødelagt lokal fil: spring over
    }
  }
  return out;
}

/** Billig markør: seneste lukkede dag fra FX-snapshottet (ét lille felt, ikke hele payload) */
async function lastClosedMarker(): Promise<string> {
  const row = must(await db().from("snapshots").select("last:payload->>lastClosed").eq("id", "latest").maybeSingle(), "fx marker") as {
    last: string | null;
  } | null;
  return typeof row?.last === "string" ? row.last : "";
}

/** Kun beregningsvinduet: symbol, dato og lukkekurs for de live par fra `since`, i sider à 1000 rækker */
async function windowBars(syms: string[], since: string): Promise<Record<string, Bar[]>> {
  const out: Record<string, Bar[]> = {};
  for (let from = 0; from < 200_000; from += PAGE) {
    const rows = must(
      await db()
        .from("daily_bars")
        .select("symbol,d,c")
        .in("symbol", syms)
        .gte("d", since)
        .order("symbol", { ascending: true })
        .order("d", { ascending: true })
        .range(from, from + PAGE - 1),
      "daily_bars vindue",
    ) as { symbol: string; d: string; c: number }[];
    for (const r of rows) (out[r.symbol] ??= []).push({ d: r.d, o: r.c, h: r.c, l: r.c, c: Number(r.c) });
    if (rows.length < PAGE) break;
  }
  return out;
}

async function loadBars(syms: string[]): Promise<Record<string, Bar[]>> {
  if (!hasDb()) return localBars();
  // Barerne læses kun, når en ny dag er lukket (højst én gang pr. lukket dag pr. instans)
  const marker = await eqMemo.get("fxmarker", MARKER_TTL, lastClosedMarker);
  const since = new Date(Date.parse((marker || new Date().toISOString().slice(0, 10)) + "T00:00:00Z") - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  // Gårsdagens vindue frigives, når dagen skifter
  if (prevMarker !== null && prevMarker !== marker) eqMemo.delete(`fxbars:${prevMarker}`);
  prevMarker = marker;
  return eqMemo.get(`fxbars:${marker}`, RESULT_TTL, () => windowBars(syms, since));
}

let prevMarker: string | null = null;

export async function fxVol(): Promise<FxVolData> {
  const all = await loadBars(LIVE_SYMBOLS.map((s) => s.sym));
  const syms = LIVE_SYMBOLS.map((s) => s.sym);
  // Kun lukkede dage ligger i daily_bars; tag de seneste CLOSES pr. par, ældste først
  const closes = syms.map((s) => (all[s] ?? []).slice(-CLOSES).map((b) => b.c));
  const asof = syms.reduce((m, s) => {
    const b = all[s];
    const d = b?.length ? b[b.length - 1].d : "";
    return d > m ? d : m;
  }, "");
  const key = `fxvol:v${RISKREF_VERSION}:${asof}:` + syms.map((s, i) => `${s}${closes[i].length}`).join(",");
  return eqMemo.get(key, RESULT_TTL, async () => ({
    asof,
    syms,
    rows: syms.map((s, i) => (closes[i].length > 1 ? fxVolContext(s, closes[i]) : null)),
  }));
}

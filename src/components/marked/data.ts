// Marked: rækkefølgen af de 20 par og afstanden til deres næste signal. Rene funktioner. Alle tal findes i snapshottet i forvejen.
import type { AccountView, OpenPosition } from "@/lib/derive";
import { livePx } from "@/lib/derive";
import type { Snapshot, SymSnap } from "@/lib/snapshot";
import { trendOf } from "@/lib/tradeCase";

/** Så mange dage er banen lang */
export const PATH_DAYS = 20;
/** Skalaen går lidt ud over 3 ATR. Resten klippes. */
export const Z_MAX = 3.15;

/**
 * close = din egen handel skal lukkes · signal = køb eller sælg i dag · hold = du har en handel, som kører videre ·
 * model = modellen er i en handel · wait = trend, men ikke ved grænsen endnu · none = ingen trend
 */
export type RowKind = "close" | "signal" | "hold" | "model" | "wait" | "none";

export interface MarkRow {
  s: SymSnap;
  kind: RowKind;
  /** Køb 1, salg −1. For close og hold er det retningen på din egen handel. */
  side: number;
  /** Trenden i dag: modellens regime. Bestemmer gruppen. */
  trend: number;
  /** Trenden, et nyt signal måles med ved næste luk */
  next: number;
  /** Den side, et signal kan komme fra. Feltet ud over grænsen er tonet. */
  field: number;
  /** Kursen, dagen skal lukke forbi for at give signal */
  limit: number | null;
  /** Fra kursen nu til grænsen i pips. 0 eller mindre: signal, hvis dagen lukker her. */
  pips: number | null;
  /** Afstand til 10-dages snittet i ATR, med kursen nu */
  z: number | null;
  /** De seneste dages z, ældste først */
  path: number[];
  mine: OpenPosition | null;
}

/** Din egen handel i parret på tværs af konti. En, der skal lukkes, vinder over en, der kører videre. */
export function ownTrade(views: AccountView[], sym: string): OpenPosition | null {
  const all = views.flatMap((v) => v.d.open).filter((p) => p.t.symbol === sym);
  return all.find((p) => p.status !== "hold") ?? all[0] ?? null;
}

export function markRow(s: SymSnap, thr: number, mine: OpenPosition | null): MarkRow {
  const trend = trendOf(s.regime, thr);
  const next = trendOf(s.score, thr);
  const signal = s.sig === 1 || s.sig === -1;
  const flat = !signal && s.pos === 0;
  const kind: RowKind = mine && mine.status !== "hold" ? "close" : signal ? "signal" : mine ? "hold" : s.pos ? "model" : next ? "wait" : "none";
  const limit = flat && next ? (next > 0 ? s.longTrig : s.shortTrig) : null;
  const z = s.live?.z ?? s.z;
  const path = s.chart.z.slice(-PATH_DAYS).filter((v): v is number => v != null);
  if (s.live?.z != null) path.push(s.live.z);
  return {
    s,
    kind,
    side: kind === "close" || kind === "hold" ? mine!.t.side : signal ? s.sig : s.pos,
    trend,
    next,
    field: signal ? trend || s.sig : next,
    limit,
    pips: limit == null ? null : ((livePx(s) - limit) * next) / s.pip,
    z,
    path,
    mine,
  };
}

/** Nærmest et signal først, målt i ATR. Par i en handel venter ikke på noget og står efter dem. */
export function nearness(r: MarkRow): number {
  if (r.kind === "close" || r.kind === "signal") return 0;
  if (r.pips != null) return Math.max(0, (r.pips * r.s.pip) / r.s.atr);
  return r.kind === "none" ? 50 + Math.abs(r.z ?? 0) : 90;
}

/** Trend ned, ingen trend, trend op. I hver gruppe står det nærmeste først. */
export function markRows(snap: Snapshot, views: AccountView[]): MarkRow[] {
  return snap.syms
    .map((s) => markRow(s, snap.params.regimeThr, ownTrade(views, s.sym)))
    .map((r, i) => ({ r, i, n: nearness(r) }))
    .sort((a, b) => a.r.trend - b.r.trend || a.n - b.n || a.i - b.i)
    .map((x) => x.r);
}

/** Hvordan de andre par bevæger sig med det valgte: følger (stærkest først) og går modsat (stærkest først) */
export function relations(corr: Snapshot["corr"], sym: string): { with: { sym: string; v: number }[]; against: { sym: string; v: number }[]; max: number } {
  const i = corr.syms.indexOf(sym);
  const all = i < 0 ? [] : corr.syms.map((x, j) => ({ sym: x, v: corr.m[i]?.[j] })).filter((x, j) => j !== i && Number.isFinite(x.v));
  // Bjælkerne måles mod den stærkeste sammenhæng i hele tabellen, så to par kan sammenlignes
  let max = 0;
  corr.m.forEach((row, a) => row.forEach((v, b) => a !== b && Number.isFinite(v) && (max = Math.max(max, Math.abs(v)))));
  return { with: all.filter((x) => x.v >= 0).sort((a, b) => b.v - a.v), against: all.filter((x) => x.v < 0).sort((a, b) => a.v - b.v), max: max || 1 };
}

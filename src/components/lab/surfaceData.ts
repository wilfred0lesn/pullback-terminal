// LAB · data til de to 3D-overflader. Ren logik (ingen I/O), enhedstestes.
//  A) Sharpe-overflade: rullende 12-måneders Sharpe pr. strøm og måned (GET /api/lab/surface, Quants fil).
//  B) Beslutningstids-overflade: år til en SPRT-afgørelse som funktion af sand edge og handler pr. år
//     (Walds tilnærmelse med de forseglede parametre fra C1's forward-monitor).

import { labEnglish } from "@/lib/lab/english";
import { BUSY_TEXT } from "@/lib/politeFetch";
import { MONITOR } from "@/lib/quant/forward/monitor";
import { surfaceResponse, type SurfaceResponse } from "@/lib/lab/surface";
import { waldExpectedN } from "./logic";
import type { LabCandidate } from "./types";

export type SurfaceData = Omit<SurfaceResponse, "ok">;

export type SurfaceLoad =
  | { state: "ok"; data: SurfaceData }
  /** Quant har endnu ikke udgivet overfladen (tom pladsholder) */
  | { state: "none"; bad: number }
  | { state: "error"; error: string };

/** Svar fra GET /api/lab/surface → det, siden viser. Valideres igen med backends egen funktion. */
export function surfaceLoadFrom(status: number, body: unknown): SurfaceLoad {
  const b = (body && typeof body === "object" ? body : null) as { ok?: unknown; error?: unknown } | null;
  if (status === 429) return { state: "error", error: BUSY_TEXT };
  if (status === 401) return { state: "error", error: "Your session has expired. Sign in again." };
  if (!b || b.ok !== true)
    return { state: "error", error: typeof b?.error === "string" ? b.error : `The surface could not be loaded (${status}).` };
  const r = surfaceResponse(b);
  const data: SurfaceData = { asOf: r.asOf, months: r.months, streams: r.streams.map((s) => ({ ...s, label: labEnglish(s.label) })), sharpe12: r.sharpe12 };
  const bad = r.bad ?? 0;
  const serverBad = typeof (b as { bad?: unknown }).bad === "number" ? Math.max(0, (b as { bad: number }).bad) : 0;
  const total = Math.max(bad, serverBad);
  if (!data.streams.length || !data.months.length) return { state: "none", bad: total };
  return { state: "ok", data: total ? { ...data, bad: total } : data };
}

/** Rækken med C1 (blå tværsnitslinje): kontrollen "C1 som i dag", ellers C1 med lag. */
export function c1Row(streams: { id: string }[]): number {
  for (const id of ["CTRL", "C1", "T01"]) {
    const i = streams.findIndex((s) => s.id === id);
    if (i >= 0) return i;
  }
  return -1;
}

/** Kun X1 er en ændring af C1 selv (exit 7 → 9). */
export const isC1Change = (id: string): boolean => /^X1(-|$)/.test(id);

/** Strømmen bag en LAB-kandidat (R4-T15 → T15). X1 peger på C1 med lag (T01), ellers C1-rækken. Ukendte fremhæver intet (-1). */
export function streamOfCandidate(id: string | null, streams: { id: string }[]): number {
  if (!id) return -1;
  const m = /^R4-(T\d\d)$/.exec(id);
  if (m) return streams.findIndex((s) => s.id === m[1]);
  if (!isC1Change(id)) return -1;
  const t01 = streams.findIndex((s) => s.id === "T01");
  return t01 >= 0 ? t01 : c1Row(streams);
}

/** Strømmene sorteret efter familie (F0 først), stabilt inden for familien. */
export function byFamily<T extends { family: string }>(rows: T[]): number[] {
  return rows
    .map((r, i) => [r, i] as const)
    .sort((a, b) => a[0].family.localeCompare(b[0].family) || a[1] - b[1])
    .map(([, i]) => i);
}

// ── B) Beslutningstid ───────────────────────────────────────────────────────
/** De forseglede SPRT-parametre fra C1's forward-monitor (research/forward-monitor.json). */
export const DECISION_SPRT = { sigma: MONITOR.sigma, alpha: MONITOR.alpha, beta: MONITOR.beta } as const;
/** C1's out-of-sample-edge pr. handel og live-frekvens (forward-monitor: benchmark og handelsrate). */
export const C1_EDGE = 0.03856;
export const C1_RATE = 27;

/** Forventet antal år til en SPRT-afgørelse (H0: μ = 0 mod H1: μ = edge), hvis edge er den sande. */
export function yearsToDecision(edge: number, perYear: number, s: { sigma: number; alpha: number; beta: number } = DECISION_SPRT): number {
  if (!(edge > 0) || !(perYear > 0)) return Infinity;
  return waldExpectedN({ mu0: 0, mu1: edge, sigma: s.sigma, alpha: s.alpha, beta: s.beta }).h1 / perYear;
}

export interface DecisionGrid {
  edges: number[];
  rates: number[];
  /** years[j][i] for rate j og edge i */
  years: number[][];
}

export function decisionGrid(nEdge = 37, nRate = 37, edge: [number, number] = [0.01, 0.1], rate: [number, number] = [10, 100]): DecisionGrid {
  const lin = (n: number, [a, b]: [number, number]) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  const edges = lin(nEdge, edge);
  const rates = lin(nRate, rate);
  return { edges, rates, years: rates.map((r) => edges.map((e) => yearsToDecision(e, r))) };
}

/** Kandidater, der kan placeres som frekvenslinjer på beslutningstids-overfladen (R-enhed med en rate). */
export function candidateRates(list: LabCandidate[]): { id: string; perYear: number }[] {
  return list
    .filter((c) => c.unit === "R" && typeof c.progress.perYear === "number" && c.progress.perYear > 0)
    .map((c) => ({ id: c.id, perYear: c.progress.perYear as number }));
}

/** Antal år: "0.8 years", "6.6 years", "41 years", "1,800 years". */
export function yearsText(y: number): string {
  if (!Number.isFinite(y)) return "–";
  if (y.toFixed(1) === "1.0") return "1 year";
  if (y < 10) return `${y.toFixed(1)} years`;
  return `${Math.round(y).toLocaleString("en-US")} years`;
}

// ── Forløb: strømmens historik før forseglingen ──────────────────────────────
/** Kun en kandidat, der ER en strøm på overfladen (R4-T15 → T15). X1 og andre C1-ændringer har ingen egen strøm → -1. */
export function sealedStreamOf(id: string, streams: { id: string }[]): number {
  const m = /^R4-(T\d\d)$/.exec(id);
  return m ? streams.findIndex((s) => s.id === m[1]) : -1;
}

/** Forklaringen i Forløb, når en kandidat ikke har en strøm på overfladen. */
export function noStreamText(id: string): string {
  return isC1Change(id)
    ? `${id} has no stream of its own on the Sharpe surface (it is a change to C1), so there is no history before the seal to show here.`
    : `${id} has no stream on the Sharpe surface, so there is no history before the seal to show here.`;
}

/** "2026-10" + k måneder → "YYYY-MM". */
export function addMonths(ym: string, k: number): string {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export interface PreSeal {
  /** Måneder: overfladens måneder + en tom forward-del til og med forseglingsmåneden + `ahead` måneder */
  x: string[];
  /** Strømmens Sharpe; null fra forseglingsmåneden og frem (forward-delen tegnes ikke herfra) */
  stream: (number | null)[];
  /** Kontrollen (C1 som i dag) som reference, samme regel; null hvis den mangler */
  ctrl: (number | null)[] | null;
  /** Indeks for forseglingsmåneden i x */
  sealAt: number;
}

/**
 * Kun visning: Quants rullende 12-mdrs Sharpe for strømmen, afskåret ved forseglingsmåneden, med en tom del til højre.
 * Ingen nye tal regnes; værdierne kommer uændret fra lab-surface.json.
 */
export function preSealSeries(data: Pick<SurfaceData, "months" | "streams" | "sharpe12">, row: number, sealedUtc: string, ahead = 12): PreSeal | null {
  const n = data.months.length;
  if (row < 0 || row >= data.streams.length || !n) return null;
  const sealMonth = sealedUtc.slice(0, 7);
  const last = data.months[n - 1];
  const end = addMonths(sealMonth > last ? sealMonth : last, ahead);
  const x = [...data.months];
  while (x[x.length - 1] < end) x.push(addMonths(x[x.length - 1], 1));
  let sealAt = x.findIndex((m) => m >= sealMonth);
  if (sealAt < 0) sealAt = x.length - 1;
  const cut = (r: (number | null)[]) => x.map((m, i) => (i < n && m < sealMonth ? r[i] : null));
  const c = c1Row(data.streams);
  return { x, stream: cut(data.sharpe12[row]), ctrl: c >= 0 && c !== row ? cut(data.sharpe12[c]) : null, sealAt };
}

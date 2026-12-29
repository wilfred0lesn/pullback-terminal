// LAB: rene visningshjælpere (ingen I/O). Her regnes KUN det, der skal tegnes: enheder, grænser,
// placering på skalaer og ventetid. Status og begrundelse kommer altid fra Quant.

import { labEnglish } from "@/lib/lab/english";
import { BUSY_TEXT } from "@/lib/politeFetch";
import type { CsvCell } from "@/lib/screens";
import { parseLabList, type LabCandidate, type LabSprt, type LabStatus, type LabUnit } from "./types";

export const UNIT_LABEL: Record<LabUnit, string> = { R: "R", pct_month: "%/month" };

/** Enheden med sit forbehold: månedstallene er skaleret til 10% udsving om året og er ikke kontoens afkast. CSV bruger UNIT_LABEL. */
export const UNIT_FULL: Record<LabUnit, string> = { R: "R", pct_month: "%/month at 10% vol" };

export const STATUS_LABEL: Record<LabStatus, string> = {
  skygge: "In test",
  godkendt: "Approved",
  afvist: "Rejected",
};

const ORDER: Record<LabStatus, number> = { skygge: 0, godkendt: 1, afvist: 2 };

/** Aktive kandidater først, derefter godkendte og afviste. Ellers bevares Quants rækkefølge. */
export function sortCandidates(list: LabCandidate[]): LabCandidate[] {
  return list.map((c, i) => [c, i] as const).sort((a, b) => ORDER[a[0].status] - ORDER[b[0].status] || a[1] - b[1]).map(([c]) => c);
}

/** Afrund og fjern "-0", så et tal tæt på nul aldrig vises med minus. */
function fixed(x: number, d: number): string {
  const s = x.toFixed(d);
  return Number(s) === 0 ? (0).toFixed(d) : s;
}

/** Tal uden enhed med fortegn: t-værdier og log-LR. */
export function fmtSigned(x: number, d = 2): string {
  const s = fixed(x, d);
  return `${Number(s) > 0 ? "+" : ""}${s}`;
}

/** Hvad én observation hedder for kandidaten (ental, flertal). */
export function obsWords(c: Pick<LabCandidate, "metric" | "unit">): [string, string] {
  if (c.unit === "pct_month") return ["month", "months"];
  return c.metric === "paired" ? ["pair", "pairs"] : ["trade", "trades"];
}

export const obsWord = (c: Pick<LabCandidate, "metric" | "unit">, n: number) => obsWords(c)[Math.round(n) === 1 ? 0 : 1];

/** Walds grænser: under B accepteres μ0, over A accepteres μ1 (samme formel som Quants forward-monitor). */
export function bounds(s: LabSprt): { lower: number; upper: number } {
  return { upper: Math.log((1 - s.beta) / s.alpha), lower: Math.log(s.beta / (1 - s.alpha)) };
}

/** Log-LR nu: Quants præcise tal, hvis det er med, ellers summen af tilvæksterne ud fra n og gennemsnittet (eksakt uden klipning). */
export function llrOf(c: LabCandidate): { value: number; exact: boolean } | null {
  const s = c.rule.sprt;
  if (!s) return null;
  if (typeof c.progress.llr === "number") return { value: c.progress.llr, exact: true };
  const k = (s.mu1 - s.mu0) / (s.sigma * s.sigma);
  return { value: c.progress.n * k * (c.est.mean - (s.mu0 + s.mu1) / 2), exact: false };
}

/** Walds tilnærmelse af forventet antal observationer fra start til en afgørelse, under μ0 og under μ1. */
export function waldExpectedN(s: LabSprt): { h0: number; h1: number } {
  const { lower: B, upper: A } = bounds(s);
  const k = (s.mu1 - s.mu0) / (s.sigma * s.sigma);
  const ez0 = k * (s.mu0 - (s.mu0 + s.mu1) / 2);
  const ez1 = k * (s.mu1 - (s.mu0 + s.mu1) / 2);
  return { h0: (s.alpha * A + (1 - s.alpha) * B) / ez0, h1: ((1 - s.beta) * A + s.beta * B) / ez1 };
}

export function perYearOf(c: LabCandidate): number | null {
  return c.progress.perYear ?? (c.unit === "pct_month" ? 12 : null);
}

/** Heltal med komma mellem tusinder: 5627 → "5,627". */
export function fmtCount(x: number): string {
  return Math.round(x).toLocaleString("en-US");
}

/** "about 7 months", "about 2.3 years", "about 469 years", eller null uden en rate. */
export function durationText(obs: number, perYear: number | null): string | null {
  if (!perYear || !(obs >= 0)) return null;
  const years = obs / perYear;
  const months = Math.max(1, Math.round(years * 12));
  if (years < 1) return `about ${months} ${months === 1 ? "month" : "months"}`;
  if (years.toFixed(1) === "1.0") return "about 1 year";
  if (years < 10) return `about ${years.toFixed(1)} years`;
  return `about ${fmtCount(years)} years`;
}

/** Ærlig tekst om, hvor langt der er til en afgørelse. */
export function waitText(c: LabCandidate): string {
  const { n, nChanged, looksUsed, nextLookAt } = c.progress;
  const rate = perYearOf(c);
  if (c.status !== "skygge")
    return n === 0
      ? "Decided at registration, before there was any new data."
      : `Decided after ${n} ${obsWord(c, n)}. The numbers here do not change the decision.`;
  const s = c.rule.sprt;
  if (s) {
    const e = waldExpectedN(s);
    const avg = Math.round((e.h0 + e.h1) / 2);
    const same = Math.abs(e.h0 - e.h1) < 0.5;
    const nText = same
      ? `about ${fmtCount(avg)} ${obsWord(c, avg)}`
      : `about ${fmtCount(e.h0)} ${obsWord(c, e.h0)} if μ0 is true, and about ${fmtCount(e.h1)} if μ1 is true,`;
    const longest = durationText(Math.max(e.h0, e.h1), rate);
    return (
      `The test can end after any new ${obsWords(c)[0]}, but a decision typically takes ${nText} from the start` +
      (longest ? ` (${longest})` : "") +
      `. That is an average; it can be shorter or much longer. So far: ${n} ${obsWord(c, n)}.`
    );
  }
  const left = Math.max(0, nextLookAt - n);
  const dur = durationText(left, rate);
  const parts = [
    left > 0
      ? `Next decision at n = ${nextLookAt}: ${left} ${obsWord(c, left)} to go${dur ? ` (${dur})` : ""}.`
      : `The next decision is reached (n = ${n}); Quant updates the status at the next run.`,
  ];
  if (c.rule.minChanged !== undefined && nChanged !== undefined && nChanged < c.rule.minChanged)
    parts.push(`Also needs at least ${c.rule.minChanged} changed exits (now ${nChanged}).`);
  parts.push(`Looks used: ${looksUsed} of ${c.rule.maxLooks}.`);
  if (!rate) parts.push("The trade rate is not given, so the wait cannot be shown in years.");
  return parts.join(" ");
}

/**
 * Det n, hvor Quants seneste kig blev afgjort. Quants eget tal (progress.lastLookN) bruges først. Mangler det,
 * udledes n kun, når det er entydigt: første kig er ved minPairs, og for en kandidat i skygge ligger kiggene
 * med fast afstand op til nextLookAt. Ellers null.
 */
export function lastLookAt(c: LabCandidate): number | null {
  const { looksUsed, nextLookAt, lastLookN } = c.progress;
  if (typeof lastLookN === "number") return lastLookN;
  const first = c.rule.minPairs;
  if (c.rule.sprt || looksUsed < 1 || first === undefined) return null;
  if (looksUsed === 1) return first;
  if (c.status !== "skygge") return null;
  const step = (nextLookAt - first) / looksUsed;
  return Number.isInteger(step) && step > 0 ? nextLookAt - step : null;
}

/** Hvornår Quants begrundelse gælder, så den ikke ser ud til at modsige de nyere tal under den. */
export function reasonWhen(c: LabCandidate): string {
  const { n, looksUsed } = c.progress;
  if (c.rule.sprt) return `at n = ${n}`;
  if (looksUsed < 1) return `before the first look (n = ${n})`;
  const at = lastLookAt(c);
  const look = at !== null ? `at look ${looksUsed} (n = ${at})` : `at the latest decided look (look ${looksUsed})`;
  return at === n ? look : `${look} · the numbers below are from now (n = ${n})`;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Placering (0–1) på t-skalaen: værdi, nul og grænsen. Skalaen udvides, hvis t ligger uden for ±3. */
export function tScale(t: number, threshold: number): { pos: number; zero: number; limit: number; lo: number; hi: number } {
  const lo = Math.min(-3, t - 0.5);
  const hi = Math.max(3, threshold + 0.5, t + 0.5);
  const at = (x: number) => clamp01((x - lo) / (hi - lo));
  return { pos: at(t), zero: at(0), limit: at(threshold), lo, hi };
}

/** Placering (0–1) af log-LR mellem den nedre (B) og øvre (A) grænse. */
export function llrScale(llr: number, lower: number, upper: number): { pos: number; zero: number; outside: boolean } {
  const at = (x: number) => clamp01((x - lower) / (upper - lower));
  return { pos: at(llr), zero: at(0), outside: llr <= lower || llr >= upper };
}

export function statusCounts(list: LabCandidate[]): Record<LabStatus, number> {
  const out: Record<LabStatus, number> = { skygge: 0, godkendt: 0, afvist: 0 };
  for (const c of list) out[c.status]++;
  return out;
}

/** Alle kandidater som CSV-rækker (komma som decimaltegn sættes af toCsv). */
export function labCsvRows(list: LabCandidate[]): { header: string[]; rows: CsvCell[][] } {
  return {
    header: [
      "Candidate",
      "Status",
      "Metric",
      "Unit",
      "n",
      "Changed",
      "Looks used",
      "Max looks",
      "Next look at",
      "Average",
      "SE",
      "t",
      "log-LR",
      "Sealed (UTC)",
      "sha256",
      "Reason",
    ],
    rows: list.map((c) => [
      c.id,
      STATUS_LABEL[c.status],
      c.metric,
      UNIT_LABEL[c.unit],
      c.progress.n,
      c.progress.nChanged ?? null,
      c.progress.looksUsed,
      c.rule.maxLooks,
      c.progress.nextLookAt,
      c.est.mean,
      c.est.se,
      c.est.t,
      llrOf(c)?.value ?? null,
      c.sealedUtc,
      c.sealHash,
      c.reason,
    ]),
  };
}

export type LabLoad =
  | { state: "ok"; candidates: LabCandidate[]; bad: number; asOf: string | null }
  /** Quant har endnu ikke udgivet status (tom pladsholder) */
  | { state: "none" }
  | { state: "error"; error: string };

/** Svar fra GET /api/lab → det, skærmen viser. Kandidaterne valideres også her, så en forkert form aldrig vælter skærmen. */
export function labLoadFrom(status: number, body: unknown): LabLoad {
  const b = (body && typeof body === "object" ? body : null) as { ok?: unknown; asOf?: unknown; candidates?: unknown; bad?: unknown; error?: unknown } | null;
  if (status === 429) return { state: "error", error: BUSY_TEXT };
  if (status === 401) return { state: "error", error: "Your session has expired. Sign in again." };
  if (!b || b.ok !== true)
    return { state: "error", error: typeof b?.error === "string" ? b.error : `The Lab status could not be loaded (${status}).` };
  const { candidates, bad } = parseLabList(b.candidates);
  const total = bad + (typeof b.bad === "number" && b.bad > 0 ? b.bad : 0);
  const asOf = typeof b.asOf === "string" && b.asOf ? b.asOf : null;
  if (!asOf && !candidates.length && !total) return { state: "none" };
  // Status-filen er skrevet på dansk; teksterne oversættes her, før de vises eller hentes som CSV
  return { state: "ok", candidates: candidates.map((c) => ({ ...c, change: labEnglish(c.change), origin: labEnglish(c.origin), reason: labEnglish(c.reason) })), bad: total, asOf };
}

/** log-LR-sti fra historikken, men kun når der er ét punkt pr. observation (ellers kan den ikke regnes ærligt). */
export function llrPath(c: LabCandidate): number[] | null {
  const s = c.rule.sprt;
  const h = c.history ?? [];
  if (!s || h.length < 2 || h.length !== c.progress.n) return null;
  const k = (s.mu1 - s.mu0) / (s.sigma * s.sigma);
  return h.map((p, i) => (i + 1) * k * (p.cumMean - (s.mu0 + s.mu1) / 2));
}

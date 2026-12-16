// LAB: rene visningshjælpere (ingen I/O). Her regnes KUN det, der skal tegnes: enheder, grænser,
// placering på skalaer og ventetid. Status og begrundelse kommer altid fra Quant.

import { BUSY_TEXT } from "@/lib/politeFetch";
import type { CsvCell } from "@/lib/screens";
import { parseLabList, type LabCandidate, type LabSprt, type LabStatus, type LabUnit } from "./types";

export const UNIT_LABEL: Record<LabUnit, string> = { R: "R", pct_month: "%/md" };

export const STATUS_LABEL: Record<LabStatus, string> = {
  skygge: "SKYGGE",
  godkendt: "GODKENDT",
  afvist: "AFVIST",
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

const UNIT_DIGITS: Record<LabUnit, number> = { R: 3, pct_month: 2 };

/** Tal med enhed og fortegn: "+0.021R", "-0.035R", "+0.55 %/md". */
export function fmtVal(x: number, unit: LabUnit, sign = true): string {
  const s = fixed(x, UNIT_DIGITS[unit]);
  const p = sign && Number(s) > 0 ? "+" : "";
  return unit === "R" ? `${p}${s}R` : `${p}${s} %/md`;
}

/** Tal uden enhed med fortegn: t-værdier og log-LR. */
export function fmtSigned(x: number, d = 2): string {
  const s = fixed(x, d);
  return `${Number(s) > 0 ? "+" : ""}${s}`;
}

/** Hvad én observation hedder for kandidaten (ental, flertal). */
export function obsWords(c: Pick<LabCandidate, "metric" | "unit">): [string, string] {
  if (c.unit === "pct_month") return ["måned", "måneder"];
  return c.metric === "paired" ? ["par", "par"] : ["handel", "handler"];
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

/** Heltal med mellemrum som tusindtalsskille: 5627 → "5 627". */
export function fmtCount(x: number): string {
  return Math.round(x).toLocaleString("en-US").replace(/,/g, " ");
}

/** "ca. 7 mdr.", "ca. 2.3 år", "ca. 469 år", eller null uden en rate. */
export function durationText(obs: number, perYear: number | null): string | null {
  if (!perYear || !(obs >= 0)) return null;
  const years = obs / perYear;
  if (years < 1) return `ca. ${Math.max(1, Math.round(years * 12))} mdr.`;
  if (years < 10) return `ca. ${years.toFixed(1)} år`;
  return `ca. ${fmtCount(years)} år`;
}

/** Ærlig tekst om, hvor langt der er til en afgørelse. */
export function waitText(c: LabCandidate): string {
  const { n, nChanged, looksUsed, nextLookAt } = c.progress;
  const rate = perYearOf(c);
  if (c.status !== "skygge")
    return n === 0
      ? "Afgjort ved registrering, før der var forward-data."
      : `Afgjort efter ${n} ${obsWord(c, n)}. Tallene her ændrer ikke afgørelsen.`;
  const s = c.rule.sprt;
  if (s) {
    const e = waldExpectedN(s);
    const avg = Math.round((e.h0 + e.h1) / 2);
    const same = Math.abs(e.h0 - e.h1) < 0.5;
    const nText = same
      ? `ca. ${fmtCount(avg)} ${obsWord(c, avg)}`
      : `ca. ${fmtCount(e.h0)} ${obsWord(c, e.h0)}, hvis μ0 er sand, og ca. ${fmtCount(e.h1)}, hvis μ1 er sand`;
    const longest = durationText(Math.max(e.h0, e.h1), rate);
    return (
      `Testen kan afgøres efter hver ny ${obsWords(c)[0]}, men en afgørelse kræver typisk ${nText} fra start` +
      (longest ? ` (${longest})` : "") +
      `. Indtil videre: ${n} ${obsWord(c, n)}. Det er et gennemsnit; det kan tage både kortere og meget længere.`
    );
  }
  const left = Math.max(0, nextLookAt - n);
  const dur = durationText(left, rate);
  const parts = [
    left > 0
      ? `Næste beslutning ved n = ${nextLookAt}: mangler ${left} ${obsWord(c, left)}${dur ? ` (${dur})` : ""}.`
      : `Næste beslutning er nået (n = ${n}); Quant opdaterer status ved næste kørsel.`,
  ];
  if (c.rule.minChanged !== undefined && nChanged !== undefined && nChanged < c.rule.minChanged)
    parts.push(`Kræver også mindst ${c.rule.minChanged} ændrede exits (nu ${nChanged}).`);
  parts.push(`Kig brugt: ${looksUsed} af ${c.rule.maxLooks}.`);
  if (!rate) parts.push("Handelsraten er ikke oplyst, så ventetiden kan ikke vises i år.");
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
  if (c.rule.sprt) return `ved n = ${n}`;
  if (looksUsed < 1) return `før første kig (n = ${n})`;
  const at = lastLookAt(c);
  const look = at !== null ? `ved kig ${looksUsed} (n = ${at})` : `ved seneste afgjorte kig (kig ${looksUsed})`;
  return at === n ? look : `${look} · tallene herunder er fra nu (n = ${n})`;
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
      "Kandidat",
      "Status",
      "Metrik",
      "Enhed",
      "n",
      "Ændrede",
      "Kig brugt",
      "Maks. kig",
      "Næste kig ved",
      "Gennemsnit",
      "SE",
      "t",
      "log-LR",
      "Forseglet (UTC)",
      "sha256",
      "Begrundelse",
    ],
    rows: list.map((c) => [
      c.id,
      c.status,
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
  if (status === 401) return { state: "error", error: "Sessionen er udløbet. Log ind igen." };
  if (!b || b.ok !== true)
    return { state: "error", error: typeof b?.error === "string" ? b.error : `Kunne ikke hente LAB-status (${status}).` };
  const { candidates, bad } = parseLabList(b.candidates);
  const total = bad + (typeof b.bad === "number" && b.bad > 0 ? b.bad : 0);
  const asOf = typeof b.asOf === "string" && b.asOf ? b.asOf : null;
  if (!asOf && !candidates.length && !total) return { state: "none" };
  return { state: "ok", candidates, bad: total, asOf };
}

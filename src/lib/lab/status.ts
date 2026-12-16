// LAB: fra research/lab-status.json (skrevet af Quants scripts/lab-evaluate.ts) til API-svaret. Ren logik, enhedstestes.
// Filen valideres med frontends parseLabList, så en forkert kandidat tælles i `bad` i stedet for at give 500.
import { parseLabList, type LabCandidate } from "./types";

export interface LabResponse {
  ok: true;
  asOf: string | null;
  candidates: LabCandidate[];
  /** Antal poster i filen, der ikke havde LAB-kontraktens form (udelades ved 0) */
  bad?: number;
}

const ASOF_RE = /^\d{4}-\d{2}-\d{2}([T ][0-9:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
export const validAsOf = (v: unknown): string | null => (typeof v === "string" && v.length <= 40 && ASOF_RE.test(v) && Number.isFinite(Date.parse(v)) ? v : null);

/**
 * Filens indhold → svar. Accepterer {asOf, candidates: [...]} eller en bar liste af kandidater.
 * Mangler filen (null/undefined): tomt svar. Anden form på øverste niveau: tomt svar med bad = 1.
 */
export function labResponse(raw: unknown): LabResponse {
  const empty: LabResponse = { ok: true, asOf: null, candidates: [] };
  if (raw === null || raw === undefined) return empty;
  let list: unknown;
  let asOf: string | null = null;
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "object" && Array.isArray((raw as { candidates?: unknown }).candidates)) {
    list = (raw as { candidates: unknown[] }).candidates;
    asOf = validAsOf((raw as { asOf?: unknown }).asOf);
  } else return { ...empty, bad: 1 };
  const { candidates, bad } = parseLabList(list);
  return bad > 0 ? { ok: true, asOf, candidates, bad } : { ok: true, asOf, candidates };
}

// LAB-overflade: fra research/lab-surface.json (skrevet af Quant) til GET /api/lab/surface. Ren logik, enhedstestes.
// Form: {asOf, months: "YYYY-MM"[], streams: {id, family, label}[], sharpe12: (number|null)[][]},
// hvor sharpe12[i] er strøm i's rullende 12-måneders Sharpe pr. måned (samme længde som months).
import { validAsOf } from "./status";

export interface SurfaceStream {
  id: string;
  family: string;
  label: string;
}

export interface SurfaceResponse {
  ok: true;
  asOf: string | null;
  months: string[];
  streams: SurfaceStream[];
  sharpe12: (number | null)[][];
  /** Antal strømme (eller hele filen = 1), der blev afvist; udelades ved 0 */
  bad?: number;
}

export const SURFACE_MAX_MONTHS = 1200;
export const SURFACE_MAX_STREAMS = 500;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TEXT_MAX = 120;

const text = (v: unknown, max = TEXT_MAX): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

function validStream(x: unknown): SurfaceStream | null {
  if (!x || typeof x !== "object") return null;
  const s = x as Record<string, unknown>;
  if (!text(s.id, 64) || !text(s.family, 64) || !text(s.label)) return null;
  return { id: s.id, family: s.family, label: s.label };
}

function validRow(x: unknown, n: number): (number | null)[] | null {
  if (!Array.isArray(x) || x.length !== n) return null;
  const row: (number | null)[] = [];
  for (const v of x) {
    if (v === null) row.push(null);
    else if (typeof v === "number" && Number.isFinite(v)) row.push(v);
    else return null;
  }
  return row;
}

/**
 * Filens indhold → svar. Manglende fil (null/undefined) → tomme lister.
 * Forkert form på øverste niveau, ugyldige måneder eller sharpe12.length ≠ streams.length → tomme lister og bad = 1.
 * En enkelt ugyldig strøm (forkert id/label, eller en række med forkert længde/ikke-tal) fjernes sammen med sin række og tælles i bad.
 */
export function surfaceResponse(raw: unknown): SurfaceResponse {
  const empty: SurfaceResponse = { ok: true, asOf: null, months: [], streams: [], sharpe12: [] };
  if (raw === null || raw === undefined) return empty;
  if (typeof raw !== "object" || Array.isArray(raw)) return { ...empty, bad: 1 };
  const r = raw as Record<string, unknown>;
  const { months, streams, sharpe12 } = r;
  if (!Array.isArray(months) || !Array.isArray(streams) || !Array.isArray(sharpe12)) return { ...empty, bad: 1 };
  if (months.length > SURFACE_MAX_MONTHS || streams.length > SURFACE_MAX_STREAMS) return { ...empty, bad: 1 };
  if (!months.every((m) => typeof m === "string" && MONTH_RE.test(m))) return { ...empty, bad: 1 };
  // Månederne skal være stigende og unikke, ellers giver kolonnerne ingen mening
  for (let i = 1; i < months.length; i++) if (!((months[i - 1] as string) < (months[i] as string))) return { ...empty, bad: 1 };
  if (sharpe12.length !== streams.length) return { ...empty, bad: 1 };
  const asOf = validAsOf(r.asOf);
  const outStreams: SurfaceStream[] = [];
  const outRows: (number | null)[][] = [];
  const seen = new Set<string>();
  let bad = 0;
  for (let i = 0; i < streams.length; i++) {
    const s = validStream(streams[i]);
    const row = validRow(sharpe12[i], months.length);
    if (!s || !row || seen.has(s.id)) {
      bad++;
      continue;
    }
    seen.add(s.id);
    outStreams.push(s);
    outRows.push(row);
  }
  const res: SurfaceResponse = { ok: true, asOf, months: months as string[], streams: outStreams, sharpe12: outRows };
  return bad > 0 ? { ...res, bad } : res;
}

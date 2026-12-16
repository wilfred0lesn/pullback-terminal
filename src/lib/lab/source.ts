// LAB-kilde: vælger mellem den bundtede research-fil og en række i Supabase `snapshots` ("lab_status"/"lab_surface"),
// så nye LAB-tal kan lægges op (scripts/lab-publish.ts) uden et nyt deploy. Ren logik uden server-afhængigheder,
// så den kan enhedstestes; selve databasekaldet sendes ind (se ./store.ts).
//
// Regler: rækken bruges kun, hvis den findes, valideres helt uden fejl (bad udeladt), har en asOf og ikke er ældre
// end filens asOf. Ellers bruges filen. Databasefejl giver også filen (aldrig 500 pga. LAB).

export interface LabRow {
  payload: unknown;
}

export type LabSourceName = "db" | "file";

interface Validated {
  asOf: string | null;
  bad?: number;
}

const ts = (s: string) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);

/** Vælg svar ud fra filens (validerede) indhold og rækken. Ens asOf: rækken vinder (en senere udgivelse samme dag). */
export function pickLab<T extends Validated>(fileBody: T, row: LabRow | null | undefined, validate: (raw: unknown) => T): { body: T; source: LabSourceName } {
  if (!row || row.payload === null || row.payload === undefined) return { body: fileBody, source: "file" };
  const rowBody = validate(row.payload);
  if (rowBody.bad !== undefined || rowBody.asOf === null) return { body: fileBody, source: "file" };
  if (fileBody.asOf !== null && !(ts(rowBody.asOf) >= ts(fileBody.asOf))) return { body: fileBody, source: "file" };
  return { body: rowBody, source: "db" };
}

export const LAB_TTL_MS = 5 * 60_000;
/** Efter en databasefejl prøves igen hurtigere end den normale TTL */
export const LAB_ERROR_TTL_MS = 60_000;

export interface LabSource<T> {
  get(): Promise<{ body: T; source: LabSourceName }>;
}

/**
 * Kort cache i processen (pr. serverinstans) med single-flight: samtidige forespørgsler deler ét databasekald.
 * fetchRow må kaste; så bruges filen og der prøves igen efter errorTtlMs.
 */
export function createLabSource<T extends Validated>(opts: {
  file: unknown;
  validate: (raw: unknown) => T;
  fetchRow: () => Promise<LabRow | null>;
  ttlMs?: number;
  errorTtlMs?: number;
  now?: () => number;
  onError?: (err: unknown) => void;
}): LabSource<T> {
  const { validate, fetchRow, ttlMs = LAB_TTL_MS, errorTtlMs = LAB_ERROR_TTL_MS, now = Date.now, onError } = opts;
  const fileBody = validate(opts.file);
  let cached: { at: number; ttl: number; value: { body: T; source: LabSourceName } } | null = null;
  let pending: Promise<{ body: T; source: LabSourceName }> | null = null;

  return {
    get() {
      if (pending) return pending;
      if (cached && now() - cached.at < cached.ttl) return Promise.resolve(cached.value);
      pending = (async () => {
        let ttl = ttlMs;
        let value: { body: T; source: LabSourceName };
        try {
          value = pickLab(fileBody, await fetchRow(), validate);
        } catch (err) {
          onError?.(err);
          ttl = errorTtlMs;
          value = { body: fileBody, source: "file" };
        }
        cached = { at: now(), ttl, value };
        return value;
      })().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}

/**
 * JSON med sorterede objektnøgler (rekursivt; arrays bevarer rækkefølgen). Til at sammenligne en række med filen:
 * Postgres jsonb gemmer objektnøgler i sin egen rækkefølge, så JSON.stringify direkte giver falske forskelle.
 */
export function canonJson(x: unknown): string {
  return JSON.stringify(x, (_k, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : val,
  );
}

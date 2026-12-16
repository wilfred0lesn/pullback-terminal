// LAB fra Supabase `snapshots` med den bundtede research-fil som fallback (regler i ./source.ts).
// Server-only: bruger secret key via ../store. Rækkerne skrives kun af scripts/lab-publish.ts.
import "server-only";

import labStatusFile from "../../../research/lab-status.json";
import labSurfaceFile from "../../../research/lab-surface.json";
import { db, hasDb, must } from "../store";
import { createLabSource, type LabRow } from "./source";
import { labResponse } from "./status";
import { surfaceResponse } from "./surface";

export const LAB_ROW_IDS = { status: "lab_status", surface: "lab_surface" } as const;

function rowFetcher(id: string): () => Promise<LabRow | null> {
  return async () => {
    if (!hasDb()) return null;
    return must(await db().from("snapshots").select("payload").eq("id", id).maybeSingle(), `lab ${id}`) as LabRow | null;
  };
}

const logError = (what: string) => (err: unknown) => console.error(`LAB ${what}: bruger den bundtede fil`, err instanceof Error ? err.message : err);

export const labStatusSource = createLabSource({
  file: labStatusFile as unknown,
  validate: labResponse,
  fetchRow: rowFetcher(LAB_ROW_IDS.status),
  onError: logError(LAB_ROW_IDS.status),
});

export const labSurfaceSource = createLabSource({
  file: labSurfaceFile as unknown,
  validate: surfaceResponse,
  fetchRow: rowFetcher(LAB_ROW_IDS.surface),
  onError: logError(LAB_ROW_IDS.surface),
});

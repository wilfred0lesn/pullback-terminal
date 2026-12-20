import "server-only";

import { readFile } from "node:fs/promises";
import { localDataPath } from "../localdir";
import { db, hasDb, must } from "../store";
import { parseUsage, type TokenUsage } from "./usage";

/** Rækken "token_usage" (lagt op med scripts/token-usage.ts --yes). null = ikke lagt op endnu eller ugyldig. */
export async function getTokenUsage(): Promise<TokenUsage | null> {
  if (!hasDb()) return readFile(localDataPath("token-usage.json"), "utf8").then((s) => parseUsage(JSON.parse(s)), () => null);
  const row = must(await db().from("snapshots").select("payload").eq("id", "token_usage").maybeSingle(), "token usage");
  return parseUsage(row?.payload);
}

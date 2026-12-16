// Lokal udvikling uden database: aktiedata fra .data/equity.json ({ snapshot, bars }).
import "server-only";

import { existsSync, readFileSync, statSync } from "node:fs";
import { localDataPath } from "../localdir";
import type { EqBar, EqSnapshot } from "./types";

interface LocalEquity {
  snapshot: EqSnapshot | null;
  bars: Record<string, EqBar[]>;
}

let cache: { mtime: number; data: LocalEquity } | null = null;

function read(): LocalEquity {
  const file = localDataPath("equity.json");
  if (!existsSync(file)) return { snapshot: null, bars: {} };
  const mtime = statSync(file).mtimeMs;
  if (cache && cache.mtime === mtime) return cache.data;
  let data: LocalEquity = { snapshot: null, bars: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<LocalEquity>;
    const s = raw.snapshot;
    data = {
      snapshot: s && s.v === 1 && Array.isArray(s.rows) ? s : null,
      bars: raw.bars && typeof raw.bars === "object" ? raw.bars : {},
    };
  } catch {
    // ødelagt fil: opfør dig som om der ingen data er
  }
  cache = { mtime, data };
  return data;
}

export function localEqSnapshot(): EqSnapshot | null {
  return read().snapshot;
}

export function localEqBars(sym: string): EqBar[] {
  const b = read().bars[sym];
  return Array.isArray(b) ? b : [];
}

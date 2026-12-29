// Regnestykkerne bag dialogernes felter. De ligger for sig, så de kan prøves uden en skærm.
import type { AccountSettings } from "@/lib/config";
import type { OpenPosition } from "@/lib/derive";
import { bare } from "../terminal/model";
import type { CLOSE_REASONS } from "../storedText";
import { parseMoney, parseNumber } from "./parse";

/** Hvad lukkedialogen er udfyldt med. En handel uden stop kan ikke være stoppet ud, så den får kursen nu. */
export function closeStart(p: OpenPosition): { px: number; stopHit: boolean; reason: (typeof CLOSE_REASONS)[number] } {
  const stopHit = p.status === "stop" && !bare(p);
  return {
    px: stopHit ? p.t.stop_px : (p.nowPx ?? p.t.entry_px),
    stopHit,
    reason: stopHit ? "Stop-loss" : p.status === "exit" ? (/^(Tidsstop|Time stop)/.test(p.why) ? "Tidsstop" : "Model-exit") : "Manuel",
  };
}

/** Kontoens tal som tekst i felterne */
export const settingsText = (a: AccountSettings) => ({
  balance: a.balance.toFixed(2),
  acctSize: String(a.acctSize),
  targetPct: String(a.targetPct),
  maxLossPct: String(a.maxLossPct),
  dayLossPct: String(a.dayLossPct),
  safetyUsd: String(a.safetyUsd),
  kCush: String(Math.round(a.kCush * 1000) / 10),
  capPct: String(Math.round(a.capPct * 10000) / 100),
  lotStep: String(a.lotStep),
  maxOpen: String(a.maxOpen),
});
export type SettingsText = ReturnType<typeof settingsText>;

const READ: Record<keyof SettingsText, (s: string) => number> = {
  balance: parseMoney,
  acctSize: parseMoney,
  targetPct: parseNumber,
  maxLossPct: parseNumber,
  dayLossPct: parseNumber,
  safetyUsd: parseMoney,
  kCush: (s) => parseNumber(s) / 100,
  capPct: (s) => parseNumber(s) / 100,
  lotStep: parseNumber,
  maxOpen: (s) => Math.round(parseNumber(s)),
};

/** Kun de felter, der er rettet: et urørt felt må hverken afrundes eller overskrive det, MT5 har meldt imens. null = et rettet felt er ikke et tal. */
export function settingsPatch(before: SettingsText, now: SettingsText): Partial<Record<keyof SettingsText, number>> | null {
  const out: Partial<Record<keyof SettingsText, number>> = {};
  for (const k of Object.keys(READ) as (keyof SettingsText)[]) {
    if (now[k] === before[k]) continue;
    const v = READ[k](now[k]);
    if (!Number.isFinite(v)) return null;
    out[k] = v;
  }
  return out;
}

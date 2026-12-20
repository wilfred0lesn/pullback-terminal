// HM-SEC1: vagt for close-cron. Vercel Cron kører i UTC og kender ikke sommertid.
// 21:07 UTC er 17:07 New York om sommeren (efter 17:00-close), men 16:07 New York om vinteren — altså FØR close.
// En FX-kørsel før dagens close kan ikke gøre dagens bar endelig og bruger kun credits; den springes over.
// Aktie-slots ("aktier-*") er ikke omfattet: det amerikanske aktiemarked lukker 16:00 New York.
import { nyParts } from "./time";

const CLOSE_SLOTS = new Set(["close-sommertid", "close-vintertid"]);

/** Skal denne cron-kørsel springes over, fordi dagens 17:00 New York-close ikke er passeret endnu? */
export function skipBeforeNyClose(slot: string, nowMs: number): boolean {
  if (!CLOSE_SLOTS.has(slot)) return false;
  const { hh } = nyParts(nowMs);
  return hh < 17;
}

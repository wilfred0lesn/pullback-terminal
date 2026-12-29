"use client";

import { useSyncExternalStore } from "react";

// Ét ur for hele siden. Serveren og første visning har ingen tid, så de altid er ens.
let at = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const subs = new Set<() => void>();
function sub(f: () => void) {
  subs.add(f);
  if (!timer) {
    at = Date.now();
    timer = setInterval(() => {
      at = Date.now();
      subs.forEach((g) => g());
    }, 1000);
  }
  return () => {
    subs.delete(f);
    if (!subs.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
/** Tiden nu, eller null før siden er i gang */
export const useNow = (): number | null => useSyncExternalStore(sub, () => (at ||= Date.now()), () => 0) || null;

"use client";

import { useSyncExternalStore } from "react";

// Er fanen synlig? Bruges til at sætte polling på pause, mens fanen ligger skjult i baggrunden,
// så en glemt fane ikke bliver ved med at kalde serverens API.
const subscribe = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};

export function useTabVisible(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.visibilityState !== "hidden",
    () => true,
  );
}

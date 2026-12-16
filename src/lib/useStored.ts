"use client";

// Lille hjælper til indstillinger der kun gælder denne browser (valgt TV-kanal, Launchpad-layout).
// Bygget på useSyncExternalStore, så server og klient renderer ens første gang, og flere vinduer følger hinanden.

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useStored(key: string, fallback: string): [string, (v: string) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key) ?? fallback;
      } catch {
        return fallback; // privat vindue eller blokeret lager: brug standardværdien
      }
    },
    () => fallback,
  );
  const set = useCallback(
    (v: string) => {
      try {
        window.localStorage.setItem(key, v);
      } catch {
        // kan ikke gemmes: ændringen gælder ikke efter genindlæsning
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set];
}

// Kort cache i processen med "single-flight": samtidige ens forespørgsler deler ét kald, og et svar genbruges
// i `ttlMs`. Værn mod løbske klienter, så mange forespørgsler ikke bliver til lige så mange databasekald.
// Fejl caches ikke. Cachen er pr. serverinstans (ikke delt), hvilket er nok til formålet.
// Ren logik uden server-afhængigheder, så den kan enhedstestes.

interface Entry {
  at: number;
  value?: unknown;
  pending?: Promise<unknown>;
}

export const MEMO_MAX = 300;

export interface Memo {
  get<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T>;
  /** Sæt en kendt værdi (fx efter en skrivning), så næste læsning ikke viser den gamle */
  set<T>(key: string, value: T): void;
  delete(key: string): void;
  size(): number;
}

export function createMemo(max = MEMO_MAX, now: () => number = Date.now): Memo {
  const map = new Map<string, Entry>();

  function put(key: string, e: Entry) {
    map.delete(key);
    map.set(key, e);
    // Ældste først ud (Map bevarer indsættelsesrækkefølgen)
    while (map.size > max) map.delete(map.keys().next().value as string);
  }

  return {
    get<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
      const e = map.get(key);
      if (e?.pending) return e.pending as Promise<T>;
      if (e && "value" in e && now() - e.at < ttlMs) return Promise.resolve(e.value as T);
      const pending = fn().then(
        (value) => {
          // Kun hvis ingen nyere skrivning (set/delete) har erstattet dette kald imens
          if (map.get(key)?.pending === pending) put(key, { at: now(), value });
          return value;
        },
        (err: unknown) => {
          if (map.get(key)?.pending === pending) map.delete(key);
          throw err;
        },
      );
      put(key, { at: now(), pending });
      return pending;
    },
    set<T>(key: string, value: T) {
      put(key, { at: now(), value });
    },
    delete(key: string) {
      map.delete(key);
    },
    size: () => map.size,
  };
}

/** Fælles cache for aktieruterne */
export const eqMemo = createMemo();

export const TTL = {
  snapshot: 60_000,
  bars: 60_000,
  favorites: 10_000,
} as const;

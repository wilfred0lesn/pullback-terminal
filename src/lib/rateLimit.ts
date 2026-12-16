// Token bucket pr. nøgle (bruger-id) i processen. Værn mod en løbsk klient eller en stjålet cookie på de dyre
// ruter. Pr. serverinstans, ikke delt: det rigtige loft mod mange klienter er en regel i Vercel Firewall.
// Ren logik (uret kan sendes ind), så den kan enhedstestes.

export interface Limiter {
  /** Tag én billet. ok=false betyder 429; retryAfter i sekunder. */
  take(key: string): { ok: boolean; retryAfter: number };
  size(): number;
}

export function createLimiter(opts: { capacity: number; refillPerSec: number; maxKeys?: number }, now: () => number = Date.now): Limiter {
  const { capacity, refillPerSec, maxKeys = 1000 } = opts;
  const buckets = new Map<string, { tokens: number; at: number }>();
  return {
    take(key) {
      const t = now();
      const b = buckets.get(key) ?? { tokens: capacity, at: t };
      b.tokens = Math.min(capacity, b.tokens + ((t - b.at) / 1000) * refillPerSec);
      b.at = t;
      buckets.delete(key);
      buckets.set(key, b);
      while (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value as string);
      if (b.tokens >= 1) {
        b.tokens -= 1;
        return { ok: true, retryAfter: 0 };
      }
      return { ok: false, retryAfter: Math.max(1, Math.ceil((1 - b.tokens) / refillPerSec)) };
    },
    size: () => buckets.size,
  };
}

/** Lofter pr. rute. Rummelige nok til normal brug (fx 20 favoritter + SPY indlæst på én gang). */
export const limits = {
  analysis: createLimiter({ capacity: 60, refillPerSec: 1 }),
  watchlist: createLimiter({ capacity: 40, refillPerSec: 0.5 }),
  fxVol: createLimiter({ capacity: 20, refillPerSec: 0.2 }),
  news: createLimiter({ capacity: 20, refillPerSec: 0.2 }),
  /** Gem/opdatér push-abonnement: 10 i træk, derefter 1 pr. 30 s */
  push: createLimiter({ capacity: 10, refillPerSec: 1 / 30 }),
  /** Prøvebesked til egen enhed: 3 i træk, derefter én pr. 5. minut */
  pushTest: createLimiter({ capacity: 3, refillPerSec: 1 / 300 }),
  /** MIN KANT: import (CSV-parsing) og læsning/kontoindstillinger */
  personalImport: createLimiter({ capacity: 10, refillPerSec: 1 / 30 }),
  personal: createLimiter({ capacity: 30, refillPerSec: 0.5 }),
  /** LAB-status (statisk fil, billig): som fx/vol */
  lab: createLimiter({ capacity: 20, refillPerSec: 0.2 }),
  /** LAB-overflade (/lab-siden): eget loft, så den ikke deler kvote med LAB-listen */
  labSurface: createLimiter({ capacity: 20, refillPerSec: 0.2 }),
  /** Overblik (GET /api/dashboard): memoiseret MC, men læser DB pr. kald; 20 i træk, derefter 1 pr. 5 s */
  dashboard: createLimiter({ capacity: 20, refillPerSec: 0.2 }),
};

export const limitKey = (uid: string | null) => uid ?? "owner";

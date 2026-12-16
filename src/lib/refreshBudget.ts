// Loft over manuelle/automatiske FX-opdateringer (POST /api/refresh), så nattens cron-jobs altid har credits.
// Gratisplanen: 800 credits pr. døgn (nulstilles 00:00 UTC), 1 pr. symbol. Regnestykke pr. døgn:
//   on-demand 15 × 20 = 300 · FX-cron 4 × 20 = 80 · aktier 124 (højst 248 ved helligdag) → højst 628.
// Uden loft brugte en åben terminal hele døgnets kvote (én kørsel ca. hvert 20. minut, døgnet rundt).
// Ren logik (ingen I/O), så den kan enhedstestes.

export const ON_DEMAND_RUNS_PER_DAY = 15;
export const ON_DEMAND_MIN_INTERVAL_MS = 30 * 60 * 1000;

export interface RefreshBudget {
  day: string;
  n: number;
}

/** Tag en plads i døgnets kvote. `prev` er den gemte tilstand (kan være null/ugyldig). */
export function takeSlot(
  prev: unknown,
  nowMs: number,
  cap: number = ON_DEMAND_RUNS_PER_DAY,
): { ok: boolean; next: RefreshBudget } {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const p = (prev && typeof prev === "object" ? prev : {}) as Partial<RefreshBudget>;
  const n = p.day === day && typeof p.n === "number" && Number.isInteger(p.n) && p.n >= 0 ? p.n : 0;
  if (n >= cap) return { ok: false, next: { day, n } };
  return { ok: true, next: { day, n: n + 1 } };
}

// Tokenforbrug på projektet (/tokens). Rene funktioner: validering og sammenligning pr. dag og uge.

/** [dag, input, output, cache skrevet, cache læst, svar] — dage er dansk tid */
export type UsageDay = [string, number, number, number, number, number];

export interface TokenUsage {
  v: 1;
  /** Hvornår loggene blev talt (ms) */
  asOf: number;
  days: UsageDay[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseUsage(x: unknown): TokenUsage | null {
  const u = x as TokenUsage | null;
  if (!u || typeof u !== "object" || u.v !== 1 || !Number.isFinite(u.asOf) || !Array.isArray(u.days)) return null;
  const ok = u.days.every(
    (d, i) => Array.isArray(d) && d.length === 6 && DAY_RE.test(d[0]) && d.slice(1).every((n) => Number.isSafeInteger(n) && (n as number) >= 0) && (i === 0 || u.days[i - 1][0] < d[0]),
  );
  return ok ? u : null;
}

export const dayTotal = (d: UsageDay, cacheRead: boolean) => d[1] + d[2] + d[3] + (cacheRead ? d[4] : 0);

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit" });
export const danishDay = (ms: number) => dayFmt.format(new Date(ms));

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Mandagen i dagens uge */
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

export function isoWeek(day: string): number {
  const thu = addDays(mondayOf(day), 3);
  return 1 + Math.floor((Date.parse(thu) - Date.parse(`${thu.slice(0, 4)}-01-01`)) / (7 * 86400000));
}

export interface Period {
  /** Dagen eller ugens mandag */
  from: string;
  tokens: number;
  /** Perioden før; for den igangværende uge kun de samme ugedage. null = ligger før første optalte dag */
  prev: number | null;
  /** Ændring i %, null hvis perioden før mangler eller var 0 */
  change: number | null;
}

export interface UsageView {
  total: number;
  activeDays: number;
  /** Ældst først; sidste er den dag/uge, optællingen er fra */
  days: Period[];
  weeks: Period[];
}

/** Alle dage fra første til optællingsdagen, også dage uden forbrug, så "dagen før" altid er den rigtige dag. */
export function usageView(u: TokenUsage, cacheRead: boolean): UsageView {
  const m = new Map(u.days.map((d) => [d[0], dayTotal(d, cacheRead)]));
  const first = u.days[0]?.[0];
  if (!first) return { total: 0, activeDays: 0, days: [], weeks: [] };
  const last = [danishDay(u.asOf), u.days[u.days.length - 1][0]].sort()[1];
  const period = (from: string, tokens: number, prev: number | null): Period => ({ from, tokens, prev, change: prev ? ((tokens - prev) / prev) * 100 : null });
  const days: Period[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(period(d, m.get(d) ?? 0, d === first ? null : (m.get(addDays(d, -1)) ?? 0)));

  const sum = (from: string, to: string) => days.reduce((a, d) => (d.from >= from && d.from <= to ? a + d.tokens : a), 0);
  const weeks: Period[] = [];
  for (let w = mondayOf(first); w <= last; w = addDays(w, 7)) {
    const end = [addDays(w, 6), last].sort()[0];
    weeks.push(period(w, sum(w, end), w <= first ? null : sum(addDays(w, -7), addDays(end, -7))));
  }
  return { total: days.reduce((a, d) => a + d.tokens, 0), activeDays: days.filter((d) => d.tokens > 0).length, days, weeks };
}

/** 412345678 → "412.3M" */
export function compact(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return String(n);
}

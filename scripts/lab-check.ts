// LAB check before publishing: exactly the approved ids, and fresh bars for every live pair.
// This file is the ONLY place with the id allowlist. A new candidate or stream (e.g. R5-*) needs a deploy and the
// user's yes first; then change the lists here. Run by scripts/lab-daily.sh: npx tsx scripts/lab-check.ts
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LIVE_SYMBOLS } from "../src/lib/config";

export const LAB_CANDIDATE_IDS = ["X1-exit-sma9", "R4-T15", "R4-T21", "R4-T22"];
export const LAB_STREAM_IDS = [...Array.from({ length: 23 }, (_, i) => `T${String(i + 1).padStart(2, "0")}`), "CTRL"];
/** A pair may be at most this many weekdays behind the newest pair */
export const MAX_PAIR_LAG = 3;
/** The newest bar may be at most this many weekdays old */
export const MAX_AGE = 5;

/** Same ids, each exactly once; order does not matter. Returns the problems (empty = ok). */
export function idProblems(what: string, got: unknown[], want: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  for (const id of got) {
    if (!want.includes(id as string)) out.push(`${what}: unapproved id ${JSON.stringify(id)}`);
    else if (seen.has(id)) out.push(`${what}: duplicate id ${String(id)}`);
    seen.add(id);
  }
  for (const id of want) if (!seen.has(id)) out.push(`${what}: missing id ${id}`);
  return out;
}

const DAY = 86_400_000;
const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`));

/** Weekdays after `a` up to and including `b` (0 if b <= a). */
export function weekdaysBetween(a: string, b: string): number {
  let n = 0;
  for (let t = Date.parse(`${a}T00:00:00Z`) + DAY; t <= Date.parse(`${b}T00:00:00Z`); t += DAY) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

export function freshProblems(bars: Record<string, { d: string }[]>, pairs: string[], today: string): string[] {
  const out: string[] = [];
  const last: Record<string, string> = {};
  for (const p of pairs) {
    const d = bars[p]?.at(-1)?.d;
    if (!isDay(d)) out.push(`${p}: no new bars`);
    else last[p] = d;
  }
  const newest = Object.values(last).reduce((m, d) => (d > m ? d : m), "");
  if (!newest) return out;
  for (const [p, d] of Object.entries(last)) {
    const lag = weekdaysBetween(d, newest);
    if (lag > MAX_PAIR_LAG) out.push(`${p}: last bar ${d} is ${lag} weekdays behind ${newest}`);
  }
  const age = weekdaysBetween(newest, today);
  if (age > MAX_AGE) out.push(`newest bar ${newest} is ${age} weekdays old (today ${today})`);
  return out;
}

function main() {
  const j = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", f), "utf8"));
  const problems = [
    ...idProblems("candidates", j("research/lab-status.json").candidates.map((c: { id: unknown }) => c.id), LAB_CANDIDATE_IDS),
    ...idProblems("streams", j("research/lab-surface.json").streams.map((s: { id: unknown }) => s.id), LAB_STREAM_IDS),
    ...freshProblems(j(".data/bars-forward.json").bars, LIVE_SYMBOLS.map((s) => s.sym), new Date().toISOString().slice(0, 10)),
  ];
  for (const p of problems) console.error(`CHECK: ${p}`);
  if (problems.length) {
    console.error("CHECK: not publishing");
    process.exit(1);
  }
  console.log("CHECK: ids and freshness ok");
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) main();

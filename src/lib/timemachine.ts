// TIDSMASKINEN: hvad var der sket, hvis kontoen var åbnet en bestemt måned? Modellens rigtige handler i deres rigtige
// rækkefølge, én plads ad gangen, med kontoens egne regler for risiko. Ingen tilfældige tal.
import type { AccountSettings } from "./config";
import { mcSamples, oneSlotTrades } from "./derive";
import type { Snapshot } from "./snapshot";

export type Rules = Pick<AccountSettings, "acctSize" | "targetPct" | "maxLossPct" | "safetyUsd" | "kCush" | "capPct" | "lotStep">;
/** pass = nåede målet · dead = gulvet ramt eller for lidt buffer til mindste lot · open = tiden gik · cut = data slutter før tiden */
export type End = "pass" | "dead" | "open" | "cut";
export interface Step {
  d: string;
  bal: number;
  /** Indeks i modellens handler */
  i: number;
  usd: number;
  r: number;
}
export interface Run {
  start: string;
  end: End;
  endDate: string;
  steps: Step[];
  /** Ny challenge: antal handler i første fase, når den blev bestået */
  phase2At?: number;
}
export interface Feed {
  model: Snapshot["model"];
  /** [R, dollars pr. lot ved fuldt stop] pr. handel */
  smp: [number, number][];
  /** Rækkefølgen for én plads afhænger af startdagen, så feltet til udvælgelsen følger med */
  syms: Pick<Snapshot["syms"][number], "sym" | "stopDistNext" | "pip">[];
  last: string;
}

/** Det lille udsnit af snapshottet, siden har brug for. Null når snapshottet ikke kan bruges. */
export function feedOf(snap: Snapshot, lotUnits: number): Feed | null {
  if (!snap.model?.trades.length || snap.model.trades.length !== snap.mc.length) return null;
  return { model: snap.model, smp: mcSamples(snap, lotUnits).map((s) => [s.r, s.rpl]), syms: snap.syms.map(({ sym, stopDistNext, pip }) => ({ sym, stopDistNext, pip })), last: snap.lastClosed };
}

export const meanR = (f: Feed) => f.smp.reduce((s, x) => s + x[0], 0) / f.smp.length;

const addMonths = (d: string, n: number) => {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

/** Den første i hver måned fra modellens første hele måned til den sidste */
export function startMonths(f: Feed): string[] {
  const first = f.model.trades.reduce((a, t) => (t[3] < a ? t[3] : a), "9999");
  const out: string[] = [];
  for (let d = addMonths(first, 1); d <= f.last; d = addMonths(d, 1)) out.push(d);
  return out;
}

/**
 * Afspil en konto fra `start`. Samme regler som simulateChallenge: risiko = kCush af bufferen, højst capPct,
 * lots rundet ned, og kontoen er død, når mindste lot ikke længere er råd til. `shift` lægges til hver R.
 */
export function replay(f: Feed, r: Rules, balance: number, start: string, months: number, shift = 0, until = addMonths(start, months)): Run {
  const hard = r.acctSize * (1 - r.maxLossPct / 100);
  const pass = r.targetPct > 0 ? r.acctSize * (1 + r.targetPct / 100) : Infinity;
  const steps: Step[] = [];
  let bal = balance;
  const done = (end: End, endDate: string): Run => ({ start, end, endDate, steps });
  for (const i of oneSlotTrades(f as unknown as Pick<Snapshot, "model" | "syms">, start)) {
    const t = f.model.trades[i];
    if (t[3] >= until) break;
    const [r0, rpl] = f.smp[i];
    const risk = Math.max(0, Math.min(r.kCush * (bal - hard - r.safetyUsd), r.capPct * r.acctSize));
    const lots = Math.floor(risk / rpl / r.lotStep + 1e-9) * r.lotStep;
    if (lots < r.lotStep - 1e-12) return done("dead", t[3]);
    const usd = (r0 + shift) * lots * rpl;
    bal += usd;
    steps.push({ d: t[4], bal, i, usd, r: r0 + shift });
    if (bal >= pass) return done("pass", t[4]);
    if (bal <= hard) return done("dead", t[4]);
  }
  return until > f.last ? done("cut", f.last) : done("open", until);
}

/** Hele vejen gennem en ny challenge: første fase med `target1`, derefter en ny konto med `target2`, samlet inden for `months` */
export function replayChallenge(f: Feed, r: Rules, target1: number, target2: number, start: string, months: number, shift = 0): Run {
  const a = replay(f, { ...r, targetPct: target1 }, r.acctSize, start, months, shift);
  if (a.end !== "pass") return a;
  const next = new Date(Date.parse(a.endDate) + 864e5).toISOString().slice(0, 10);
  const b = replay(f, { ...r, targetPct: target2 }, r.acctSize, next, months, shift, addMonths(start, months));
  return { start, end: b.end, endDate: b.endDate, steps: [...a.steps, ...b.steps], phase2At: a.steps.length };
}

export interface Tally {
  pass: number;
  dead: number;
  open: number;
  cut: number;
  /** Forløb, der er afgjort eller har haft hele tiden */
  n: number;
  medDays: { pass: number | null; dead: number | null };
  /** Hvor mange helt adskilte perioder af `months` der er plads til: nabomåneder deler næsten alle handler */
  separate: number;
}
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Kun startmåneder med hele perioden i data tælles med. Ellers ville hurtige dødsfald i de nyeste måneder fylde for meget. */
export function tally(runs: Run[], months: number, last: string): Tally {
  const full = runs.filter((r) => addMonths(r.start, months) <= last);
  const of = (e: End) => full.filter((r) => r.end === e);
  const med = (l: Run[]) => {
    const x = l.map((r) => days(r.start, r.endDate)).sort((a, b) => a - b);
    return x.length ? x[Math.floor((x.length - 1) / 2)] : null;
  };
  return { pass: of("pass").length, dead: of("dead").length, open: of("open").length, cut: runs.length - full.length, n: full.length, medDays: { pass: med(of("pass")), dead: med(of("dead")) }, separate: full.length ? Math.max(1, Math.floor((full.length + months - 1) / months)) : 0 };
}

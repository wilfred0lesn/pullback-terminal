// BLIND (/blind): modellens egne signaler uden navn, dato og kurs. Hvert signal vises to gange, den ene gang
// på hovedet, og ét af dem kan være dagens. Rene funktioner: snapshot ind → kort, svar ind → dom.
// Et kort bygges KUN af barerne til og med signaldagen; det, der skete bagefter, ligger for sig i `after`.

import { REASONS, type Snapshot, type SymSnap } from "./snapshot";
import type { ExitReason } from "./quant/engine";

export const BLIND_KEY = "ftmo-blind-v1";
/** Dagsbars på et kort, inkl. signaldagen */
export const LOOKBACK = 60;
/** Signaler i én runde (giver dobbelt så mange kort) */
export const ROUND = 6;
/** Signaler før dommen overhovedet udtaler sig, og nej'er før de kan vurderes i R */
export const MIN_SETUPS = 12;
export const MIN_VETOS = 30;

/** [åbning, høj, lav, luk] i ATR fra lukkekursen på signaldagen (0 = lukkekursen) */
export type RelBar = [number, number, number, number];

export interface Question {
  side: 1 | -1;
  bars: RelBar[];
  /** SMA10 i samme enhed */
  ma: (number | null)[];
  stop: number;
}

export interface Outcome {
  /** Barerne efter signalet til og med exit */
  after: RelBar[];
  exit: number;
  /** Modellens R efter omkostninger */
  r: number;
  reason: ExitReason;
  days: number;
}

export interface Setup {
  id: string;
  sym: string;
  day: string;
  q: Question;
  /** null = dagens signal: udfaldet findes ikke endnu */
  out: Outcome | null;
}

const r2 = (x: number) => Math.round(x * 100) / 100 + 0;

/** Kortet, som det så ud ved close på bar `i`. Læser intet efter `i`. */
export function questionAt(s: SymSnap, i: number, side: 1 | -1, stopAtr: number): Question | null {
  const { o, h, l, c, m10, z } = s.chart;
  const mean = m10[i];
  const zi = z[i];
  if (i < LOOKBACK - 1 || mean === null || !zi) return null;
  // z = (close − SMA10) / ATR, så ATR kan regnes tilbage uden at kende resten af serien
  const atr = (c[i] - mean) / zi;
  if (!(atr > 0)) return null;
  const rel = (p: number) => r2((p - c[i]) / atr);
  const q: Question = { side, bars: [], ma: [], stop: -side * stopAtr };
  for (let k = i - LOOKBACK + 1; k <= i; k++) {
    q.bars.push([rel(o[k]), rel(h[k]), rel(l[k]), rel(c[k])]);
    const m = m10[k];
    q.ma.push(m === null ? null : rel(m));
  }
  return q;
}

/** Alle lukkede signaler i snapshottets vindue plus dagens. Åbne modelhandler springes over: de har intet udfald endnu. */
export function setupsFromSnapshot(snap: Snapshot): Setup[] {
  const trades = new Map(snap.model.trades.map((t) => [`${snap.model.syms[t[0]]}|${t[2]}`, t]));
  const out: Setup[] = [];
  for (const s of snap.syms) {
    const ch = s.chart;
    for (const [i, sig] of ch.mk) {
      if (sig !== 1 && sig !== -1) continue;
      const id = `${s.sym}|${ch.d[i]}`;
      const t = trades.get(id);
      const today = i === ch.d.length - 1 && ch.d[i] === snap.lastClosed;
      if (!t && !today) continue;
      const q = questionAt(s, i, sig, snap.params.stopAtr);
      if (!q) continue;
      let res: Outcome | null = null;
      if (t) {
        const x = ch.d.indexOf(t[4]);
        if (x <= i) continue;
        const atr = (ch.c[i] - ch.m10[i]!) / ch.z[i]!;
        const rel = (p: number) => r2((p - ch.c[i]) / atr);
        const reason = REASONS[t[8]];
        const after: RelBar[] = [];
        for (let k = i + 1; k <= x; k++) after.push([rel(ch.o[k]), rel(ch.h[k]), rel(ch.l[k]), rel(ch.c[k])]);
        // Uden stop lukkes handlen på åbningen, så resten af den dag hører ikke med
        if (reason !== "stop") after[after.length - 1] = [rel(ch.o[x]), rel(ch.o[x]), rel(ch.o[x]), rel(ch.o[x])];
        res = { after, exit: rel(t[6]), r: t[7], reason, days: t[9] };
      }
      out.push({ id, sym: s.sym, day: ch.d[i], q, out: res });
    }
  }
  return out.sort((a, b) => (a.day === b.day ? (a.sym < b.sym ? -1 : 1) : a.day < b.day ? -1 : 1));
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface Card {
  id: string;
  mirror: boolean;
}

/**
 * En runde: tilfældige usete signaler (aldrig valgt efter udfald) og ét af dagens, hvis der er et. Første halvdel viser
 * hvert signal én gang, anden halvdel den modsatte udgave med mindst tre kort imellem.
 */
export function buildDeck(setups: Setup[], seen: ReadonlySet<string>, seed: number, size = ROUND): Card[] {
  const rand = rng(seed);
  const fresh = shuffle(setups.filter((s) => !seen.has(s.id)), rand);
  const picked = fresh.filter((s) => !s.out).slice(0, 1);
  // Signaler fra samme uge ligner hinanden på tværs af par: hold afstand, så længe der er nok
  const far = (s: Setup) => picked.every((p) => Math.abs(Date.parse(p.day) - Date.parse(s.day)) >= 5 * 86_400_000);
  for (const strict of [true, false])
    for (const s of fresh) if (picked.length < size && s.out && !picked.includes(s) && (!strict || far(s))) picked.push(s);
  if (picked.length < 3) return [];

  const first = shuffle(picked.map((p) => p.id), rand);
  const flip = new Set(shuffle(first, rand).slice(0, Math.floor(first.length / 2)));
  let second = first;
  for (let k = 0; k < 50; k++) {
    const s = shuffle(first, rand);
    if (s.every((id, j) => first.length + j - first.indexOf(id) > Math.min(3, first.length - 1))) {
      second = s;
      break;
    }
  }
  return [...first.map((id) => ({ id, mirror: flip.has(id) })), ...second.map((id) => ({ id, mirror: !flip.has(id) }))];
}

/** Ét signal besvaret i begge udgaver. true = TAG, false = SPRING OVER */
export interface Answer {
  id: string;
  side: 1 | -1;
  real: boolean;
  mirror: boolean;
  r: number | null;
  /** Besvaret, før udfaldet fandtes */
  live: boolean;
}

export function toAnswers(deck: Card[], taken: boolean[], setups: Setup[]): Answer[] {
  const byId = new Map(setups.map((s) => [s.id, s]));
  const out: Answer[] = [];
  deck.forEach((c, i) => {
    const s = byId.get(c.id);
    const j = deck.findIndex((x) => x.id === c.id && x.mirror);
    if (c.mirror || !s || j < 0) return;
    out.push({ id: c.id, side: s.q.side, real: taken[i], mirror: taken[j], r: s.out?.r ?? null, live: !s.out });
  });
  return out;
}

/** Svar på dagens signal får deres R, når modellen har lukket handlen. */
export function settle(answers: Answer[], snap: Pick<Snapshot, "model">): Answer[] {
  if (answers.every((a) => a.r !== null)) return answers;
  const r = new Map(snap.model.trades.map((t) => [`${snap.model.syms[t[0]]}|${t[2]}`, t[7]]));
  return answers.map((a) => (a.r === null && r.has(a.id) ? { ...a, r: r.get(a.id)! } : a));
}

export function parseAnswers(raw: string): Answer[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const ok = v.filter(
      (a): a is Answer =>
        !!a && typeof a === "object" && /^[A-Z]{6}\|\d{4}-\d{2}-\d{2}$/.test(a.id) && (a.side === 1 || a.side === -1) &&
        typeof a.real === "boolean" && typeof a.mirror === "boolean" && typeof a.live === "boolean" && (a.r === null || Number.isFinite(a.r)),
    );
    return [...new Map(ok.map((a) => [a.id, a])).values()];
  } catch {
    return [];
  }
}

export interface Group {
  n: number;
  mean: number;
  /** 95 %-interval; null ved under 10 signaler eller under 5 forskellige uger */
  ci: [number, number] | null;
}

/** Gennemsnit med bootstrap over hele uger, fordi signaler i samme uge hænger sammen på tværs af par. */
export function groupR(xs: { id: string; r: number }[]): Group {
  const n = xs.length;
  const mean = n ? xs.reduce((s, x) => s + x.r, 0) / n : NaN;
  const weeks = new Map<number, { s: number; n: number }>();
  for (const x of xs) {
    const w = Math.floor((Date.parse(x.id.slice(7)) / 86_400_000 + 3) / 7);
    const e = weeks.get(w) ?? { s: 0, n: 0 };
    weeks.set(w, { s: e.s + x.r, n: e.n + 1 });
  }
  if (n < 10 || weeks.size < 5) return { n, mean, ci: null };
  const ws = [...weeks.values()];
  const rand = rng(7);
  const means = Array.from({ length: 2000 }, () => {
    let s = 0;
    let m = 0;
    for (let k = 0; k < ws.length; k++) {
      const w = ws[Math.floor(rand() * ws.length)];
      s += w.s;
      m += w.n;
    }
    return s / m;
  }).sort((a, b) => a - b);
  return { n, mean, ci: [means[49], means[1949]] };
}

/** Fishers eksakte test, ensidet: chancen for mindst så mange dobbelte ja'er, hvis de to svar intet har med hinanden at gøre. */
export function agreeP(both: number, yesA: number, yesB: number, n: number): number {
  const lf = [0];
  for (let i = 1; i <= n; i++) lf.push(lf[i - 1] + Math.log(i));
  const lc = (a: number, b: number) => lf[a] - lf[b] - lf[a - b];
  let p = 0;
  for (let k = Math.max(both, yesA + yesB - n, 0); k <= Math.min(yesA, yesB); k++) p += Math.exp(lc(yesA, k) + lc(n - yesA, yesB - k) - lc(n, yesB));
  return Math.min(1, p);
}

export type Verdict = "early" | "same" | "guess" | "steady" | "saved" | "cost";

export interface Score {
  n: number;
  clash: number;
  /** Modsigelser man ville vente ved gæt med samme andel ja'er */
  clashByChance: number;
  p: number;
  /** Andel TAG på købs- og salgskort. Kurverne er de samme, så forskellen er brugerens egen. */
  buyYes: number;
  sellYes: number;
  yes: Group;
  no: Group;
  /** Svar givet før udfaldet fandtes, og hvor mange af dem der nu er lukket */
  live: number;
  liveClosed: number;
  verdict: Verdict;
}

export function score(answers: Answer[]): Score {
  const n = answers.length;
  const count = (f: (a: Answer) => boolean) => answers.filter(f).length;
  const clash = count((a) => a.real !== a.mirror);
  const yesA = count((a) => a.real);
  const yesB = count((a) => a.mirror);
  const p = agreeP(count((a) => a.real && a.mirror), yesA, yesB, n);
  const closed = answers.filter((a): a is Answer & { r: number } => a.r !== null);
  // I R tæller kun det rigtige kort: det er den beslutning, man ville have taget den dag
  const yes = groupR(closed.filter((a) => a.real));
  const no = groupR(closed.filter((a) => !a.real));
  let verdict: Verdict = "steady";
  if (n < MIN_SETUPS) verdict = "early";
  else if (yesA + yesB === 0 || yesA + yesB === 2 * n) verdict = "same";
  else if (p > 0.05) verdict = "guess";
  else if (no.n >= MIN_VETOS && no.ci && no.ci[1] < 0) verdict = "saved";
  else if (no.n >= MIN_VETOS && no.ci && no.ci[0] > 0) verdict = "cost";
  return {
    n,
    clash,
    clashByChance: n ? (yesA * (n - yesB) + yesB * (n - yesA)) / n : 0,
    p,
    buyYes: count((a) => (a.side > 0 ? a.real : a.mirror)),
    sellYes: count((a) => (a.side > 0 ? a.mirror : a.real)),
    yes,
    no,
    live: count((a) => a.live),
    liveClosed: count((a) => a.live && a.r !== null),
    verdict,
  };
}

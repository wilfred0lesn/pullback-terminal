// BLIND (/blind): modellens egne signaler uden navn, dato og kurs. Hvert signal vises to gange, den ene gang
// på hovedet, og ét af dem kan være dagens. Rene funktioner: snapshot ind → kort, svar ind → dom.
// Et kort bygges KUN af barerne til og med signaldagen; det, der skete bagefter, ligger for sig i `after`.

import { REASONS, type Snapshot, type SymSnap } from "./snapshot";
import type { ExitReason } from "./quant/engine";

export const BLIND_KEY = "ftmo-blind-v1";
/** Runden i gang (eller den senest færdige), så den overlever en genindlæsning */
export const ROUND_KEY = "ftmo-blind-round-v1";
/** Dagsbars på et kort, inkl. signaldagen */
export const LOOKBACK = 60;
/** Signaler i én runde (giver dobbelt så mange kort) */
export const ROUND = 6;
/** Signaler før dommen overhovedet udtaler sig, og nej'er før de kan vurderes i R */
export const MIN_SETUPS = 12;
export const MIN_VETOS = 30;
/** Dommen regnes om efter hver runde. Simuleret med gæt: højst 6 % får et falsk "konsekvent" på et tidspunkt i 9 runder. */
const ALPHA = 0.05;
/** Signaler i en gruppe, før dens gennemsnit må vises */
export const MIN_GROUP = 10;
/** Færre signaler end det giver ikke en runde */
const MIN_ROUND = 3;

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
  /** Exitdato */
  end: string;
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
        res = { after, exit: rel(t[6]), r: t[7], reason, days: t[9], end: t[4] };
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
  if (picked.length < MIN_ROUND) return [];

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

/** Hvor mange signaler den næste runde får. 0 = ikke nok usete (højst ét af dagens er med ad gangen). */
export function roundSize(setups: Setup[], seen: ReadonlySet<string>, size = ROUND): number {
  const fresh = setups.filter((s) => !seen.has(s.id));
  const n = Math.min(size, fresh.filter((s) => s.out).length + (fresh.some((s) => !s.out) ? 1 : 0));
  return n < MIN_ROUND ? 0 : n;
}

export interface Round {
  /** Starttid i ms; skiller runderne ad i testen */
  t: number;
  deck: Card[];
  taken: boolean[];
}

/**
 * En gemt runde, kontrolleret mod de signaler, der findes nu. Er et signal forsvundet fra data (dagens er fx blevet en åben
 * handel), går begge dets kort ud af en halv runde. En færdig runde vises kun, hvis alle dens signaler stadig er der.
 */
export function parseRound(raw: string, setups: Setup[]): Round | null {
  try {
    const v = JSON.parse(raw) as Partial<Round> | null;
    if (!v || !Number.isFinite(v.t) || !Array.isArray(v.deck) || !Array.isArray(v.taken)) return null;
    const { t, deck, taken } = v as Round;
    if (taken.length > deck.length || taken.some((x) => typeof x !== "boolean")) return null;
    const sides = new Map<string, Set<boolean>>();
    for (const c of deck) {
      if (!c || typeof c.id !== "string" || typeof c.mirror !== "boolean") return null;
      sides.set(c.id, (sides.get(c.id) ?? new Set()).add(c.mirror));
    }
    if (deck.length !== 2 * sides.size || [...sides.values()].some((x) => x.size !== 2)) return null;
    const known = new Set(setups.map((s) => s.id));
    const keep = deck.map((c) => known.has(c.id));
    if (keep.every(Boolean)) return deck.length >= 2 * MIN_ROUND ? { t, deck, taken } : null;
    const next = { t, deck: deck.filter((_, i) => keep[i]), taken: taken.filter((_, i) => keep[i]) };
    return taken.length === deck.length || next.deck.length < 2 * MIN_ROUND || next.taken.length === next.deck.length ? null : next;
  } catch {
    return null;
  }
}

/** Ét signal besvaret i begge udgaver. true = TAG, false = SPRING OVER */
export interface Answer {
  id: string;
  side: 1 | -1;
  real: boolean;
  mirror: boolean;
  r: number | null;
  /** Exitdato, når handlen er lukket */
  end: string | null;
  /** Besvaret, før udfaldet fandtes */
  live: boolean;
  /** Rundens starttid */
  t: number;
}

export function toAnswers({ t, deck, taken }: Round, setups: Setup[]): Answer[] {
  const byId = new Map(setups.map((s) => [s.id, s]));
  const out: Answer[] = [];
  deck.forEach((c, i) => {
    const s = byId.get(c.id);
    const j = deck.findIndex((x) => x.id === c.id && x.mirror);
    if (c.mirror || !s || j < 0) return;
    out.push({ id: c.id, side: s.q.side, real: taken[i], mirror: taken[j], r: s.out?.r ?? null, end: s.out?.end ?? null, live: !s.out, t });
  });
  return out;
}

/** Svar på dagens signal får deres R, når modellen har lukket handlen. */
export function settle(answers: Answer[], snap: Pick<Snapshot, "model">): Answer[] {
  if (answers.every((a) => a.r !== null)) return answers;
  const r = new Map(snap.model.trades.map((t) => [`${snap.model.syms[t[0]]}|${t[2]}`, t]));
  return answers.map((a) => (a.r === null && r.has(a.id) ? { ...a, r: r.get(a.id)![7], end: r.get(a.id)![4] } : a));
}

const isDay = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d));

export function parseAnswers(raw: string): Answer[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const ok = v.filter(
      (a): a is Answer =>
        !!a && typeof a === "object" && typeof a.id === "string" && /^[A-Z]{6}\|/.test(a.id) && isDay(a.id.slice(7)) && (a.side === 1 || a.side === -1) &&
        typeof a.real === "boolean" && typeof a.mirror === "boolean" && typeof a.live === "boolean" && Number.isFinite(a.t) &&
        (a.r === null ? a.end === null : Number.isFinite(a.r) && isDay(a.end)),
    );
    return [...new Map(ok.map((a) => [a.id, a])).values()];
  } catch {
    return [];
  }
}

export interface Group {
  n: number;
  mean: number;
  /** Ca. 95 %-interval; null ved under 10 signaler eller under 5 perioder uden overlap */
  ci: [number, number] | null;
}

/** 97,5 %-kvantil i t-fordelingen (tabel til 20 frihedsgrader, derefter en tilnærmelse inden for 0,5 %) */
const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086];
const t975 = (df: number) => T975[df - 1] ?? 1.96 + 2.5 / df;

/**
 * Gennemsnit pr. signal. Handler, der er åbne samtidig, vinder og taber sammen på tværs af par. De samles derfor i én
 * klump (fra første signal til sidste exit), og intervallet regnes på klumperne, ikke på de enkelte signaler.
 */
export function groupR(xs: { id: string; r: number; end: string }[]): Group {
  const n = xs.length;
  const mean = n ? xs.reduce((s, x) => s + x.r, 0) / n : NaN;
  const sums: number[] = [];
  let until = "";
  for (const x of [...xs].sort((a, b) => (a.id.slice(7) < b.id.slice(7) ? -1 : 1))) {
    if (x.id.slice(7) > until) sums.push(0);
    sums[sums.length - 1] += x.r - mean;
    if (x.end > until) until = x.end;
  }
  const g = sums.length;
  if (n < MIN_GROUP || g < 5) return { n, mean, ci: null };
  const half = (t975(g - 1) * Math.sqrt((g / (g - 1)) * sums.reduce((s, x) => s + x * x, 0))) / n;
  return { n, mean, ci: [mean - half, mean + half] };
}

/** Én rundes tabel: TAG på begge, TAG på købskortet, TAG på salgskortet, antal signaler */
export type Stratum = [both: number, buy: number, sell: number, n: number];

/**
 * Fishers eksakte test, ensidet og samlet over runder: chancen for mindst så mange dobbelte ja'er, hvis de to svar på et
 * signal intet har med hinanden at gøre. Andelen af ja'er holdes fast pr. retning og pr. runde. Ellers ville en forkærlighed
 * for køb skjule sammenhæng, og en runde med mange ja'er efterfulgt af en med få ligne sammenhæng, der ikke er der.
 */
export function agreeP(strata: Stratum[]): number {
  const lf = [0];
  const f = (n: number) => {
    for (let i = lf.length; i <= n; i++) lf.push(lf[i - 1] + Math.log(i));
    return lf[n];
  };
  const lc = (a: number, b: number) => f(a) - f(b) - f(a - b);
  let dist = [1];
  let seen = 0;
  for (const [both, buy, sell, n] of strata) {
    seen += both;
    const next = new Array<number>(dist.length + Math.min(buy, sell)).fill(0);
    for (let k = Math.max(0, buy + sell - n); k <= Math.min(buy, sell); k++) {
      const p = Math.exp(lc(buy, k) + lc(n - buy, sell - k) - lc(n, sell));
      dist.forEach((q, j) => (next[j + k] += p * q));
    }
    dist = next;
  }
  return Math.min(1, dist.slice(seen).reduce((a, b) => a + b, 0));
}

/** Tosidet fortegnstest på de signaler, hvor kun den ene retning fik TAG */
export function leanP(a: number, b: number): number {
  const n = a + b;
  let term = 0.5 ** n;
  let p = 0;
  for (let k = 0; k <= Math.min(a, b); k++) {
    p += term;
    term = (term * (n - k)) / (k + 1);
  }
  return Math.min(1, 2 * p);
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
  /** Er forskellen på køb og salg for stor til at være tilfældig? */
  lean: boolean;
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
  const buy = (a: Answer) => (a.side > 0 ? a.real : a.mirror);
  const sell = (a: Answer) => (a.side > 0 ? a.mirror : a.real);
  const buyYes = count(buy);
  const sellYes = count(sell);
  const rounds = new Map<number, Stratum>();
  for (const a of answers) {
    const s = rounds.get(a.t) ?? [0, 0, 0, 0];
    rounds.set(a.t, [s[0] + Number(buy(a) && sell(a)), s[1] + Number(buy(a)), s[2] + Number(sell(a)), s[3] + 1]);
  }
  const strata = [...rounds.values()];
  const p = agreeP(strata);
  const closed = answers.filter((a): a is Answer & { r: number; end: string } => a.r !== null && a.end !== null);
  // I R tæller kun det rigtige kort: det er den beslutning, man ville have taget den dag
  const yes = groupR(closed.filter((a) => a.real));
  const no = groupR(closed.filter((a) => !a.real));
  let verdict: Verdict = "steady";
  if (n < MIN_SETUPS) verdict = "early";
  else if (buyYes + sellYes === 0 || buyYes + sellYes === 2 * n) verdict = "same";
  else if (p > ALPHA) verdict = "guess";
  else if (no.n >= MIN_VETOS && no.ci && no.ci[1] < 0) verdict = "saved";
  else if (no.n >= MIN_VETOS && no.ci && no.ci[0] > 0) verdict = "cost";
  return {
    n,
    clash: count((a) => a.real !== a.mirror),
    clashByChance: strata.reduce((s, [, b, c, m]) => s + (b * (m - c) + c * (m - b)) / m, 0),
    p,
    buyYes,
    sellYes,
    lean: leanP(count((a) => buy(a) && !sell(a)), count((a) => sell(a) && !buy(a))) < 0.02,
    yes,
    no,
    live: count((a) => a.live),
    liveClosed: count((a) => a.live && a.r !== null),
    verdict,
  };
}

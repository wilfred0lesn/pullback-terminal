// Fejltick-filter for timebars.
//
// Twelve Datas FX-timebars indeholder enkelte fejlticks: en high eller low der ligger
// hundredvis af pips fra resten af markedet (fx EURUSD high = 1.10000 i en time hvor
// kursen ellers var 1.048, eller NZDUSD high = 1.716). Én sådan væge puster ATR op i
// ugevis og udløser falske stop i backtesten.
//
// Størrelsen alene kan ikke skelne fejlticks fra ægte spikes (en yen-intervention giver
// også en væge på 10–17 median-timeranges). Forskellen er, at en ægte bevægelse i en
// valuta ses samtidig i de andre par med samme valuta, mens et fejltick kun findes i ét
// par. En væge klippes derfor kun, når den er
//   1) ekstrem i forhold til parrets lokale volatilitet,
//   2) isoleret fra nabotimerne i samme par, og
//   3) ikke bekræftet af noget beslægtet par i samme time (±1 time).

import type { HourBar } from "./aggregate";

export interface CleanOptions {
  /** Vægen skal række mere end dette antal median-timeranges ud over barens krop */
  wickMult: number;
  /** …og mere end dette antal median-timeranges ud over hvad nabotimerne handlede */
  isolationMult: number;
  /** Antal forudgående timer medianen beregnes over */
  window: number;
  /** Et beslægtet par bekræfter, hvis dets udsving er mindst denne andel af vægen (relativt) */
  confirmFrac: number;
}

export const DEFAULT_CLEAN: CleanOptions = { wickMult: 6, isolationMult: 3, window: 240, confirmFrac: 0.3 };

export interface ClippedWick {
  sym: string;
  t: number;
  /** "open": isoleret forkert åbningskurs (FX handles døgnet rundt, så en timebar åbner hvor den forrige lukkede) */
  side: "high" | "low" | "open";
  from: number;
  to: number;
  /** Vægens størrelse målt i median-timeranges */
  mult: number;
}

export interface PairSpec {
  sym: string;
  base: string;
  quote: string;
}

interface Candidate {
  i: number;
  side: "high" | "low";
  /** Niveau som nabotimerne bekræfter */
  level: number;
  /** Vægens relative størrelse (andel af kursen) */
  rel: number;
  mult: number;
}

function median(values: number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Trin 1 + 2: ekstreme, isolerede væger i én serie (ældste først). */
function findCandidates(bars: HourBar[], opt: CleanOptions): Candidate[] {
  const n = bars.length;
  const out: Candidate[] = [];
  if (n < 3) return out;
  const range = bars.map((b) => b.h - b.l);
  let med = median(range.filter((r) => r > 0));

  // En nabos yderpunkt tæller kun, hvis naboens egen væge ikke selv er ekstrem
  // (ellers kunne to fejlticks i træk bekræfte hinanden).
  const trustedHigh = (b: HourBar, m: number) => (b.h - Math.max(b.o, b.c) > opt.wickMult * m ? Math.max(b.o, b.c) : b.h);
  const trustedLow = (b: HourBar, m: number) => (Math.min(b.o, b.c) - b.l > opt.wickMult * m ? Math.min(b.o, b.c) : b.l);

  for (let i = 0; i < n; i++) {
    if (i % 24 === 0 && i >= 48) {
      const m = median(range.slice(Math.max(0, i - opt.window), i).filter((r) => r > 0));
      if (m > 0) med = m;
    }
    if (!(med > 0)) continue;
    const b = bars[i];
    const prev = i > 0 ? bars[i - 1] : null;
    const next = i < n - 1 ? bars[i + 1] : null;
    const top = Math.max(b.o, b.c);
    const bottom = Math.min(b.o, b.c);

    const upWick = b.h - top;
    if (upWick > opt.wickMult * med) {
      const level = Math.max(prev ? trustedHigh(prev, med) : -Infinity, next ? trustedHigh(next, med) : -Infinity, top);
      if (b.h - level > opt.isolationMult * med) out.push({ i, side: "high", level, rel: upWick / top, mult: upWick / med });
    }
    const dnWick = bottom - b.l;
    if (dnWick > opt.wickMult * med) {
      const level = Math.min(prev ? trustedLow(prev, med) : Infinity, next ? trustedLow(next, med) : Infinity, bottom);
      if (level - b.l > opt.isolationMult * med) out.push({ i, side: "low", level, rel: dnWick / bottom, mult: dnWick / med });
    }
  }
  return out;
}

/**
 * Hvilken side i par Q svarer til en væge på `side` i par P?
 * En høj væge i A/B betyder "A op" eller "B ned".
 */
function expectedSide(p: PairSpec, q: PairSpec, side: "high" | "low"): "high" | "low" | null {
  const flip = (s: "high" | "low") => (s === "high" ? "low" : "high");
  if (q.base === p.base || q.quote === p.quote) return side;
  if (q.quote === p.base || q.base === p.quote) return flip(side);
  // AUD og NZD følges så tæt, at de bekræfter hinanden
  const anz = (c: string) => c === "AUD" || c === "NZD";
  if (anz(p.base) && anz(q.base) && p.quote === q.quote) return side;
  return null;
}

const HOUR = 3600000;

/**
 * Ret isolerede forkerte åbningskurser. I et marked der handles døgnet rundt åbner en timebar,
 * hvor den forrige lukkede. Ligger åbningen langt fra forrige close, mens barens egen close
 * er tilbage i nærheden, er åbningen en datafejl (fx GBPAUD 14/8-2024 kl. 21 UTC: 1,883 mod 1,944).
 * Weekend-åbninger (ikke på hinanden følgende timer) røres ikke.
 */
export function fixBadOpens(sym: string, input: HourBar[], mult = 6): { bars: HourBar[]; fixed: ClippedWick[] } {
  const bars = input.map((b) => ({ ...b }));
  const fixed: ClippedWick[] = [];
  const ranges = bars.map((b) => b.h - b.l).filter((r) => r > 0);
  const med = median(ranges);
  if (!(med > 0)) return { bars, fixed };
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1];
    const b = bars[i];
    if (b.t - prev.t !== HOUR) continue;
    const jump = Math.abs(b.o - prev.c);
    if (jump > mult * med && Math.abs(b.c - prev.c) < jump / 3) {
      const bad = b.o;
      b.o = prev.c;
      // En forkert åbning har typisk også sat barens high eller low
      if (b.l === bad || b.l < Math.min(b.o, b.c) - mult * med) b.l = Math.min(b.o, b.c);
      if (b.h === bad || b.h > Math.max(b.o, b.c) + mult * med) b.h = Math.max(b.o, b.c);
      fixed.push({ sym, t: b.t, side: "open", from: bad, to: b.o, mult: jump / med });
    }
  }
  return { bars, fixed };
}

/**
 * Rens timebars for alle par under ét.
 * @param hourly  serier der skal renses (ældste først)
 * @param specs   parrenes valutaer
 * @param reference  valgfrie ekstra serier der kun bruges til bekræftelse (fx en anden datakilde)
 */
export function cleanUniverse(
  hourly: Record<string, HourBar[]>,
  specs: PairSpec[],
  opt: CleanOptions = DEFAULT_CLEAN,
  reference: Record<string, HourBar[]> = {},
): { bars: Record<string, HourBar[]>; clipped: ClippedWick[] } {
  const spec = new Map(specs.map((s) => [s.sym, s]));
  const index = new Map<string, Map<number, HourBar>>();
  for (const s of specs) {
    const m = new Map<number, HourBar>();
    for (const b of reference[s.sym] ?? []) m.set(b.t, b);
    for (const b of hourly[s.sym] ?? []) if (!m.has(b.t)) m.set(b.t, b);
    index.set(s.sym, m);
  }

  const out: Record<string, HourBar[]> = {};
  const clipped: ClippedWick[] = [];
  for (const [sym, rawSeries] of Object.entries(hourly)) {
    const p = spec.get(sym);
    const opened = fixBadOpens(sym, rawSeries);
    clipped.push(...opened.fixed);
    const series = opened.bars;
    const bars = series.map((b) => ({ ...b }));
    out[sym] = bars;
    if (!p) continue;
    for (const c of findCandidates(series, opt)) {
      const b = series[c.i];
      // Trin 3: ser et beslægtet par et tilsvarende udsving i samme time (±1)?
      let confirmed = false;
      for (const q of specs) {
        if (q.sym === sym) continue;
        const want = expectedSide(p, q, c.side);
        if (!want) continue;
        const qi = index.get(q.sym);
        if (!qi) continue;
        for (const dt of [-HOUR, 0, HOUR]) {
          const qb = qi.get(b.t + dt);
          if (!qb) continue;
          const exc = want === "high" ? (qb.h - qb.o) / qb.o : (qb.o - qb.l) / qb.o;
          if (exc >= opt.confirmFrac * c.rel) {
            confirmed = true;
            break;
          }
        }
        if (confirmed) break;
      }
      if (confirmed) continue;
      if (c.side === "high") {
        clipped.push({ sym, t: b.t, side: "high", from: b.h, to: c.level, mult: c.mult });
        bars[c.i].h = c.level;
      } else {
        clipped.push({ sym, t: b.t, side: "low", from: b.l, to: c.level, mult: c.mult });
        bars[c.i].l = c.level;
      }
    }
  }
  return { bars: out, clipped };
}

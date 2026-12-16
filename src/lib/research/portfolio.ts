// Porteføljesimulering i dollar med FTMO-regler, dag for dag.
//
// Handler kommer fra signalmotoren (R efter omkostninger). Simulatoren bestemmer, hvilke
// signaler der faktisk tages (højst N åbne, valutaregel, mindste lot), dimensionerer dem
// med CPPI ud fra den aktuelle balance, mærker åbne positioner til dagens værste kurs og
// kører rullende challenges: fase 1 → fase 2 → funded → ny challenge.

import type { Bar, Trade } from "../quant/engine";
import { floorToStep } from "../quant/sizing";

export interface PairInfo {
  base: string;
  quote: string;
}

export interface PortfolioConfig {
  acctSize: number;
  kCush: number;
  capPct: number;
  /** Sikkerhedsmargin over gulvet som andel af kontoen (0,0015 = $15 på 10k) */
  safetyPct: number;
  maxOpen: number;
  /** Højst én åben handel pr. valuta i samme retning */
  currencyRule: boolean;
  lotUnits: number;
  lotStep: number;
  maxLossPct: number;
  dayLossPct: number;
  /** Profit targets pr. fase i %, fx [10, 5] */
  phases: number[];
  /** Stress: ekstra tab i R på hver stop-out (gap værre end historisk) */
  gapStressR?: number;
  /** Samlet risikoloft for alle åbne handler som andel af kontoen (fx 0,03). Ingen = kun loft pr. handel. */
  heatCapPct?: number;
  /**
   * Pass-TP som terminalen og Pine sætter den: limit-ordre på den kurs, hvor kontoen når target + buffer
   * (buffer som andel af kontoen, fx 0,0005). Ingen = target tjekkes kun ved dagens close.
   */
  passTpBufPct?: number;
  /**
   * Grundlag for dagligt tab. FTMO: gulvet = saldoen (lukkede handler) ved midnat − 5 % af start-kontoen,
   * og brud måles på equity inkl. åbne handler → "balance" (standard). "equity" = dagens start-equity inkl.
   * flydende P/L (den gamle model), "max" = det strengeste af de to.
   */
  dayLossBase?: "balance" | "equity" | "max";
  /**
   * Gap-justerede lots: hvis entry (åbningen) ligger længere fra stoppet end signalets close gjorde
   * (weekend-gap), beregnes lots ud fra den faktiske afstand, så tabet ved stop stadig er ≤ budgettet.
   * Lots sættes aldrig op, hvis entry ligger tættere på stoppet.
   */
  gapAwareSizing?: boolean;
  /** Rækkefølge for signaler samme dag (lavest først). Ingen = parrenes rækkefølge i `pairs`. */
  priority?: (t: Trade) => number;
  /** Saldo ved start af den FØRSTE challenge (en konto der allerede er i gang). Ingen = kontostørrelsen. */
  startBalance?: number;
  /**
   * Funded-fase med udbetalinger (runde 4, deskriptivt): efter sidste fase handles videre på en frisk konto uden mål;
   * ved sidste handelsdag i hver kalendermåned udbetales split × (lukket saldo − kontostørrelse), når den er positiv,
   * og saldoen sættes til kontostørrelsen. Brud afslutter den funded konto (ny challenge). Ingen = gammel adfærd.
   */
  fundedPayout?: { split: number };
  /**
   * false = et signal der ikke kan handles med mindste lot springes bare over (kontoen venter på et, der passer).
   * Standard (true) = kontoen regnes som død, første gang det sker uden åbne handler.
   */
  deadOnSkip?: boolean;
}

export type ChallengeResult = "pass" | "fail-maxloss" | "fail-daily" | "dead";

export interface ChallengeRecord {
  phase: number;
  start: string;
  end: string;
  result: ChallengeResult;
  days: number;
}

export interface PortfolioResult {
  challenges: ChallengeRecord[];
  funded: number;
  /** Kalenderdage fra start af fase 1 til bestået sidste fase */
  daysToFunded: number[];
  breaches: number;
  dead: number;
  taken: number;
  skipped: { maxOpen: number; currency: number; size: number };
  /** Største daglige tab målt fra dagens start til dagens værste kurs, i % af kontoen */
  worstDayPct: number;
  /** Største fald fra top i en challenge, i % af kontoen */
  worstDrawdownPct: number;
  /** Realiseret R-sum af tagne handler (uvægtet) */
  takenR: number;
  /** Saldo inkl. åbne positioner ved hver dags close: [dag, equity] */
  equity: [string, number][];
  /** De handler, der faktisk blev taget (i rækkefølge) */
  takenList: Trade[];
  /** Udbetalinger i funded-fasen (kun med cfg.fundedPayout): [dag, USD til traderen] */
  payouts: [string, number][];
}

const DAY_MS = 86400000;
const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;

interface OpenPos {
  t: Trade;
  lots: number;
  /** Faktisk tab i USD, hvis stoppet rammes præcist (bruges til buffer og samlet risiko) */
  riskUsd: number;
  /** USD pr. 1R i motorens regnskab (R måles i signalets stopafstand) */
  rUsd: number;
}

/**
 * @param usdPerUnit  USD-værdi af én enhed quote-valuta for parret på en given dag
 */
export function simulatePortfolio(
  trades: Trade[],
  bars: Record<string, Bar[]>,
  pairs: Record<string, PairInfo>,
  usdPerUnit: (sym: string, day: string) => number,
  cfg: PortfolioConfig,
): PortfolioResult {
  // Kalender og opslag
  const bySym: Record<string, Map<string, Bar>> = {};
  const days = new Set<string>();
  for (const [s, list] of Object.entries(bars)) {
    bySym[s] = new Map(list.map((b) => [b.d, b]));
    for (const b of list) days.add(b.d);
  }
  const calendar = [...days].sort();
  const entriesByDay = new Map<string, Trade[]>();
  const symOrder = Object.keys(pairs);
  for (const t of trades) {
    const l = entriesByDay.get(t.entryDate) ?? [];
    l.push(t);
    entriesByDay.set(t.entryDate, l);
  }
  const prio = cfg.priority;
  for (const l of entriesByDay.values())
    l.sort((a, b) => (prio ? prio(a) - prio(b) : 0) || symOrder.indexOf(a.sym) - symOrder.indexOf(b.sym));

  const A = cfg.acctSize;
  const hardFloor = A * (1 - cfg.maxLossPct / 100);
  const softFloor = hardFloor + A * cfg.safetyPct;
  const dayLoss = (A * cfg.dayLossPct) / 100;
  const gap = cfg.gapStressR ?? 0;

  const res: PortfolioResult = {
    challenges: [],
    funded: 0,
    daysToFunded: [],
    breaches: 0,
    dead: 0,
    taken: 0,
    skipped: { maxOpen: 0, currency: 0, size: 0 },
    worstDayPct: 0,
    worstDrawdownPct: 0,
    takenR: 0,
    equity: [],
    takenList: [],
    payouts: [],
  };

  let phase = 0;
  let balance = cfg.startBalance ?? A;
  let open: OpenPos[] = [];
  let startDay = calendar[0];
  let fundedStart = calendar[0];
  let dayStartEquity = balance;
  let peak = balance;
  let resetNext = false;

  const pnl = (p: OpenPos, r: number) => r * p.rUsd;
  const markAt = (p: OpenPos, px: number, d: string) => (px - p.t.entryPx) * p.t.side * p.lots * cfg.lotUnits * usdPerUnit(p.t.sym, d);

  const endChallenge = (d: string, result: ChallengeResult) => {
    res.challenges.push({ phase: phase + 1, start: startDay, end: d, result, days: dayNum(d) - dayNum(startDay) });
    if (result === "pass") {
      if (phase === cfg.phases.length - 1) {
        res.funded += 1;
        res.daysToFunded.push(dayNum(d) - dayNum(fundedStart));
        phase = cfg.fundedPayout ? cfg.phases.length : 0;
      } else {
        phase += 1;
      }
    } else {
      if (result === "dead") res.dead += 1;
      else res.breaches += 1;
      phase = 0;
    }
    resetNext = true;
  };

  for (let di = 0; di < calendar.length; di++) {
    const d = calendar[di];
    if (resetNext) {
      // Ny challenge (eller næste fase) starter med frisk konto og tom bog
      balance = A;
      open = [];
      startDay = d;
      if (phase === 0) fundedStart = d;
      dayStartEquity = A;
      peak = A;
      resetNext = false;
    }

    // 1) Exit-signaler fra i går fyldes på åbningen
    const stillOpen: OpenPos[] = [];
    for (const p of open) {
      if (p.t.exitDate === d && p.t.reason !== "stop") {
        balance += pnl(p, p.t.r);
        res.takenR += p.t.r;
      } else stillOpen.push(p);
    }
    open = stillOpen;
    // Exits på åbningen (17:00 New York) ligger før FTMO's midnat (CE(S)T) og tæller med i dagens grundlag
    const base = cfg.dayLossBase ?? "balance";
    const dayBase = base === "equity" ? dayStartEquity : base === "max" ? Math.max(dayStartEquity, balance) : balance;

    // 2) Nye entries på åbningen
    const prevDay = di > 0 ? calendar[di - 1] : d;
    for (const t of entriesByDay.get(d) ?? []) {
      if (open.length >= cfg.maxOpen) {
        res.skipped.maxOpen += 1;
        continue;
      }
      if (cfg.currencyRule) {
        const pi = pairs[t.sym];
        const exp = (q: OpenPos) => {
          const pq = pairs[q.t.sym];
          return new Map([
            [pq.base, q.t.side],
            [pq.quote, -q.t.side],
          ]);
        };
        const mine = new Map([
          [pi.base, t.side],
          [pi.quote, -t.side],
        ]);
        const clash = open.some((q) => {
          const e = exp(q);
          for (const [c, sgn] of mine) if (e.get(c) === sgn) return true;
          return false;
        });
        if (clash) {
          res.skipped.currency += 1;
          continue;
        }
      }
      const openRisk = open.reduce((s, p) => s + p.riskUsd, 0);
      const cushion = balance - softFloor - openRisk;
      const heatRoom = cfg.heatCapPct !== undefined ? cfg.heatCapPct * A - openRisk : Infinity;
      const risk = Math.max(0, Math.min(cfg.kCush * cushion, cfg.capPct * A, heatRoom));
      const rpl = t.dist * usdPerUnit(t.sym, prevDay) * cfg.lotUnits;
      // Faktisk afstand fra entry til stop i forhold til den planlagte (1 = intet gap)
      const gapK = cfg.gapAwareSizing ? Math.max(1, ((t.entryPx - t.stop) * t.side) / t.dist) : 1;
      const lots = floorToStep(risk / (rpl * gapK), cfg.lotStep);
      if (!(lots >= cfg.lotStep - 1e-12)) {
        res.skipped.size += 1;
        if (open.length === 0 && cfg.deadOnSkip !== false) {
          endChallenge(d, "dead");
          break;
        }
        continue;
      }
      open.push({ t, lots, riskUsd: lots * rpl * gapK, rUsd: lots * rpl });
      res.taken += 1;
      res.takenList.push(t);
    }
    if (resetNext) continue;

    // 3) Stop-outs i løbet af dagen og værste kurs for resten
    let realizedToday = 0;
    const remaining: OpenPos[] = [];
    for (const p of open) {
      if (p.t.exitDate === d && p.t.reason === "stop") {
        const r = p.t.r - gap;
        realizedToday += pnl(p, r);
        res.takenR += r;
      } else remaining.push(p);
    }
    balance += realizedToday;
    open = remaining;
    const worstMarks = open.map((p) => {
      const b = bySym[p.t.sym]?.get(d);
      return b ? markAt(p, p.t.side > 0 ? b.l : b.h, d) : 0;
    });
    const worstFloat = worstMarks.reduce((s, x) => s + x, 0);
    const equityWorst = balance + worstFloat;
    const dayDrop = dayBase - equityWorst;
    if (dayDrop / A > res.worstDayPct / 100) res.worstDayPct = (100 * dayDrop) / A;
    if ((peak - equityWorst) / A > res.worstDrawdownPct / 100) res.worstDrawdownPct = (100 * (peak - equityWorst)) / A;
    if (equityWorst <= hardFloor) {
      endChallenge(d, "fail-maxloss");
      continue;
    }
    if (dayDrop >= dayLoss) {
      endChallenge(d, "fail-daily");
      continue;
    }

    // 3b) Pass-TP. Konservativt: stop og brud er tjekket først, og de andre åbne handler
    //     regnes til dagens værste kurs, når det vurderes om én handels TP blev ramt.
    const isFunded = phase >= cfg.phases.length;
    if (!isFunded && cfg.passTpBufPct !== undefined && open.length > 0) {
      const goal = A * (1 + cfg.phases[phase] / 100 + cfg.passTpBufPct);
      const hit = open.some((p, i) => {
        const b = bySym[p.t.sym]?.get(d);
        return !!b && balance + markAt(p, p.t.side > 0 ? b.h : b.l, d) + (worstFloat - worstMarks[i]) >= goal;
      });
      if (hit) {
        res.equity.push([d, Math.round(goal * 100) / 100]);
        endChallenge(d, "pass");
        continue;
      }
    }

    // 4) Close: mærk til close, tjek target
    let closeFloat = 0;
    for (const p of open) {
      const b = bySym[p.t.sym]?.get(d);
      if (b) closeFloat += markAt(p, b.c, d);
    }
    const equityClose = balance + closeFloat;
    res.equity.push([d, Math.round(equityClose * 100) / 100]);
    peak = Math.max(peak, equityClose);
    if (isFunded) {
      // Månedlig udbetaling af lukket gevinst (funded-fase)
      const next = calendar[di + 1];
      if ((!next || next.slice(0, 7) !== d.slice(0, 7)) && balance > A) {
        res.payouts.push([d, cfg.fundedPayout!.split * (balance - A)]);
        balance = A;
        dayStartEquity = A + closeFloat;
        continue;
      }
    } else if (equityClose >= A * (1 + cfg.phases[phase] / 100)) {
      endChallenge(d, "pass");
      continue;
    }
    dayStartEquity = equityClose;
  }
  return res;
}

/** Valutaregel som ren funktion (bruges også af terminalen). */
export function currencyClash(
  cand: { sym: string; side: number },
  openTrades: { sym: string; side: number }[],
  pairs: Record<string, PairInfo>,
): string | null {
  const pi = pairs[cand.sym];
  if (!pi) return null;
  const mine: [string, number][] = [
    [pi.base, cand.side],
    [pi.quote, -cand.side],
  ];
  for (const o of openTrades) {
    const po = pairs[o.sym];
    if (!po) continue;
    for (const [c, sgn] of mine) {
      if ((po.base === c && o.side === sgn) || (po.quote === c && -o.side === sgn)) return c;
    }
  }
  return null;
}

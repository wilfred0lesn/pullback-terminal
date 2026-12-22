// Swarm worker 3 · exits, slots and sizing. Research only: nothing in src/ imports this file.
//
//  runExits()  = runEngine() from src/lib/quant/engine.ts + optional take-profit, partial + breakeven, ATR trail.
//                With no options it must reproduce runEngine() trade for trade (checked on every run and in tests/).
//  buildStream = turns trades into day-by-day R paths on a shared calendar.
//  simulate()  = one FTMO attempt (phase 1 -> phase 2) over any sequence of source days, so the same code runs
//                the historical replay (days in order) and the block-bootstrap Monte Carlo (days resampled).
import type { EngineParams, SymbolSpec } from "../../src/lib/config";
import { runEngine, type Bar, type ExitReason, type Trade } from "../../src/lib/quant/engine";
import { floorToStep } from "../../src/lib/quant/sizing";

export interface ExitOpts {
  /** Full take-profit limit at this many R from the entry fill */
  tpR?: number;
  /** Close `frac` at `atR`; `be` moves the stop on the rest to the entry price */
  partial?: { atR: number; frac: number; be: boolean };
  /** Once a bar has reached +afterR, trail the stop atrMult × ATR behind the best price (from the next bar) */
  trail?: { afterR: number; atrMult: number };
}
export interface Leg {
  /** Bar index of the fill */
  i: number;
  kind: "open" | "stop" | "limit";
  frac: number;
  /** R contribution after costs, already multiplied by frac */
  r: number;
}
export type XReason = ExitReason | "tp";
export interface XTrade extends Omit<Trade, "reason"> {
  reason: XReason;
  fill: number;
  exitIdx: number;
  legs: Leg[];
}

/** Swap nights per bar: the bar's own night, Wednesday counts three. */
const nightsOf = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 3 ? 3 : 1);

export function runExits(sym: string, bars: Bar[], pip: number, p: EngineParams, x: ExitOpts = {}): XTrade[] {
  // Indicators come from the real engine, so signals cannot drift from production.
  const e = runEngine(sym, bars, pip, p);
  const n = bars.length;
  const cost = p.costPips * pip;
  const slip = (p.stopSlipPips ?? 0) * pip;
  const swap = (p.swapPipsPerNight ?? 0) * pip;
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + nightsOf(bars[i].d);
  const out: XTrade[] = [];
  let pos = 0;
  let fill = 0;
  let sigI = -1;
  let stp = NaN;
  let stop0 = NaN;
  let dist = NaN;
  let ent = NaN;
  let frac = 1;
  let best = NaN;
  let legs: Leg[] = [];
  let pend: XReason | null = null;
  let pendPos = 0;
  let pendI = -1;
  const leg = (i: number, side: number, px: number, f: number, kind: Leg["kind"]) =>
    legs.push({ i, kind, frac: f, r: (f * ((px - ent) * side - 2 * cost - swap * (cum[i] - cum[fill]))) / dist });
  const book = (side: number, i: number, lastBar: number, px: number, reason: XReason) =>
    out.push({
      sym, side: side > 0 ? 1 : -1, signalDate: bars[sigI].d, entryDate: bars[fill].d, entryPx: ent, stop: stop0, dist,
      exitDate: bars[i].d, exitPx: px, reason, r: legs.reduce((s, l) => s + l.r, 0), bars: lastBar - fill + 1,
      counted: bars[fill].d >= p.btStart, fill, exitIdx: i, legs,
    });

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    let exited = false;
    if (pend) {
      leg(i, pendPos, b.o, frac, "open");
      book(pendPos, i, pendI, b.o, pend);
      pend = null;
    }
    if (pos !== 0 && i === fill) {
      ent = b.o;
      best = b.o;
      frac = 1;
      legs = [];
    }
    if (pos !== 0 && i >= fill) {
      const long = pos > 0;
      const reach = (lvl: number) => (long ? b.h >= lvl : b.l <= lvl);
      const limitPx = (lvl: number) => (long ? Math.max(b.o, lvl) : Math.min(b.o, lvl));
      const stopNow = (px: number) => {
        leg(i, pos, px, frac, "stop");
        book(pos, i, i, px, "stop");
        pos = 0;
      };
      if (long ? b.l <= stp : b.h >= stp) {
        // Stop and target in the same bar: the stop is assumed to come first.
        stopNow(long ? Math.min(b.o, stp) - slip : Math.max(b.o, stp) + slip);
      } else {
        const tp = x.tpR !== undefined ? ent + pos * x.tpR * dist : NaN;
        if (x.tpR !== undefined && reach(tp)) {
          leg(i, pos, limitPx(tp), frac, "limit");
          book(pos, i, i, limitPx(tp), "tp");
          pos = 0;
        } else {
          if (x.partial && frac === 1 && reach(ent + pos * x.partial.atR * dist)) {
            leg(i, pos, limitPx(ent + pos * x.partial.atR * dist), x.partial.frac, "limit");
            frac = 1 - x.partial.frac;
            if (x.partial.be) {
              stp = long ? Math.max(stp, ent) : Math.min(stp, ent);
              // Closing back through entry after the partial proves the breakeven stop was hit in this bar.
              if (long ? b.c <= stp : b.c >= stp) stopNow(stp - pos * slip);
            }
          }
          if (pos !== 0) {
            const mX = long ? b.c > e.exitMa[i] : b.c < e.exitMa[i];
            if (mX || i - fill >= p.maxBars) {
              exited = true;
              pend = mX ? "mean" : "time";
              pendPos = pos;
              pendI = i;
              pos = 0;
            } else if (x.trail) {
              best = long ? Math.max(best, b.h) : Math.min(best, b.l);
              if ((best - ent) * pos >= x.trail.afterR * dist) {
                const t = best - pos * x.trail.atrMult * e.atr[i];
                // A stop above the market cannot be placed: clamp at the close.
                stp = long ? Math.min(b.c, Math.max(stp, t)) : Math.max(b.c, Math.min(stp, t));
              }
            }
          }
        }
      }
    }
    if (pos === 0 && !exited) {
      const reg = e.regime[i];
      const z = e.z[i];
      const side = reg > p.regimeThr && z < -p.zIn ? 1 : reg < -p.regimeThr && z > p.zIn ? -1 : 0;
      if (side !== 0) {
        pos = side;
        fill = i + 1;
        sigI = i;
        dist = p.stopAtr * e.atr[i];
        stp = b.c - side * dist;
        stop0 = stp;
        ent = NaN;
      }
    }
  }
  return out;
}

// ── Day paths ───────────────────────────────────────────────────────────────

/** One trade as a day-by-day path. Index 0 = entry day. All values in R of the signal's stop distance. */
export interface PathTrade {
  t: XTrade;
  base: string;
  quote: string;
  /** USD per 1.00 lot at one stop distance, priced on the day before entry */
  rpl: number;
  /** Actual entry-to-stop distance / planned, never below 1 (gap-aware lots) */
  gapK: number;
  /** Highest possible cost in R if held to the time stop and then stopped (spread, slippage, swap) */
  worstCostR: number;
  /** Round-trip spread + commission in R: "cheapest first" priority as in the live terminal */
  costR: number;
  len: number;
  /** Fraction still open at the start of the day */
  frac: Float64Array;
  openR: Float64Array;
  openDone: Uint8Array;
  stopR: Float64Array;
  stopFrac: Float64Array;
  worst: Float64Array;
  best: Float64Array;
  lateR: Float64Array;
  lateStopFrac: Float64Array;
  close: Float64Array;
  /** 1 = nothing left after this day */
  done: Uint8Array;
}
export interface Stream {
  cal: string[];
  /** Day numbers for calendar-day arithmetic */
  dn: Int32Array;
  byDay: PathTrade[][];
  all: PathTrade[];
}

export interface PathOpts {
  /** Reproduce simulatePortfolio() exactly: marks ignore costs, and a missing bar marks to entry */
  legacy?: boolean;
}

export function buildStream(
  cal: string[],
  specs: SymbolSpec[],
  bars: Record<string, Bar[]>,
  trades: XTrade[],
  usd: (s: string, d: string) => number,
  params: (s: string) => EngineParams,
  o: PathOpts = {},
): Stream {
  const at = new Map(cal.map((d, i) => [d, i]));
  const spec = Object.fromEntries(specs.map((s) => [s.sym, s]));
  const order = Object.fromEntries(specs.map((s, i) => [s.sym, i]));
  const byDay: PathTrade[][] = cal.map(() => []);
  const all: PathTrade[] = [];
  for (const t of trades) {
    const e = at.get(t.entryDate);
    const xx = at.get(t.exitDate);
    if (e === undefined || xx === undefined) continue;
    const s = spec[t.sym];
    const p = params(t.sym);
    const cost = p.costPips * s.pip;
    const swap = (p.swapPipsPerNight ?? 0) * s.pip;
    const B = bars[t.sym];
    const usd0 = usd(t.sym, cal[Math.max(0, e - 1)]);
    const len = xx - e + 1;
    const F = () => new Float64Array(len);
    const pt: PathTrade = {
      t, base: s.base, quote: s.quote, rpl: t.dist * usd0 * 100000,
      gapK: Math.max(1, ((t.entryPx - t.stop) * t.side) / t.dist),
      worstCostR: (2 * cost + (p.stopSlipPips ?? 0) * s.pip + swap * (p.maxBars + 1 + 2 * Math.ceil((p.maxBars + 1) / 5))) / t.dist,
      costR: (2 * cost) / t.dist,
      len, frac: F(), openR: F(), openDone: new Uint8Array(len), stopR: F(), stopFrac: F(), worst: F(), best: F(), lateR: F(),
      lateStopFrac: F(), close: F(), done: new Uint8Array(len),
    };
    let bi = t.fill;
    let frac = 1;
    let nights = 0;
    let lastClose = 0;
    for (let k = 0; k < len; k++) {
      const d = cal[e + k];
      pt.frac[k] = frac;
      while (bi < B.length && B[bi].d < d) bi++;
      const b = B[bi]?.d === d ? B[bi] : null;
      if (!b) {
        const v = o.legacy ? 0 : lastClose;
        pt.worst[k] = pt.best[k] = pt.close[k] = v;
        continue;
      }
      const fx = usd(t.sym, d) / usd0;
      const c = o.legacy ? 0 : (2 * cost + swap * nights) / t.dist;
      const mark = (px: number) => (((px - t.entryPx) * t.side) / t.dist) * fx - c;
      const today = t.legs.filter((l) => l.i === bi);
      const lim = today.find((l) => l.kind === "limit");
      const stop = today.find((l) => l.kind === "stop");
      const opn = today.find((l) => l.kind === "open");
      if (opn) {
        pt.openR[k] = opn.r;
        pt.openDone[k] = 1;
        pt.done[k] = 1;
        break;
      }
      if (stop && !lim) {
        pt.stopR[k] = stop.r;
        pt.stopFrac[k] = stop.frac;
        pt.done[k] = 1;
        break;
      }
      const lo = mark(t.side > 0 ? b.l : b.h);
      const hi = mark(t.side > 0 ? b.h : b.l);
      pt.worst[k] = frac * lo; // before any same-day partial: conservative
      if (lim) {
        const rest = frac - lim.frac;
        pt.best[k] = lim.r + (stop ? 0 : rest * hi);
        pt.lateR[k] = lim.r + (stop ? stop.r : 0);
        pt.lateStopFrac[k] = stop ? stop.frac : 0;
        frac = stop ? 0 : rest;
        if (frac < 1e-9) pt.done[k] = 1;
      } else pt.best[k] = frac * hi;
      pt.close[k] = frac * mark(b.c);
      lastClose = pt.close[k];
      nights += nightsOf(d);
    }
    byDay[e].push(pt);
    all.push(pt);
  }
  for (const l of byDay) l.sort((a, b) => a.costR - b.costR || order[a.t.sym] - order[b.t.sym]);
  return { cal, dn: Int32Array.from(cal, (d) => Date.parse(`${d}T00:00:00Z`) / 86400000), byDay, all };
}

// ── FTMO simulator ──────────────────────────────────────────────────────────

export interface SimCfg {
  acct: number;
  kCush: number;
  capPct: number;
  maxOpen: number;
  /** none · direction = live rule (same currency, same direction) · strict = no shared currency at all */
  ccy: "none" | "direction" | "strict";
  /** Ceiling on total open risk as a fraction of the account */
  heat?: number;
  /** Replace capPct/heat by the exact ceiling per trade: 4.85 % / (2 + that trade's own worst cost) */
  exactGapCap?: boolean;
  /** Never risk more than needMult × the USD still missing to the target */
  needMult?: number;
  phases: number[];
  startBalance?: number;
  /** Extra loss in R on every stop-out */
  gapR?: number;
  /** Cost in R subtracted from every trade (edge haircut) */
  shiftR?: number;
  legacy?: boolean;
  /** Fixed size, no target, no floor: measures R and % through the slots */
  flat?: boolean;
}
export type End = "pass" | "daily" | "maxloss" | "dead" | "open";
export interface SimOut {
  /** Outcome per phase attempted */
  phases: { end: End; endStep: number; trades: number; entryDays: number }[];
  maxDayDD: number;
  /** Largest fall below the starting balance, % of account (FTMO's static total loss) */
  maxTotalDD: number;
  /** Largest fall from the running peak, % */
  maxPeakDD: number;
  /** Lowest buffer seen as a fraction of the full buffer */
  minBuffer: number;
  /** Every open trade stops the same day with a 1R gap: worst loss vs the day's base, % */
  gapDay: number;
  /** Days on which that event would break the daily or the total limit */
  gapBreachDays: number;
  posDays: number;
  taken: { p: PathTrade; riskPct: number; day: number }[];
}
interface Pos {
  p: PathTrade;
  k: number;
  risk: number;
  r$: number;
}
const DAY_LIMIT = 5;
const SAFETY = 0.0015;
const TP_BUF = 0.0005;
const STRESS_ROOM = 0.0485;

export function simulate(st: Stream, days: ArrayLike<number>, cfg: SimCfg, prio?: (p: PathTrade) => number, record = false): SimOut {
  const A = cfg.acct;
  const hard = A * 0.9;
  const soft = hard + A * SAFETY;
  const gap = cfg.gapR ?? 0;
  const shift = cfg.shiftR ?? 0;
  const out: SimOut = { phases: [], maxDayDD: 0, maxTotalDD: 0, maxPeakDD: 0, minBuffer: 1, gapDay: 0, gapBreachDays: 0, posDays: 0, taken: [] };
  let ph = 0;
  let bal = cfg.startBalance ?? A;
  let peak = bal;
  let open: Pos[] = [];
  let trades = 0;
  let entryDays = 0;
  let reset = false;
  /** Returns true when the attempt is over */
  const finish = (end: End, step: number): boolean => {
    out.phases.push({ end, endStep: step, trades, entryDays });
    if (end !== "pass" || ph === cfg.phases.length - 1) return true;
    ph++;
    reset = true;
    return false;
  };
  for (let s = 0; s < days.length; s++) {
    const day = days[s];
    if (reset) {
      bal = A;
      peak = A;
      open = [];
      trades = 0;
      entryDays = 0;
      reset = false;
    }
    const target = A * (1 + cfg.phases[ph] / 100);
    // 1) Yesterday's exit signals fill at the open
    if (open.length) {
      const keep: Pos[] = [];
      for (const q of open) {
        if (q.p.openDone[q.k]) bal += (q.p.openR[q.k] - shift) * q.r$;
        else keep.push(q);
      }
      open = keep;
    }
    if (!cfg.legacy && !cfg.flat && !open.length && bal >= target) {
      if (finish("pass", s)) return out;
      continue;
    }
    const base = bal;
    // 2) Entries at the open
    let ents = st.byDay[day];
    if (ents.length) {
      if (prio && ents.length > 1) ents = [...ents].sort((a, b) => prio(a) - prio(b));
      let entered = false;
      let ended = false;
      for (const p of ents) {
        if (open.length >= cfg.maxOpen) break;
        if (cfg.ccy !== "none" && open.some((q) => clash(p, q.p, cfg.ccy === "strict"))) continue;
        const openRisk = open.reduce((a, q) => a + q.risk, 0);
        let cap = cfg.capPct * A;
        let room = cfg.heat !== undefined ? cfg.heat * A - openRisk : Infinity;
        if (cfg.exactGapCap) {
          cap = (STRESS_ROOM / (2 + p.worstCostR)) * A;
          room = Infinity;
        }
        let risk = Math.min(cap, room);
        if (!cfg.flat) {
          risk = Math.min(risk, cfg.kCush * (bal - soft - openRisk));
          if (cfg.needMult !== undefined) risk = Math.min(risk, cfg.needMult * (target + A * TP_BUF - bal));
        }
        const lots = floorToStep(Math.max(0, risk) / (p.rpl * p.gapK), 0.01);
        if (!(lots >= 0.01 - 1e-12)) {
          if (open.length === 0 && !cfg.flat) {
            ended = true;
            break;
          }
          continue;
        }
        open.push({ p, k: 0, risk: lots * p.rpl * p.gapK, r$: lots * p.rpl });
        trades++;
        entered = true;
        if (record) out.taken.push({ p, riskPct: (100 * lots * p.rpl) / A, day });
      }
      if (entered) entryDays++;
      if (ended) {
        if (finish("dead", s)) return out;
        continue;
      }
    }
    if (open.length) {
      out.posDays++;
      let g = 0;
      for (const q of open) g += q.p.frac[q.k] * (q.risk + q.r$ * (1 + q.p.worstCostR));
      const gp = (100 * g) / A;
      if (gp > out.gapDay) out.gapDay = gp;
      if (gp >= DAY_LIMIT - 1e-9 || (!cfg.flat && bal - g <= hard)) out.gapBreachDays++;
    }
    // 3) Stops, then the day's worst price for everything still open
    let worst = 0;
    let nLive = 0;
    for (const q of open) {
      if (q.p.stopFrac[q.k] > 0) {
        bal += (q.p.stopR[q.k] - gap * q.p.stopFrac[q.k] - shift) * q.r$;
        q.k = -1;
      } else {
        worst += (q.p.worst[q.k] - shift) * q.r$;
        nLive++;
      }
    }
    if (nLive < open.length) open = open.filter((q) => q.k >= 0);
    if (!cfg.flat) {
      const eqW = bal + worst;
      const drop = base - eqW;
      out.maxDayDD = Math.max(out.maxDayDD, (100 * drop) / A);
      out.maxTotalDD = Math.max(out.maxTotalDD, (100 * (A - eqW)) / A);
      out.maxPeakDD = Math.max(out.maxPeakDD, (100 * (peak - eqW)) / A);
      if (eqW <= hard || drop >= (A * DAY_LIMIT) / 100) {
        if (finish(eqW <= hard ? "maxloss" : "daily", s)) return out;
        continue;
      }
      // 3b) Account-level take-profit; other open trades are valued at their worst price of the day
      const goal = target + A * TP_BUF;
      if (open.some((q) => bal + (q.p.best[q.k] - shift) * q.r$ + worst - (q.p.worst[q.k] - shift) * q.r$ >= goal)) {
        if (finish("pass", s)) return out;
        continue;
      }
    }
    // 3c) Limits (take-profit / partial, and a breakeven stop hit after the partial)
    let float = 0;
    const keep: Pos[] = [];
    for (const q of open) {
      const k = q.k;
      bal += (q.p.lateR[k] - gap * q.p.lateStopFrac[k]) * q.r$;
      if (q.p.done[k]) {
        bal -= shift * q.r$;
        continue;
      }
      float += (q.p.close[k] - shift) * q.r$;
      q.k++;
      keep.push(q);
    }
    open = keep;
    // 4) Close
    if (!cfg.flat) {
      const eq = bal + float;
      peak = Math.max(peak, eq);
      out.minBuffer = Math.min(out.minBuffer, (bal - soft) / (A - soft));
      const drop = base - eq;
      if (eq <= hard || drop >= (A * DAY_LIMIT) / 100) {
        if (finish(eq <= hard ? "maxloss" : "daily", s)) return out;
        continue;
      }
      if (eq >= target && finish("pass", s)) return out;
    }
  }
  if (!reset) out.phases.push({ end: "open", endStep: days.length, trades, entryDays });
  return out;
}

export function clash(a: PathTrade, b: PathTrade, strict: boolean): boolean {
  const ea: [string, number][] = [[a.base, a.t.side], [a.quote, -a.t.side]];
  const eb: [string, number][] = [[b.base, b.t.side], [b.quote, -b.t.side]];
  return ea.some(([c, s]) => eb.some(([d, u]) => c === d && (strict || s === u)));
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

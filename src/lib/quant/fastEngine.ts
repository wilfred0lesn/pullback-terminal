// Fast research engine. Bit-for-bit the same numbers as runEngine(), simulatePortfolio() and
// simulateChallenge(); it only removes repeated work:
//  - indicators are computed once per length in the original operand order and then cached
//  - swap nights come from a prefix sum instead of parsing dates per trade
//  - the portfolio runs on an integer calendar and jumps over days with no position and no entry
//  - rolling starts share one calendar and trade table instead of filtering bars per start
//  - Monte Carlo draws the same random numbers in the same order, but stops working on finished paths
// Floating-point expressions keep the operand order of the originals on purpose. Do not "simplify" them.
// The reference implementations remain the source of truth; tests/swarm-fast-engine.test.ts guards parity.

import type { EngineParams } from "../config";
import type { ChallengeResult, PairInfo, PortfolioConfig, PortfolioResult } from "../research/portfolio";
import type { Bar, EngineResult, EngineStats, ExitReason, Sig, Trade } from "./engine";
import { atr, sma, stdevPop, tanhClamped } from "./indicators";
import type { McInput, McPath, McResult } from "./montecarlo";
import { floorToStep } from "./sizing";

// ── Prepared series and indicator cache ─────────────────────────────────────

export interface FastSeries {
  sym: string;
  n: number;
  d: string[];
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  /** nights[k] = swap nights in bars 0..k-1 (Wednesday counts 3) */
  nights: Int32Array;
  ret: Float64Array;
  /** Cached arrays are shared between runs: treat them as read-only */
  cache: Map<string, Float64Array>;
}

const MONTH_SHIFT = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];

/** Weekday of YYYY-MM-DD without allocating a Date (Sakamoto's method) */
export function isWednesday(d: string): boolean {
  const g = (i: number) => d.charCodeAt(i) - 48;
  const m = g(5) * 10 + g(6);
  const y = g(0) * 1000 + g(1) * 100 + g(2) * 10 + g(3) - (m < 3 ? 1 : 0);
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + MONTH_SHIFT[m - 1] + g(8) * 10 + g(9)) % 7 === 3;
}

/**
 * stdevPop() of the return series (NaN only at index 0). Four windows are summed side by side; each window
 * still adds its own values in the original order, so every bit matches. A running sum would not.
 */
function stdevReturns(ret: Float64Array, len: number): Float64Array {
  const n = ret.length;
  for (let i = 1; i < n; i++) if (Number.isNaN(ret[i])) return stdevPop(ret, len);
  if (!Number.isInteger(len) || len < 1) return stdevPop(ret, len);
  const out = new Float64Array(n).fill(NaN);
  let i = len; // the first window that leaves out index 0
  for (; i + 3 < n; i += 4) {
    const a = i - len + 1;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (let j = a, e = a + len; j < e; j++) {
      s0 += ret[j];
      s1 += ret[j + 1];
      s2 += ret[j + 2];
      s3 += ret[j + 3];
    }
    const m0 = s0 / len;
    const m1 = s1 / len;
    const m2 = s2 / len;
    const m3 = s3 / len;
    s0 = s1 = s2 = s3 = 0;
    for (let j = a, e = a + len; j < e; j++) {
      const d0 = ret[j] - m0;
      const d1 = ret[j + 1] - m1;
      const d2 = ret[j + 2] - m2;
      const d3 = ret[j + 3] - m3;
      s0 += d0 * d0;
      s1 += d1 * d1;
      s2 += d2 * d2;
      s3 += d3 * d3;
    }
    out[i] = Math.sqrt(s0 / len);
    out[i + 1] = Math.sqrt(s1 / len);
    out[i + 2] = Math.sqrt(s2 / len);
    out[i + 3] = Math.sqrt(s3 / len);
  }
  for (; i < n; i++) {
    let sum = 0;
    for (let j = i - len + 1; j <= i; j++) sum += ret[j];
    const mean = sum / len;
    let ss = 0;
    for (let j = i - len + 1; j <= i; j++) {
      const dv = ret[j] - mean;
      ss += dv * dv;
    }
    out[i] = Math.sqrt(ss / len);
  }
  return out;
}

export function prepareSeries(sym: string, bars: Bar[]): FastSeries {
  const n = bars.length;
  const s: FastSeries = {
    sym,
    n,
    d: bars.map((b) => b.d),
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    nights: new Int32Array(n + 1),
    ret: new Float64Array(n).fill(NaN),
    cache: new Map(),
  };
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    s.o[i] = b.o;
    s.h[i] = b.h;
    s.l[i] = b.l;
    s.c[i] = b.c;
    s.nights[i + 1] = s.nights[i] + (isWednesday(b.d) ? 3 : 1);
  }
  for (let i = 1; i < n; i++) s.ret[i] = Math.log(s.c[i] / s.c[i - 1]);
  return s;
}

function memo(s: FastSeries, key: string, make: () => Float64Array): Float64Array {
  let a = s.cache.get(key);
  if (!a) s.cache.set(key, (a = make()));
  return a;
}

interface Indicators {
  score: Float64Array;
  regime: Float64Array;
  atr: Float64Array;
  mean: Float64Array;
  exitMa: Float64Array;
  z: Float64Array;
}

function trendPart(s: FastSeries, volLen: number, lb: number): Float64Array {
  return memo(s, `t${volLen}|${lb}`, () => {
    const { n, c } = s;
    const vol = memo(s, `v${volLen}`, () => stdevReturns(s.ret, volLen));
    const sq = Math.sqrt(lb);
    const out = new Float64Array(n).fill(NaN);
    for (let i = lb; i < n; i++) if (!Number.isNaN(vol[i])) out[i] = tanhClamped(Math.log(c[i] / c[i - lb]) / (vol[i] * sq));
    return out;
  });
}

function indicators(s: FastSeries, p: EngineParams): Indicators {
  const { n, c } = s;
  const sk = `${p.volLen}|${p.lb1}|${p.lb2}|${p.lb3}`;
  const score = memo(s, `s${sk}`, () => {
    const t1 = trendPart(s, p.volLen, p.lb1);
    const t2 = trendPart(s, p.volLen, p.lb2);
    const t3 = trendPart(s, p.volLen, p.lb3);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = (t1[i] + t2[i] + t3[i]) / 3;
    return out;
  });
  const regime = memo(s, `r${sk}`, () => {
    const out = new Float64Array(n).fill(NaN);
    for (let i = 1; i < n; i++) out[i] = score[i - 1];
    return out;
  });
  const a = memo(s, `a${p.atrLen}`, () => atr(s.h, s.l, c, p.atrLen));
  const mean = memo(s, `m${p.meanLen}`, () => sma(c, p.meanLen));
  const exitMa = memo(s, `m${p.exitLen}`, () => sma(c, p.exitLen));
  const z = memo(s, `z${p.meanLen}|${p.atrLen}`, () => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = (c[i] - mean[i]) / a[i];
    return out;
  });
  return { score, regime, atr: a, mean, exitMa, z };
}

// ── Trades as reusable columns ──────────────────────────────────────────────

const REASON: ExitReason[] = ["stop", "mean", "time"];

export class TradeBuffer {
  n = 0;
  readonly sym: Int32Array;
  readonly side: Int8Array;
  readonly signal: Int32Array;
  readonly entry: Int32Array;
  readonly exit: Int32Array;
  readonly bars: Int32Array;
  readonly reason: Uint8Array;
  readonly counted: Uint8Array;
  readonly entryPx: Float64Array;
  readonly stop: Float64Array;
  readonly dist: Float64Array;
  readonly exitPx: Float64Array;
  readonly r: Float64Array;
  /** A symbol can never book more trades than it has bars, so capacity = total bars is always enough */
  constructor(readonly capacity: number) {
    this.sym = new Int32Array(capacity);
    this.side = new Int8Array(capacity);
    this.signal = new Int32Array(capacity);
    this.entry = new Int32Array(capacity);
    this.exit = new Int32Array(capacity);
    this.bars = new Int32Array(capacity);
    this.reason = new Uint8Array(capacity);
    this.counted = new Uint8Array(capacity);
    this.entryPx = new Float64Array(capacity);
    this.stop = new Float64Array(capacity);
    this.dist = new Float64Array(capacity);
    this.exitPx = new Float64Array(capacity);
    this.r = new Float64Array(capacity);
  }
}

export function materializeTrade(b: TradeBuffer, k: number, s: FastSeries): Trade {
  return {
    sym: s.sym,
    side: b.side[k] > 0 ? 1 : -1,
    signalDate: s.d[b.signal[k]] ?? "",
    entryDate: s.d[b.entry[k]] ?? "",
    entryPx: b.entryPx[k],
    stop: b.stop[k],
    dist: b.dist[k],
    exitDate: s.d[b.exit[k]],
    exitPx: b.exitPx[k],
    reason: REASON[b.reason[k]],
    r: b.r[k],
    bars: b.bars[k],
    counted: b.counted[k] === 1,
  };
}

interface BarOutputs {
  sig: Int8Array;
  pos: Int8Array;
  stop: Float64Array;
}

/** Same step order per bar as runEngine(). Appends to `buf`; allocates no per-bar or per-trade objects. */
function run(s: FastSeries, pip: number, p: EngineParams, ind: Indicators, buf: TradeBuffer, symIdx: number, out: BarOutputs | null) {
  const { n, o, h, l, c, d, nights } = s;
  const { regime, z, atr: a, exitMa } = ind;
  if (buf.n + n > buf.capacity) throw new Error("TradeBuffer is too small");
  const swapPx = (p.swapPipsPerNight ?? 0) * pip;
  const slipPx = (p.stopSlipPips ?? 0) * pip;
  const cost = p.costPips * pip;
  const thr = p.regimeThr;
  const zIn = p.zIn;
  let pos = 0;
  let fill = 0;
  let stp = NaN;
  let dist = NaN;
  let entPx = NaN;
  let cnt = 0;
  let pendX = 0;
  let pendReason = 0;
  let pendSigIdx = -1;
  let signalIdx = -1;
  let stoppedLast = false;

  for (let i = 0; i < n; i++) {
    let sig = 0;
    let exited = false;
    stoppedLast = false;
    if (pendX !== 0) {
      const r = ((o[i] - entPx) * pendX - 2 * cost - swapPx * (nights[i] - nights[fill])) / dist;
      const k = buf.n++;
      buf.sym[k] = symIdx;
      buf.side[k] = pendX;
      buf.signal[k] = signalIdx;
      buf.entry[k] = fill;
      buf.exit[k] = i;
      buf.bars[k] = pendSigIdx - fill + 1;
      buf.reason[k] = pendReason;
      buf.counted[k] = cnt;
      buf.entryPx[k] = entPx;
      buf.stop[k] = stp;
      buf.dist[k] = dist;
      buf.exitPx[k] = o[i];
      buf.r[k] = r;
      pendX = 0;
    }
    if (pos !== 0 && i === fill) {
      entPx = o[i];
      cnt = d[i] >= p.btStart ? 1 : 0;
    }
    if (pos !== 0 && i >= fill) {
      if (pos > 0 ? l[i] <= stp : h[i] >= stp) {
        const px = pos > 0 ? Math.min(o[i], stp) - slipPx : Math.max(o[i], stp) + slipPx;
        const r = ((px - entPx) * pos - 2 * cost - swapPx * (nights[i] - nights[fill])) / dist;
        const k = buf.n++;
        buf.sym[k] = symIdx;
        buf.side[k] = pos;
        buf.signal[k] = signalIdx;
        buf.entry[k] = fill;
        buf.exit[k] = i;
        buf.bars[k] = i - fill + 1;
        buf.reason[k] = 0;
        buf.counted[k] = cnt;
        buf.entryPx[k] = entPx;
        buf.stop[k] = stp;
        buf.dist[k] = dist;
        buf.exitPx[k] = px;
        buf.r[k] = r;
        pos = 0;
        stoppedLast = true;
      } else {
        const mX = pos > 0 ? c[i] > exitMa[i] : c[i] < exitMa[i];
        if (mX || i - fill >= p.maxBars) {
          sig = pos > 0 ? 2 : -2;
          exited = true;
          pendX = pos;
          pendReason = mX ? 1 : 2;
          pendSigIdx = i;
          pos = 0;
        }
      }
    }
    if (pos === 0 && !exited) {
      // NaN never satisfies a comparison, so warm-up bars fall through
      const zz = z[i];
      const reg = regime[i];
      if (zz < -zIn && reg > thr) {
        pos = 1;
        dist = p.stopAtr * a[i];
        stp = c[i] - dist;
      } else if (zz > zIn && reg < -thr) {
        pos = -1;
        dist = p.stopAtr * a[i];
        stp = c[i] + dist;
      }
      if (pos !== 0) {
        fill = i + 1;
        signalIdx = i;
        entPx = NaN;
        sig = pos;
      }
    }
    if (out) {
      out.sig[i] = sig;
      out.pos[i] = pos;
      out.stop[i] = pos !== 0 ? stp : NaN;
    }
  }
  return { pos, fill, stp, dist, entPx, pendX, pendReason, signalIdx, stoppedLast };
}

/** Hot path for sweeps: append all trades of one series to `buf`. */
export function fastTrades(s: FastSeries, pip: number, p: EngineParams, buf: TradeBuffer, symIdx = 0): void {
  run(s, pip, p, indicators(s, p), buf, symIdx, null);
}

/** Same result object as runEngine(), from a prepared series. Indicator arrays are SHARED with the cache (read-only). */
export function fastRunSeries(s: FastSeries, pip: number, p: EngineParams): EngineResult {
  const n = s.n;
  const ind = indicators(s, p);
  const buf = new TradeBuffer(n);
  const out: BarOutputs = { sig: new Int8Array(n), pos: new Int8Array(n), stop: new Float64Array(n) };
  const e = run(s, pip, p, ind, buf, 0, out);
  const trades: Trade[] = new Array(buf.n);
  const stats: EngineStats = { n: 0, wins: 0, sumR: 0, grossWin: 0, grossLoss: 0 };
  for (let k = 0; k < buf.n; k++) {
    trades[k] = materializeTrade(buf, k, s);
    if (!buf.counted[k]) continue;
    const r = buf.r[k];
    stats.n += 1;
    stats.sumR += r;
    if (r > 0) {
      stats.wins += 1;
      stats.grossWin += r;
    } else stats.grossLoss -= r;
  }
  const last = n - 1;
  const { pos, fill, pendX } = e;
  return {
    sym: s.sym,
    n,
    ...ind,
    ...out,
    trades,
    stats,
    state: {
      sig: (n > 0 ? out.sig[last] : 0) as Sig,
      pos,
      stop: pos !== 0 ? e.stp : NaN,
      dist: pos !== 0 || pendX !== 0 ? e.dist : NaN,
      fill,
      entryPx: pos !== 0 && last >= fill ? e.entPx : pendX !== 0 ? e.entPx : NaN,
      signalDate: (pos !== 0 || pendX !== 0) && e.signalIdx >= 0 ? s.d[e.signalIdx] : null,
      barsIn: pos !== 0 && last >= fill ? last - fill + 1 : 0,
      pendingExit: pendX,
      pendingReason: pendX !== 0 ? REASON[e.pendReason] : null,
      stoppedOut: e.stoppedLast,
    },
  };
}

const prepared = new WeakMap<Bar[], FastSeries>();

function unchanged(s: FastSeries, bars: Bar[]): boolean {
  if (s.n !== bars.length) return false;
  for (let i = 0; i < s.n; i++) {
    const b = bars[i];
    if (b.c !== s.c[i] || b.o !== s.o[i] || b.h !== s.h[i] || b.l !== s.l[i] || b.d !== s.d[i]) return false;
  }
  return true;
}

/**
 * Drop-in replacement for runEngine(). Remembers prepared series per `bars` array, re-checks that the bars are
 * unchanged, and returns private copies of the indicator arrays, so callers may mutate either freely.
 */
export function fastRunEngine(sym: string, bars: Bar[], pip: number, p: EngineParams): EngineResult {
  let s = prepared.get(bars);
  if (!s || s.sym !== sym || !unchanged(s, bars)) prepared.set(bars, (s = prepareSeries(sym, bars)));
  const r = fastRunSeries(s, pip, p);
  return { ...r, score: r.score.slice(), regime: r.regime.slice(), atr: r.atr.slice(), mean: r.mean.slice(), exitMa: r.exitMa.slice(), z: r.z.slice() };
}

// ── Portfolio on an integer calendar ────────────────────────────────────────

export interface FastMarket {
  syms: string[];
  symIdx: Map<string, number>;
  calendar: string[];
  calIdx: Map<string, number>;
  dayNum: Float64Array;
  /** Per symbol, aligned to the calendar */
  has: Uint8Array[];
  h: Float64Array[];
  l: Float64Array[];
  c: Float64Array[];
  usd: Float64Array[];
  /** Per symbol: bar index → calendar index */
  barToCal: Int32Array[];
  base: Int32Array;
  quote: Int32Array;
}

/** `usdPerUnit` must be a pure function; it is evaluated once per symbol and day. */
export function prepareMarket(bars: Record<string, Bar[]>, pairs: Record<string, PairInfo>, usdPerUnit: (sym: string, day: string) => number): FastMarket {
  // Order = Object.keys(pairs): the tie-break for same-day entries in simulatePortfolio()
  const syms = Object.keys(pairs);
  for (const s of Object.keys(bars)) if (!pairs[s]) throw new Error(`No pair info for ${s}`);
  const calendar = [...new Set(Object.values(bars).flatMap((b) => b.map((x) => x.d)))].sort();
  const calIdx = new Map(calendar.map((d, i) => [d, i]));
  const m = calendar.length;
  const ccy = new Map<string, number>();
  const code = (x: string) => {
    if (!ccy.has(x)) ccy.set(x, ccy.size);
    return ccy.get(x)!;
  };
  const mk: FastMarket = {
    syms,
    symIdx: new Map(syms.map((s, i) => [s, i])),
    calendar,
    calIdx,
    dayNum: Float64Array.from(calendar, (d) => Date.parse(`${d}T00:00:00Z`) / 86400000),
    has: [],
    h: [],
    l: [],
    c: [],
    usd: [],
    barToCal: [],
    base: Int32Array.from(syms, (s) => code(pairs[s].base)),
    quote: Int32Array.from(syms, (s) => code(pairs[s].quote)),
  };
  for (const s of syms) {
    const list = bars[s] ?? [];
    const has = new Uint8Array(m);
    const h = new Float64Array(m);
    const l = new Float64Array(m);
    const c = new Float64Array(m);
    const map = new Int32Array(list.length);
    list.forEach((b, i) => {
      const k = calIdx.get(b.d)!;
      map[i] = k;
      has[k] = 1;
      h[k] = b.h;
      l[k] = b.l;
      c[k] = b.c;
    });
    mk.has.push(has);
    mk.h.push(h);
    mk.l.push(l);
    mk.c.push(c);
    mk.barToCal.push(map);
    mk.usd.push(Float64Array.from(calendar, (d) => usdPerUnit(s, d)));
  }
  return mk;
}

/** Trades on the market calendar, grouped by entry day in the order the simulator considers them. */
export interface TradeTable {
  n: number;
  sym: Int32Array;
  side: Int8Array;
  entry: Int32Array;
  exit: Int32Array;
  isStop: Uint8Array;
  entryPx: Float64Array;
  stop: Float64Array;
  dist: Float64Array;
  r: Float64Array;
  /** order[first[d] .. first[d+1]) = trades entered on calendar day d */
  first: Int32Array;
  order: Int32Array;
  /** Next day ≥ d with an entry (calendar length if none) */
  nextEntry: Int32Array;
}

function groupByDay(mk: FastMarket, t: Omit<TradeTable, "first" | "order" | "nextEntry">, prio?: ArrayLike<number>): TradeTable {
  const m = mk.calendar.length;
  const first = new Int32Array(m + 1);
  for (let k = 0; k < t.n; k++) if (t.entry[k] >= 0) first[t.entry[k] + 1]++;
  for (let d = 0; d < m; d++) first[d + 1] += first[d];
  const at = first.slice();
  const order = new Int32Array(first[m]);
  for (let k = 0; k < t.n; k++) if (t.entry[k] >= 0) order[at[t.entry[k]]++] = k;
  const nextEntry = new Int32Array(m + 1);
  nextEntry[m] = m;
  for (let d = m - 1; d >= 0; d--) {
    const cnt = first[d + 1] - first[d];
    nextEntry[d] = cnt > 0 ? d : nextEntry[d + 1];
    if (cnt < 2) continue;
    const day = Array.from(order.subarray(first[d], first[d + 1]));
    day.sort((a, b) => (prio ? prio[a] - prio[b] : 0) || t.sym[a] - t.sym[b]);
    order.set(day, first[d]);
  }
  return { ...t, first, order, nextEntry };
}

/** Table from engine columns; `buf.sym` must be market symbol indices. Only counted trades are used. */
export function tableFromBuffer(mk: FastMarket, b: TradeBuffer, prio?: (k: number) => number): TradeTable {
  let n = 0;
  for (let k = 0; k < b.n; k++) n += b.counted[k];
  const t = { n, sym: new Int32Array(n), side: new Int8Array(n), entry: new Int32Array(n), exit: new Int32Array(n), isStop: new Uint8Array(n), entryPx: new Float64Array(n), stop: new Float64Array(n), dist: new Float64Array(n), r: new Float64Array(n) };
  const pr = prio ? new Float64Array(n) : undefined;
  let j = 0;
  for (let k = 0; k < b.n; k++) {
    if (!b.counted[k]) continue;
    const s = b.sym[k];
    t.sym[j] = s;
    t.side[j] = b.side[k];
    t.entry[j] = mk.barToCal[s][b.entry[k]];
    t.exit[j] = mk.barToCal[s][b.exit[k]];
    t.isStop[j] = b.reason[k] === 0 ? 1 : 0;
    t.entryPx[j] = b.entryPx[k];
    t.stop[j] = b.stop[k];
    t.dist[j] = b.dist[k];
    t.r[j] = b.r[k];
    if (pr) pr[j] = prio!(k);
    j++;
  }
  return groupByDay(mk, t, pr);
}

export function tableFromTrades(mk: FastMarket, trades: Trade[], priority?: (t: Trade) => number): TradeTable {
  const n = trades.length;
  const day = (d: string) => mk.calIdx.get(d) ?? -1;
  const t = {
    n,
    sym: Int32Array.from(trades, (x) => {
      const i = mk.symIdx.get(x.sym);
      if (i === undefined) throw new Error(`Unknown symbol ${x.sym}`);
      return i;
    }),
    side: Int8Array.from(trades, (x) => x.side),
    entry: Int32Array.from(trades, (x) => day(x.entryDate)),
    exit: Int32Array.from(trades, (x) => day(x.exitDate)),
    isStop: Uint8Array.from(trades, (x) => (x.reason === "stop" ? 1 : 0)),
    entryPx: Float64Array.from(trades, (x) => x.entryPx),
    stop: Float64Array.from(trades, (x) => x.stop),
    dist: Float64Array.from(trades, (x) => x.dist),
    r: Float64Array.from(trades, (x) => x.r),
  };
  return groupByDay(mk, t, priority ? Float64Array.from(trades, priority) : undefined);
}

/** First calendar index with day ≥ `d`. */
export function calendarFrom(mk: FastMarket, d: string): number {
  let lo = 0;
  let hi = mk.calendar.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (mk.calendar[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** floorToStep() with the string rounding replaced by a division when the step is an exact power of ten. */
export function lotFloor(step: number): (x: number) => number {
  for (let d = 0; d <= 6; d++) {
    const pow = 10 ** d;
    if (step !== 1 / pow) continue;
    // k/10^d and Number("k·10^-d") are both the double nearest to the same decimal
    return (x) => {
      if (!(x > 0)) return 0;
      const k = Math.floor(x / step + 1e-9);
      return k < 1e9 ? k / pow : floorToStep(x, step);
    };
  }
  return (x) => floorToStep(x, step);
}

export interface FastSimOptions {
  /** First and one-past-last calendar index (default: everything) */
  from?: number;
  to?: number;
  /** Stop after this many finished challenges. All fields then cover only the days up to that point. */
  stopAfter?: number;
  /** Skip the daily equity curve (needed for jumping over flat days) */
  noEquity?: boolean;
  /** Source trades for takenList; without it takenList stays empty */
  trades?: Trade[];
}

/** simulatePortfolio() on a prepared market. `cfg.priority` is ignored: priority belongs to the table. */
export function fastPortfolio(mk: FastMarket, tb: TradeTable, cfg: PortfolioConfig, opt: FastSimOptions = {}): PortfolioResult {
  const { calendar, dayNum, usd, has } = mk;
  const from = opt.from ?? 0;
  const to = opt.to ?? calendar.length;
  const stopAfter = opt.stopAfter ?? Infinity;
  const A = cfg.acctSize;
  const hardFloor = A * (1 - cfg.maxLossPct / 100);
  const softFloor = hardFloor + A * cfg.safetyPct;
  const dayLoss = (A * cfg.dayLossPct) / 100;
  const gap = cfg.gapStressR ?? 0;
  const baseMode = cfg.dayLossBase ?? "balance";
  const floorLots = lotFloor(cfg.lotStep);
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
  // Open book as columns: trade index, lots, risk at stop, USD per R, today's worst mark
  const bookSize = Math.max(1, Math.min(tb.n, Math.ceil(Math.max(0, cfg.maxOpen))));
  const oT = new Int32Array(bookSize);
  const oLots = new Float64Array(bookSize);
  const oRisk = new Float64Array(bookSize);
  const oUsd = new Float64Array(bookSize);
  const oWorst = new Float64Array(bookSize);
  let nOpen = 0;
  let phase = 0;
  let balance = cfg.startBalance ?? A;
  let startDay = from;
  let fundedStart = from;
  let dayStartEquity = balance;
  let peak = balance;
  let resetNext = false;

  const keep = (i: number, j: number) => {
    if (i === j) return;
    oT[j] = oT[i];
    oLots[j] = oLots[i];
    oRisk[j] = oRisk[i];
    oUsd[j] = oUsd[i];
  };
  const mark = (i: number, px: number, di: number) => {
    const t = oT[i];
    return (px - tb.entryPx[t]) * tb.side[t] * oLots[i] * cfg.lotUnits * usd[tb.sym[t]][di];
  };
  const endChallenge = (di: number, result: ChallengeResult) => {
    res.challenges.push({ phase: phase + 1, start: calendar[startDay], end: calendar[di], result, days: dayNum[di] - dayNum[startDay] });
    if (result === "pass") {
      if (phase === cfg.phases.length - 1) {
        res.funded += 1;
        res.daysToFunded.push(dayNum[di] - dayNum[fundedStart]);
        phase = cfg.fundedPayout ? cfg.phases.length : 0;
      } else phase += 1;
    } else {
      if (result === "dead") res.dead += 1;
      else res.breaches += 1;
      phase = 0;
    }
    resetNext = true;
  };

  for (let di = from; di < to; di++) {
    if (resetNext) {
      if (res.challenges.length >= stopAfter) break;
      balance = A;
      nOpen = 0;
      startDay = di;
      if (phase === 0) fundedStart = di;
      dayStartEquity = A;
      peak = A;
      resetNext = false;
    } else if (opt.noEquity && nOpen === 0 && di > startDay && phase < cfg.phases.length) {
      // Flat book, no entry: balance, peak and every check repeat yesterday's outcome
      di = tb.nextEntry[di];
      if (di >= to) break;
    }

    // 1) Yesterday's exit signals fill at the open
    let j = 0;
    for (let i = 0; i < nOpen; i++) {
      const t = oT[i];
      if (tb.exit[t] === di && !tb.isStop[t]) {
        balance += tb.r[t] * oUsd[i];
        res.takenR += tb.r[t];
      } else keep(i, j++);
    }
    nOpen = j;
    const dayBase = baseMode === "equity" ? dayStartEquity : baseMode === "max" ? Math.max(dayStartEquity, balance) : balance;

    // 2) New entries at the open
    const prevDay = di > from ? di - 1 : di;
    for (let q = tb.first[di]; q < tb.first[di + 1]; q++) {
      const t = tb.order[q];
      if (nOpen >= cfg.maxOpen) {
        res.skipped.maxOpen += 1;
        continue;
      }
      const s = tb.sym[t];
      const side = tb.side[t];
      if (cfg.currencyRule) {
        let clash = false;
        for (let i = 0; i < nOpen && !clash; i++) {
          const u = oT[i];
          const us = tb.side[u];
          const same = us === side;
          const b = mk.base[tb.sym[u]];
          const qq = mk.quote[tb.sym[u]];
          clash = same ? b === mk.base[s] || qq === mk.quote[s] : b === mk.quote[s] || qq === mk.base[s];
        }
        if (clash) {
          res.skipped.currency += 1;
          continue;
        }
      }
      let openRisk = 0;
      for (let i = 0; i < nOpen; i++) openRisk += oRisk[i];
      const cushion = balance - softFloor - openRisk;
      const heatRoom = cfg.heatCapPct !== undefined ? cfg.heatCapPct * A - openRisk : Infinity;
      const risk = Math.max(0, Math.min(cfg.kCush * cushion, cfg.capPct * A, heatRoom));
      const rpl = tb.dist[t] * usd[s][prevDay] * cfg.lotUnits;
      const gapK = cfg.gapAwareSizing ? Math.max(1, ((tb.entryPx[t] - tb.stop[t]) * side) / tb.dist[t]) : 1;
      const lots = floorLots(risk / (rpl * gapK));
      if (!(lots >= cfg.lotStep - 1e-12)) {
        res.skipped.size += 1;
        if (nOpen === 0 && cfg.deadOnSkip !== false) {
          endChallenge(di, "dead");
          break;
        }
        continue;
      }
      oT[nOpen] = t;
      oLots[nOpen] = lots;
      oRisk[nOpen] = lots * rpl * gapK;
      oUsd[nOpen] = lots * rpl;
      nOpen++;
      res.taken += 1;
      if (opt.trades) res.takenList.push(opt.trades[t]);
    }
    if (resetNext) continue;

    // 3) Stops during the day, worst price for the rest
    let realized = 0;
    j = 0;
    for (let i = 0; i < nOpen; i++) {
      const t = oT[i];
      if (tb.exit[t] === di && tb.isStop[t]) {
        const r = tb.r[t] - gap;
        realized += r * oUsd[i];
        res.takenR += r;
      } else keep(i, j++);
    }
    balance += realized;
    nOpen = j;
    let worstFloat = 0;
    for (let i = 0; i < nOpen; i++) {
      const t = oT[i];
      const s = tb.sym[t];
      oWorst[i] = has[s][di] ? mark(i, tb.side[t] > 0 ? mk.l[s][di] : mk.h[s][di], di) : 0;
      worstFloat += oWorst[i];
    }
    const equityWorst = balance + worstFloat;
    const dayDrop = dayBase - equityWorst;
    if (dayDrop / A > res.worstDayPct / 100) res.worstDayPct = (100 * dayDrop) / A;
    if ((peak - equityWorst) / A > res.worstDrawdownPct / 100) res.worstDrawdownPct = (100 * (peak - equityWorst)) / A;
    if (equityWorst <= hardFloor) {
      endChallenge(di, "fail-maxloss");
      continue;
    }
    if (dayDrop >= dayLoss) {
      endChallenge(di, "fail-daily");
      continue;
    }

    // 3b) Pass take-profit
    const isFunded = phase >= cfg.phases.length;
    if (!isFunded && cfg.passTpBufPct !== undefined && nOpen > 0) {
      const goal = A * (1 + cfg.phases[phase] / 100 + cfg.passTpBufPct);
      let hit = false;
      for (let i = 0; i < nOpen && !hit; i++) {
        const t = oT[i];
        const s = tb.sym[t];
        hit = has[s][di] === 1 && balance + mark(i, tb.side[t] > 0 ? mk.h[s][di] : mk.l[s][di], di) + (worstFloat - oWorst[i]) >= goal;
      }
      if (hit) {
        if (!opt.noEquity) res.equity.push([calendar[di], Math.round(goal * 100) / 100]);
        endChallenge(di, "pass");
        continue;
      }
    }

    // 4) Close
    let closeFloat = 0;
    for (let i = 0; i < nOpen; i++) {
      const s = tb.sym[oT[i]];
      if (has[s][di]) closeFloat += mark(i, mk.c[s][di], di);
    }
    const equityClose = balance + closeFloat;
    if (!opt.noEquity) res.equity.push([calendar[di], Math.round(equityClose * 100) / 100]);
    peak = Math.max(peak, equityClose);
    if (isFunded) {
      if ((di + 1 >= to || calendar[di + 1].slice(0, 7) !== calendar[di].slice(0, 7)) && balance > A) {
        res.payouts.push([calendar[di], cfg.fundedPayout!.split * (balance - A)]);
        balance = A;
        dayStartEquity = A + closeFloat;
        continue;
      }
    } else if (equityClose >= A * (1 + cfg.phases[phase] / 100)) {
      endChallenge(di, "pass");
      continue;
    }
    dayStartEquity = equityClose;
  }
  return res;
}

/** Drop-in replacement for simulatePortfolio(). For many runs on the same bars, use prepareMarket + fastPortfolio. */
export function fastSimulatePortfolio(
  trades: Trade[],
  bars: Record<string, Bar[]>,
  pairs: Record<string, PairInfo>,
  usdPerUnit: (sym: string, day: string) => number,
  cfg: PortfolioConfig,
): PortfolioResult {
  const mk = prepareMarket(bars, pairs, usdPerUnit);
  return fastPortfolio(mk, tableFromTrades(mk, trades, cfg.priority), cfg, { trades });
}

// ── Monte Carlo ─────────────────────────────────────────────────────────────

/** Put the k-th smallest value of a[lo..hi] at index k, smaller ones to its left. */
function select(a: Float32Array, k: number, lo: number, hi: number): void {
  while (lo < hi) {
    const x = a[(lo + hi) >> 1];
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (a[i] < x) i++;
      while (a[j] > x) j--;
      if (i <= j) {
        const t = a[i];
        a[i++] = a[j];
        a[j--] = t;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return;
  }
}

/**
 * simulateChallenge() with the same seed → same numbers. `summaryOnly` leaves out `bands` and `paths`
 * (returned empty); every other field is unchanged.
 */
export function fastSimulateChallenge(inp: McInput, summaryOnly = false): McResult {
  const hardFloor = inp.acctSize * (1 - inp.maxLossPct / 100);
  const softFloor = hardFloor + inp.safetyUsd;
  const passLevel = inp.acctSize * (1 + inp.targetPct / 100);
  const cap = inp.capPct * inp.acctSize;
  const n = inp.samples.length;
  const H = inp.horizon;
  const P = inp.paths;
  const { kCush, lotStep, block } = inp;
  const levels = { passLevel, softFloor, hardFloor, horizon: H };
  if (n < 20 || H < 1 || P < 1) {
    return { pPass: NaN, pDead: NaN, pOpen: NaN, medTradesToPass: NaN, medYearsToPass: NaN, bands: [], paths: [], finals: [], meanFinal: NaN, ...levels };
  }
  const R = new Float64Array(n);
  const L = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    R[i] = inp.samples[i].r;
    L[i] = inp.samples[i].rpl;
  }
  // One row per step, so each quantile column is contiguous
  const grid = summaryOnly ? null : new Float32Array(P * (H + 1));
  const kept: McPath[] = [];
  const passCount = new Int32Array(H + 1);
  const minLots = lotStep - 1e-12;
  let pass = 0;
  let dead = 0;
  let sumFinal = 0;
  let clean = true;
  const finals: number[] = new Array(P);
  let seed = inp.seed >>> 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let p = 0; p < P; p++) {
    let bal = inp.balance;
    let end: 1 | -1 | 0 = 0;
    if (grid) grid[p] = bal;
    let idx = Math.floor(rand() * n);
    let left = 0;
    let s = 1;
    for (; s <= H && end === 0; s++) {
      if (left === 0) {
        idx = Math.floor(rand() * n);
        left = block;
      }
      const r = R[idx];
      const rpl = L[idx];
      if (++idx === n) idx = 0;
      left--;
      const riskUsd = Math.max(0, Math.min(kCush * (bal - softFloor), cap));
      const lots = Math.floor(riskUsd / rpl / lotStep + 1e-9) * lotStep;
      if (lots < minLots) {
        end = -1;
        dead++;
      } else {
        bal += r * lots * rpl;
        if (bal >= passLevel) {
          end = 1;
          pass++;
          passCount[s]++;
        } else if (bal <= hardFloor) {
          end = -1;
          dead++;
        }
      }
      if (grid) grid[s * P + p] = bal;
    }
    if (grid) for (; s <= H; s++) grid[s * P + p] = bal;
    if (bal !== bal) clean = false;
    finals[p] = bal;
    sumFinal += bal;
    if (grid && kept.length < inp.keep) {
      const v: number[] = new Array(H + 1);
      for (let k = 0; k <= H; k++) v[k] = Math.round(grid[k * P + p] * 100) / 100;
      kept.push({ v, end });
    }
  }

  const bands: McResult["bands"] = [];
  if (grid) {
    const at = [0.05, 0.25, 0.5, 0.75, 0.95].map((f) => Math.min(P - 1, Math.max(0, Math.floor(f * (P - 1)))));
    for (let s = 0; s <= H; s++) {
      const col = grid.subarray(s * P, (s + 1) * P);
      if (clean) for (let q = 0, lo = 0; q < 5; lo = at[q++]) select(col, at[q], lo, P - 1);
      else col.sort();
      bands.push([col[at[0]], col[at[1]], col[at[2]], col[at[3]], col[at[4]]]);
    }
  }
  // Upper median of steps-to-pass, from counts per step
  let med = NaN;
  for (let s = 1, seen = 0; s <= H && pass > 0; s++) {
    seen += passCount[s];
    if (seen > Math.floor(pass / 2)) {
      med = s;
      break;
    }
  }
  return {
    pPass: pass / P,
    pDead: dead / P,
    pOpen: (P - pass - dead) / P,
    medTradesToPass: med,
    medYearsToPass: Number.isNaN(med) ? NaN : med / inp.tradesPerYear,
    bands,
    paths: kept,
    finals,
    meanFinal: sumFinal / P,
    ...levels,
  };
}

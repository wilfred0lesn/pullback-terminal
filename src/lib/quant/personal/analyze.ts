// MIN KANT: R per trade, statistics with uncertainty, and risk warnings for the user's own trades.
import { bootstrapCI, wilson } from "../riskref";
import { DEFAULT_RESET_TZ, dayIn } from "./tz";
import type { AnalyzedTrade, PersonalTrade, PersonalFlag, PersonalOpts, PersonalSummary, PersonalWarnings } from "./types";

export const FEW_TRADES = 30;
const DAY_MS = 86400000;

const median = (x: number[]) => {
  const s = [...x].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Student-t 97.5 % quantile (Cornish-Fisher; < 0.5 % error for ν ≥ 3). */
export function t975(nu: number): number {
  const z = 1.959964;
  if (!(nu > 0)) return NaN;
  if (nu === 1) return 12.706;
  if (nu === 2) return 4.303;
  const z3 = z ** 3;
  const z5 = z ** 5;
  return z + (z3 + z) / (4 * nu) + (5 * z5 + 16 * z3 + 3 * z) / (96 * nu * nu) + (3 * z ** 7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * nu ** 3);
}

const pfOf = (r: ArrayLike<number>) => {
  let w = 0;
  let l = 0;
  for (let i = 0; i < r.length; i++) {
    if (r[i] > 0) w += r[i];
    else l -= r[i];
  }
  return l > 0 ? w / l : NaN;
};

/** R per trade. Balance at open = account size + net of the trades closed before. */
export function analyzeTrades(trades: PersonalTrade[], opts: PersonalOpts): AnalyzedTrade[] {
  const sorted = [...trades].sort((a, b) => (a.openTime < b.openTime ? -1 : a.openTime > b.openTime ? 1 : a.ticket < b.ticket ? -1 : 1));
  const byClose = [...trades].sort((a, b) => (a.closeTime < b.closeTime ? -1 : 1));
  const net = (t: PersonalTrade) => t.profit + t.swap + t.commission;
  return sorted.map((t) => {
    const flags: PersonalFlag[] = [];
    const dir = t.side === "buy" ? 1 : -1;
    const dur = t.durationSec ?? (Date.parse(t.closeTime) - Date.parse(t.openTime)) / 1000;
    if (t.volume <= 0.01 + 1e-9 || dur < 60) flags.push("scratch");
    let riskUsd: number | null = null;
    if (t.sl == null) flags.push("no-sl");
    else if ((t.openPrice - t.sl) * dir <= 0) flags.push("sl-moved");
    else {
      const move = Math.abs(t.closePrice - t.openPrice);
      const perUnit = move > 0 && t.profit !== 0 ? Math.abs(t.profit) / move : NaN;
      if (Number.isFinite(perUnit)) riskUsd = Math.abs(t.openPrice - t.sl) * perUnit;
      else flags.push("no-value");
    }
    const bal = opts.accountSize + byClose.filter((x) => x.closeTime <= t.openTime && x !== t).reduce((s, x) => s + net(x), 0);
    const riskPct = riskUsd != null && bal > 0 ? (100 * riskUsd) / bal : null;
    if (riskPct != null && riskPct > 2) flags.push("risk-high");
    const inR = riskUsd != null && riskUsd > 0 && !flags.includes("scratch");
    const p = net(t);
    return {
      id: t.ticket,
      ticket: t.ticket,
      symbol: t.symbol,
      side: t.side,
      openTime: t.openTime,
      closeTime: t.closeTime,
      volume: t.volume,
      entry: t.openPrice,
      exit: t.closePrice,
      sl: t.sl,
      tp: t.tp,
      profitUsd: p,
      riskUsd,
      riskPct,
      r: inR ? p / riskUsd! : null,
      inR,
      flags,
    };
  });
}

/** source "account": trades from the user's own account, so the notes about the CSV file's last SL are left out. */
export function summarize(at: AnalyzedTrade[], source: "file" | "account" = "file"): PersonalSummary {
  const r = at.filter((t) => t.inR).map((t) => t.r!);
  const n = r.length;
  const notes: string[] = [];
  let expR: PersonalSummary["expR"] = null;
  if (n >= 2) {
    const m = r.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
    const se = sd / Math.sqrt(n);
    const q = t975(n - 1);
    expR = { value: m, se, ci: [m - q * se, m + q * se], t: se > 0 ? m / se : NaN };
  }
  const k = r.filter((x) => x > 0).length;
  const win = n ? { value: k / n, ci: wilson(k, n)! } : null;
  const pfv = pfOf(r);
  const pfci = n >= 10 && Number.isFinite(pfv) ? bootstrapCI(r, pfOf) : null;
  const pf = Number.isFinite(pfv) ? { value: pfv, ...(pfci ? { ci: pfci } : {}) } : null;

  const real = at.filter((t) => !t.flags.includes("scratch"));
  const from = at.length ? at.reduce((a, t) => (t.openTime < a ? t.openTime : a), at[0].openTime) : null;
  const to = at.length ? at.reduce((a, t) => (t.closeTime > a ? t.closeTime : a), at[0].closeTime) : null;
  const spanDays = from && to ? Math.max(1, (Date.parse(to) - Date.parse(from)) / DAY_MS) : 0;
  const tradesPerMonth = real.length >= 2 ? real.length / (spanDays / 30.4375) : null;

  const rp = at.filter((t) => t.riskPct != null).map((t) => t.riskPct!);
  const wins = at.map((t) => t.profitUsd).filter((p) => p > 0).sort((a, b) => b - a);
  const gross = wins.reduce((a, b) => a + b, 0);
  const top3Share = gross > 0 ? wins.slice(0, 3).reduce((a, b) => a + b, 0) / gross : null;

  if (n < FEW_TRADES) notes.push(`Too few trades to know your edge: ${n} trades with known risk (at least ${FEW_TRADES} are needed, and the number only becomes reliable at several hundred).`);
  const moved = at.filter((t) => t.flags.includes("sl-moved")).length;
  if (moved && source === "file") notes.push(`${moved} trade(s) had the stop moved to break-even or into profit. The file only has the last stop, so the initial risk is unknown and the trade is left out of R.`);
  if (source === "file") notes.push("R uses the stop in the file (the last one). If the stop was tightened along the way, R for that trade is overstated.");
  if (top3Share != null && top3Share > 0.5 && wins.length > 3) notes.push(`${(top3Share * 100).toFixed(0)}% of the profit comes from the 3 largest trades. The result rests on few trades.`);

  return {
    n: at.length,
    nWithR: n,
    fewTrades: n < FEW_TRADES,
    netUsd: at.reduce((a, t) => a + t.profitUsd, 0),
    expR,
    win,
    pf,
    tradesPerMonth,
    riskPct: rp.length ? { min: Math.min(...rp), median: median(rp), max: Math.max(...rp) } : null,
    top3Share,
    from,
    to,
    notes,
  };
}

/**
 * Daily loss check: at every trade open, (realised loss today) + (risk on all open stops) is compared with the limit.
 * Trading day = date in opts.dailyResetZone (default Europe/Prague, FTMO's reset at midnight CE(S)T). Open positions without SL are not included here (they are under noSl).
 */
export function warnings(at: AnalyzedTrade[], opts: PersonalOpts): PersonalWarnings {
  const pct = opts.dayLossPct ?? 5;
  const tz = opts.dailyResetZone ?? DEFAULT_RESET_TZ;
  type Ev = { t: string; kind: 0 | 1; tr: AnalyzedTrade };
  // Closes before opens at the same time
  const ev: Ev[] = at.flatMap((tr) => [
    { t: tr.openTime, kind: 1 as const, tr },
    { t: tr.closeTime, kind: 0 as const, tr },
  ]);
  ev.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.kind - b.kind));
  let bal = opts.accountSize;
  let day = "";
  let dayStart = bal;
  const open = new Set<AnalyzedTrade>();
  const worst = new Map<string, { loss: number; limit: number }>();
  for (const e of ev) {
    const d = dayIn(e.t, tz);
    if (d !== day) {
      day = d;
      dayStart = bal;
    }
    if (e.kind === 0) {
      open.delete(e.tr);
      bal += e.tr.profitUsd;
      continue;
    }
    open.add(e.tr);
    let risk = 0;
    for (const o of open) risk += o.riskUsd ?? 0;
    const loss = Math.max(0, dayStart - bal) + risk;
    const limit = ((opts.dayLossBase === "dayStart" ? dayStart : opts.accountSize) * pct) / 100;
    const w = worst.get(d);
    if (!w || loss > w.loss) worst.set(d, { loss, limit });
  }
  return {
    highRisk: at.filter((t) => t.flags.includes("risk-high")).map((t) => ({ id: t.id, riskPct: t.riskPct! })),
    dailyLoss: [...worst.entries()].filter(([, w]) => w.loss >= w.limit).map(([date, w]) => ({ date, lossUsd: w.loss, limitUsd: w.limit })),
    noSl: at.filter((t) => t.flags.includes("no-sl")).map((t) => t.id),
  };
}

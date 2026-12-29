// MIN KANT: the user's current account(s) next to the imported journal. Read-only and separate from signals and sizing.
// Closed trades from accounts/trades are mapped to the journal's own shape, so both sides go through summarize().
// Two differences in the data: here the stop and risk are the ones registered with the trade (the CSV has the last SL),
// and the balance at open is walked back from the account's current balance.
import { FEW_TRADES, summarize, t975 } from "./analyze";
import { isoUtc } from "./tz";
import type { AnalyzedTrade, CurrentAccount, EdgeDiff, Est, PersonalFlag } from "./types";

/** The fields used from TradeRow (src/lib/store.ts) */
export interface CurrentTradeRow {
  id: string;
  account_id: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entry_px: number;
  stop_px: number;
  risk_usd: number;
  opened_at: string;
  status: "open" | "closed";
  exit_px: number | null;
  closed_at: string | null;
  pnl_usd: number | null;
  r_mult: number | null;
}

/** The fields used from Account (src/lib/store.ts) */
export interface CurrentAccountRow {
  id: string;
  name: string;
  settings: { phase: string; acctSize: number; balance: number };
}

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * Closed trades → AnalyzedTrade, sorted by open time like analyzeTrades(). Same exclusions from R: no stop, stop at or
 * beyond entry, scratch, or no usable result/risk. A missing result counts as $0 and is flagged no-value.
 */
export function analyzeCurrent(rows: CurrentTradeRow[], balance: number): AnalyzedTrade[] {
  const closed = rows
    .filter((t) => t.status === "closed" && Number.isFinite(Date.parse(t.opened_at)))
    .map((t) => {
      const open = Date.parse(t.opened_at);
      const end = t.closed_at === null ? NaN : Date.parse(t.closed_at);
      return { t, open, end, close: Number.isFinite(end) ? end : open };
    })
    .sort((a, b) => a.open - b.open || (a.t.id < b.t.id ? -1 : 1));
  return closed.map(({ t, open, end, close }) => {
    const flags: PersonalFlag[] = [];
    if (t.lots <= 0.01 + 1e-9 || end - open < 60_000) flags.push("scratch");
    // The MT5 sync writes stop = entry when a trade had no stop
    const sl = t.stop_px > 0 && t.stop_px !== t.entry_px ? t.stop_px : null;
    let riskUsd: number | null = null;
    if (sl === null) flags.push("no-sl");
    else if ((t.entry_px - sl) * t.side <= 0) flags.push("sl-moved");
    else if (fin(t.risk_usd) && t.risk_usd > 0) riskUsd = t.risk_usd;
    const stopOk = !flags.includes("no-sl") && !flags.includes("sl-moved");
    const hasResult = fin(t.pnl_usd) && Number.isFinite(end);
    if (!hasResult || (stopOk && (riskUsd === null || !fin(t.r_mult)))) flags.push("no-value");
    // Balance at open = the balance now minus the results that came after the open
    const bal = balance - closed.reduce((s, x) => s + (x.close > open ? (x.t.pnl_usd ?? 0) : 0), 0);
    const riskPct = riskUsd !== null && bal > 0 ? (100 * riskUsd) / bal : null;
    if (riskPct !== null && riskPct > 2) flags.push("risk-high");
    const inR = riskUsd !== null && !flags.includes("no-value") && !flags.includes("scratch");
    return {
      id: t.id,
      ticket: t.id,
      symbol: t.symbol,
      side: t.side > 0 ? "buy" : "sell",
      openTime: isoUtc(open),
      closeTime: isoUtc(close),
      volume: t.lots,
      entry: t.entry_px,
      exit: t.exit_px,
      sl,
      tp: null,
      profitUsd: t.pnl_usd ?? 0,
      riskUsd,
      riskPct,
      r: inR ? t.r_mult : null,
      inR,
      flags,
    };
  });
}

const rOf = (at: AnalyzedTrade[]) => at.flatMap((t) => (t.inR && t.r !== null ? [t.r] : []));

/**
 * The journal only has the last stop, so trades trailed to or past entry have no R there, while the account keeps them.
 * They are usually winners, which pulls the journal's mean down: even identical trades can come out as "better".
 * Over this share of the journal's trades, "better" is therefore withheld. The limit is a judgement, not a tested value.
 */
const MOVED_MAX = 0.02;

/**
 * Mean of b minus mean of a with a Welch 95 % interval; a = null compares with a known zero (a plain t interval for b).
 * null when a side has < 2 values. ci is missing without any spread, since the uncertainty cannot be estimated then.
 */
export function welch(a: number[] | null, b: number[]): Est | null {
  if ((a && a.length < 2) || b.length < 2) return null;
  const stat = (x: number[]) => {
    const m = x.reduce((s, v) => s + v, 0) / x.length;
    return { m, v: x.reduce((s, r) => s + (r - m) ** 2, 0) / (x.length - 1) / x.length };
  };
  const A = a ? stat(a) : { m: 0, v: 0 };
  const B = stat(b);
  const value = B.m - A.m;
  const se = Math.sqrt(A.v + B.v);
  if (!(se > 0)) return { value, se: 0 };
  const nu = (A.v + B.v) ** 2 / ((a ? A.v ** 2 / (a.length - 1) : 0) + B.v ** 2 / (b.length - 1));
  const h = t975(Math.max(1, Math.floor(nu + 1e-9))) * se;
  return { value, se, ci: [value - h, value + h] };
}

/**
 * Difference in mean R (current − imported) with a Welch 95 % interval. The degrees of freedom are rounded down, as in
 * a t table, which makes the interval slightly wider. No better/worse verdict while either side has < FEW_TRADES.
 */
export function edgeDiff(imported: AnalyzedTrade[], current: AnalyzedTrade[]): EdgeDiff {
  const a = rOf(imported);
  const b = rOf(current);
  const few = a.length < FEW_TRADES || b.length < FEW_TRADES;
  const movedImported = imported.filter((t) => t.flags.includes("sl-moved") && !t.flags.includes("scratch")).length;
  const base = { nImported: a.length, nCurrent: b.length, minTrades: FEW_TRADES, movedImported };
  const expR = welch(a, b);
  if (!expR) return { ...base, expR, verdict: "too-few" };
  const { ci } = expR;
  // No spread at all: no interval and no better/worse
  if (!ci) return { ...base, expR, verdict: few ? "too-few" : "no-clear-difference" };
  if (!few && ci[0] > 0 && movedImported > MOVED_MAX * (a.length + movedImported)) return { ...base, expR, verdict: "no-clear-difference", withheld: true };
  return { ...base, expR, verdict: few ? "too-few" : ci[0] > 0 ? "better" : ci[1] < 0 ? "worse" : "no-clear-difference" };
}

/** One entry per account, in the given order. A trade only ever lands on the account it belongs to. */
export function currentReport(accounts: CurrentAccountRow[], rows: CurrentTradeRow[], imported: AnalyzedTrade[]): CurrentAccount[] {
  return accounts.map((a) => {
    const mine = rows.filter((t) => t.account_id === a.id);
    const trades = analyzeCurrent(mine, a.settings.balance);
    return {
      id: a.id,
      name: a.name,
      phase: a.settings.phase,
      acctSize: a.settings.acctSize,
      balance: a.settings.balance,
      openCount: mine.filter((t) => t.status === "open").length,
      summary: summarize(trades, "account"),
      trades,
      diff: edgeDiff(imported, trades),
    };
  });
}

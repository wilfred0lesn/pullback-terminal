// Round 4 · shared stream construction for the in-sample and the one-shot hold-out scripts (identical code paths).
import { readFileSync } from "node:fs";
import type { SymbolSpec } from "../src/lib/config";
import type { Bar, Trade } from "../src/lib/quant/engine";
import { simulatePortfolio } from "../src/lib/research/portfolio";
import { LIVE_CFG, universe } from "./round3-lib";
import { join } from "node:path";
import { FRESH_SYMBOLS, HOLDOUT_SYMBOLS, LIVE_SYMBOLS, SYMBOLS } from "../src/lib/config";
import { c1AsToday, c1Lagged, type C1Trade } from "../src/lib/quant/round4/c1";
import type { CostModel } from "../src/lib/quant/round4/costs";
import type { Panel } from "../src/lib/quant/round4/data";
import { parseFredCsv, Rates, toMonthly, type MonthlySeries } from "../src/lib/quant/round4/rates";
import { sharpe } from "../src/lib/quant/round4/stats";
import { blend, carryFiltered, carryHml, dollarCarry, schedule, signalCtx, tsmom, usdBasket, volFilteredCarry, xsMom } from "../src/lib/quant/round4/strategies";
import { ccyPanel, combine, currencyStream, equalRiskWeights, moreiraMuirWeights, tradesToStream, type Schedule, type Stream } from "../src/lib/quant/round4/stream";

export const ROOT = join(import.meta.dirname, "..");
export const R = (f: string) => join(ROOT, f);
export const PAIRS28 = [...SYMBOLS, ...HOLDOUT_SYMBOLS, ...FRESH_SYMBOLS].map((s) => s.sym);
export const LIVE20 = LIVE_SYMBOLS.map((s) => s.sym);
export const IDS = Array.from({ length: 23 }, (_, k) => `T${String(k + 1).padStart(2, "0")}`);
export const F6B_POOL = ["T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10", "T11", "T12", "T13", "T14", "T16", "T17", "T18", "T19", "T23"];
export const FAMILIES: Record<string, string[]> = { F0: ["T01"], F1: ["T02", "T03", "T04", "T05"], F2: ["T06", "T07", "T08"], F3: ["T09", "T10", "T11"], F4: ["T12", "T13", "T14"], F5: ["T15", "T16", "T17", "T18", "T19"], F6: ["T20", "T21"], F7: ["T22", "T23"] };

export function costPips(): Record<string, number> {
  const P3 = JSON.parse(readFileSync(R("research/protocol-round3.json"), "utf8"));
  const PROTO = JSON.parse(readFileSync(R("research/protocol.json"), "utf8"));
  return { ...PROTO.costs.spreadCommissionPipsPerSide, ...P3.costs.spreadCommissionPipsPerSide };
}

export function loadRates(): Rates {
  const rd = (f: string) => toMonthly(parseFredCsv(readFileSync(R(`.data/rates/${f}.csv`), "utf8")));
  const cc: Record<string, string> = { USD: "US", EUR: "EZ", GBP: "GB", JPY: "JP", CHF: "CH", AUD: "AU", NZD: "NZ", CAD: "CA" };
  const oecd = Object.fromEntries(Object.entries(cc).map(([c, k]) => [c, rd(c === "USD" ? "IR3TIB01USM156N_filled" : `IR3TIB01${k}M156N`)])) as Record<string, MonthlySeries>;
  const callMoney = Object.fromEntries(Object.entries(cc).filter(([c]) => c !== "CHF").map(([c, k]) => [c, rd(`IRSTCI01${k}M156N`)]));
  return new Rates({ oecd: oecd as never, callMoney, proxy: { EUR: rd("ECBDFR"), GBP: rd("IUDSOIA") } });
}

export function c1Trades(cm: CostModel, pairs: string[], lag: boolean, bars: Panel): C1Trade[] {
  return pairs.filter((s) => bars[s]?.length).flatMap((s) => (lag ? c1Lagged(s, bars[s], cm) : c1AsToday(s, bars[s], cm)));
}

/** Equal-weight basket of daily log returns of `pairs` on the calendar (carry-forward closes). */
export function basketReturns(panel: Panel, cal: string[], pairs: string[]): Float64Array {
  const out = new Float64Array(cal.length);
  const maps = pairs.filter((s) => panel[s]).map((s) => new Map(panel[s].map((b) => [b.d, b.c])));
  const last = maps.map(() => NaN);
  for (let t = 0; t < cal.length; t++) {
    let s = 0;
    let k = 0;
    maps.forEach((m, j) => {
      const c = m.get(cal[t]);
      if (c !== undefined) {
        if (Number.isFinite(last[j])) {
          s += Math.log(c / last[j]);
          k++;
        }
        last[j] = c;
      }
    });
    out[t] = k ? s / k : 0;
  }
  return out;
}

export interface Built {
  streams: Record<string, Stream>;
  sched: Record<string, Schedule>;
  c1: { lag20: C1Trade[]; today20: C1Trade[]; lag28: C1Trade[] };
  f6bPick: string;
}

/**
 * Build all streams. `f6bPartner` = fixed F6b partner (hold-out: the frozen in-sample pick); otherwise the partner is
 * the best Sharpe over [e0, e1] among F6B_POOL (in-sample, mechanical).
 */
export function buildAll(panel: Panel, cal: string[], cm: CostModel, opts: { f6bPartner?: string; e0: number; e1: number }): Built {
  const cp = ccyPanel(cal, panel);
  const ctx = signalCtx(cp, cm);
  const sched: Record<string, Schedule> = {
    T02: schedule(ctx, tsmom(1)),
    T03: schedule(ctx, tsmom(3)),
    T04: schedule(ctx, tsmom(12)),
    T05: schedule(ctx, blend(tsmom(1), tsmom(3), tsmom(12))),
    T06: schedule(ctx, carryHml(3)),
    T07: schedule(ctx, carryHml(2)),
    T08: schedule(ctx, dollarCarry),
    T09: schedule(ctx, carryFiltered(12)),
    T10: schedule(ctx, carryFiltered(3)),
    T12: schedule(ctx, xsMom(1)),
    T13: schedule(ctx, xsMom(3)),
    T14: schedule(ctx, xsMom(12)),
    T23: schedule(ctx, volFilteredCarry),
    B2: schedule(ctx, tsmom(12, 1)),
    B3: schedule(ctx, xsMom(12, 1)),
    B4: schedule(ctx, usdBasket),
  };
  const st: Record<string, Stream> = {};
  for (const [id, sc] of Object.entries(sched)) st[id] = currencyStream(id, cp, sc, cm);
  const lag20 = c1Trades(cm, LIVE20, true, panel);
  const today20 = c1Trades(cm, LIVE20, false, panel);
  const lag28 = c1Trades(cm, PAIRS28, true, panel);
  st.T01 = tradesToStream("T01", cal, lag20, panel, cm);
  st.CTRL = tradesToStream("CTRL", cal, today20, panel, cm);
  st.T22 = tradesToStream("T22", cal, lag28, panel, cm);
  st.T11 = combine("T11", [st.T06, st.T04], equalRiskWeights([st.T06, st.T04]));
  st.T15 = combine("T15", [st.T01], [moreiraMuirWeights(cal, basketReturns(panel, cal, LIVE20))]);
  st.T16 = combine("T16", [st.T04], [moreiraMuirWeights(cal, st.T04.ret)]);
  st.T17 = combine("T17", [st.T06], [moreiraMuirWeights(cal, st.T06.ret)]);
  st.T18 = combine("T18", [st.T09], [moreiraMuirWeights(cal, st.T09.ret)]);
  st.T19 = combine("T19", [st.T12], [moreiraMuirWeights(cal, st.T12.ret)]);
  st.T20 = combine("T20", [st.T01, st.T04, st.T06, st.T12], equalRiskWeights([st.T01, st.T04, st.T06, st.T12]));
  const sr = (s: Stream) => sharpe(s.ret.subarray(opts.e0, opts.e1 + 1));
  const pick = opts.f6bPartner ?? F6B_POOL.reduce((a, b) => (sr(st[b]) > sr(st[a]) ? b : a));
  st.T21 = combine("T21", [st.T01, st[pick]], equalRiskWeights([st.T01, st[pick]]));
  for (const [id, s] of Object.entries(st)) s.id = id;
  return { streams: st, sched, c1: { lag20, today20, lag28 }, f6bPick: pick };
}

// ── Descriptive (outside the gates): C1 with LIVE sizing (simulatePortfolio LIVE_CFG + funded payouts) ────────

export interface LiveMetrics {
  starts12: number;
  starts24: number;
  M1_6: number;
  M1_12: number;
  M2_6: number;
  M2_12: number;
  /** net (payouts + refund − fees) per year in % of the account, 24-month horizon with restarts */
  M4: number;
  pDaily12: number;
  pMax12: number;
  pDead12: number;
  worstDay50: number;
  worstDay95: number;
  worstDay99: number;
  takenPerYear: number;
}

/** Monthly starts in [from, to]; LIVE_CFG on a 10k account with an 80 % funded payout stage; fee 1.7 % per challenge. */
export function liveC1Metrics(specs: SymbolSpec[], bars: Record<string, Bar[]>, trades: Trade[], from: string, to: string, fee = 0.017, acct = 10000): LiveMetrics {
  const u = universe("live", specs, bars, from.slice(0, 7), to.slice(0, 7));
  const cfg = { ...LIVE_CFG, acctSize: acct, fundedPayout: { split: 0.8 } };
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;
  const sorted = [...trades].sort((a, b) => (a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : 0));
  const cal = [...new Set(Object.values(bars).flatMap((b) => b.map((x) => x.d)))].filter((d) => d >= from && d <= to).sort();
  const starts = cal.filter((d, i) => i === 0 || d.slice(0, 7) !== cal[i - 1].slice(0, 7));
  let n12 = 0;
  let n24 = 0;
  const acc = { m16: 0, m112: 0, m26: 0, m212: 0, m4: 0, pd: 0, pm: 0, dead: 0, taken: 0, takenYears: 0 };
  const worst: number[] = [];
  for (const s of starts) {
    if (day(to) - day(s) < 365) break;
    const end = new Date((day(s) + 730) * 86400000).toISOString().slice(0, 10);
    const full = day(to) - day(s) >= 730;
    const tr = sorted.filter((t) => t.entryDate >= s && t.exitDate <= end);
    const sub = Object.fromEntries(Object.entries(bars).map(([k, b]) => [k, b.filter((x) => x.d >= s && x.d <= end)]));
    const r = simulatePortfolio(tr, sub, u.pairs, u.usd, cfg);
    const c = r.challenges;
    const within = (rec: { end: string } | undefined, days: number) => !!rec && day(rec.end) - day(s) <= days;
    n12++;
    if (c[0]?.phase === 1 && c[0].result === "pass") {
      if (within(c[0], 182)) acc.m16++;
      if (within(c[0], 365)) acc.m112++;
      if (c[1]?.phase === 2 && c[1].result === "pass") {
        if (within(c[1], 182)) acc.m26++;
        if (within(c[1], 365)) acc.m212++;
      }
    }
    const firstFail = c.slice(0, 2).find((x) => x.result !== "pass");
    if (firstFail && within(firstFail, 365)) {
      if (firstFail.result === "fail-daily") acc.pd++;
      else if (firstFail.result === "fail-maxloss") acc.pm++;
      else acc.dead++;
    }
    worst.push(r.worstDayPct);
    acc.taken += r.taken;
    acc.takenYears += (Math.min(day(end), day(to)) - day(s)) / 365.25;
    if (full) {
      n24++;
      const purchases = 1 + c.filter((x) => x.result !== "pass").length;
      const paid = r.payouts.reduce((a, [, v]) => a + v, 0);
      const refund = r.payouts.length ? fee * acct : 0;
      acc.m4 += (paid + refund - purchases * fee * acct) / acct / 2;
    }
  }
  worst.sort((a, b) => a - b);
  const q = (p: number) => worst[Math.min(worst.length - 1, Math.floor(p * (worst.length - 1)))] ?? NaN;
  return {
    starts12: n12,
    starts24: n24,
    M1_6: acc.m16 / n12,
    M1_12: acc.m112 / n12,
    M2_6: acc.m26 / n12,
    M2_12: acc.m212 / n12,
    M4: n24 ? acc.m4 / n24 : NaN,
    pDaily12: acc.pd / n12,
    pMax12: acc.pm / n12,
    pDead12: acc.dead / n12,
    worstDay50: q(0.5),
    worstDay95: q(0.95),
    worstDay99: q(0.99),
    takenPerYear: acc.taken / acc.takenYears,
  };
}

/** Wald's approximate expected sample sizes for an SPRT on normal observations (known σ). */
export function waldEN(mu0: number, mu1: number, sigma: number, alpha: number, beta: number) {
  const A = Math.log((1 - beta) / alpha);
  const Bb = Math.log(beta / (1 - alpha));
  const D = (mu1 - mu0) ** 2 / (2 * sigma * sigma);
  return { underH1: ((1 - beta) * A + beta * Bb) / D, underH0: (alpha * A + (1 - alpha) * Bb) / -D };
}

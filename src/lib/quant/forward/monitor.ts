// F1 forward-monitor: virker C1 stadig? Parametrene er forseglet i research/forward-monitor.json
// (sha256 697a8eda…) FØR forward-data blev set — ændr dem ikke her uden en ny forseglet version.
// Kun information: monitoren ændrer aldrig signal, parametre, sizing eller univers.
import { dayYear, signed } from "../../format";
import type { AnalysisPanel, StatRow } from "../equity/types";
import { OOS_BENCHMARK } from "./oosBenchmark";

export const MONITOR = {
  version: 1,
  sealSha256: "697a8edad708171f5602d1e47e04bf141d0fad83071e4a994cd57ce90da33f44",
  startDate: "2026-11-14",
  mu0: 0.03856,
  mu1: -0.03856,
  sigma: 0.70972,
  alpha: 0.1,
  beta: 0.1,
  rClip: [-3, 5] as [number, number],
  ksLevel: 0.05,
  ksMinN: 20,
  rollingWindow: 30,
} as const;

export interface FwdModelTrade {
  sym: string;
  signalDate: string;
  exitDate: string;
  r: number;
}

export interface FwdJournalTrade {
  sym: string;
  /** Signaldato fra ticket (kan mangle for manuelle handler) */
  signalDate: string | null;
  openedDate: string;
  r: number | null;
}

export type SprtStatus = "for-tidligt" | "forenelig" | "tabt-edge";

export interface MeanEst {
  n: number;
  mean: number | null;
  se: number | null;
  lo: number | null;
  hi: number | null;
}

export interface MonitorResult {
  start: string;
  model: MeanEst;
  sprt: {
    llr: number;
    upper: number;
    lower: number;
    status: SprtStatus;
    path: { d: string; llr: number }[];
    expectedN: { h0: number; h1: number };
    tradesPerYear: number | null;
    expectedYears: { h0: number | null; h1: number | null };
    remainingH0: number;
  };
  ks: { d: number; p: number; n: number; flagged: boolean } | null;
  rolling: { d: string; mean: number }[];
  journal: MeanEst;
  execution: MeanEst & { matched: number };
  benchmark: { n: number; mean: number; sd: number };
}

const Z = 1.959964;

export function meanEst(x: number[]): MeanEst {
  const n = x.length;
  if (!n) return { n, mean: null, se: null, lo: null, hi: null };
  const m = x.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { n, mean: m, se: null, lo: null, hi: null };
  const sd = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1));
  const se = sd / Math.sqrt(n);
  return { n, mean: m, se, lo: m - Z * se, hi: m + Z * se };
}

/** Kolmogorov-fordelingens hale Q(λ) = 2 Σ (−1)^{k−1} e^{−2k²λ²}. */
function kolmogorovQ(lambda: number): number {
  if (lambda < 0.2) return 1;
  let s = 0;
  for (let k = 1; k <= 100; k++) {
    const t = 2 * (k % 2 ? 1 : -1) * Math.exp(-2 * k * k * lambda * lambda);
    s += t;
    if (Math.abs(t) < 1e-12) break;
  }
  return Math.min(1, Math.max(0, s));
}

/** Tosidet to-stikprøve KS med asymptotisk p-værdi (Stephens' korrektion). */
export function ksTwoSample(a: number[], b: number[]): { d: number; p: number } {
  const x = [...a].sort((p, q) => p - q);
  const y = [...b].sort((p, q) => p - q);
  let i = 0;
  let j = 0;
  let d = 0;
  while (i < x.length && j < y.length) {
    const v = Math.min(x[i], y[j]);
    while (i < x.length && x[i] <= v) i++;
    while (j < y.length && y[j] <= v) j++;
    d = Math.max(d, Math.abs(i / x.length - j / y.length));
  }
  const ne = (x.length * y.length) / (x.length + y.length);
  const sq = Math.sqrt(ne);
  return { d, p: kolmogorovQ((sq + 0.12 + 0.11 / sq) * d) };
}

export function sprtBounds(alpha = MONITOR.alpha, beta = MONITOR.beta) {
  return { upper: Math.log((1 - beta) / alpha), lower: Math.log(beta / (1 - alpha)) };
}

export function llrIncrement(r: number): number {
  const { mu0, mu1, sigma, rClip } = MONITOR;
  const x = Math.min(rClip[1], Math.max(rClip[0], r));
  return ((mu1 - mu0) / (sigma * sigma)) * (x - (mu0 + mu1) / 2);
}

/** Walds tilnærmelse af forventet antal handler til en afgørelse under H0 og H1. */
export function expectedSampleSize() {
  const { mu0, mu1, sigma, alpha, beta } = MONITOR;
  const { upper: A, lower: B } = sprtBounds();
  const k = (mu1 - mu0) / (sigma * sigma);
  const ez0 = k * (mu0 - (mu0 + mu1) / 2);
  const ez1 = k * (mu1 - (mu0 + mu1) / 2);
  return { h0: (alpha * A + (1 - alpha) * B) / ez0, h1: ((1 - beta) * A + beta * B) / ez1 };
}

/** Modelhandler pr. år: handler på live-parrene med exit i de 3 år før start. */
export function tradeRate(all: FwdModelTrade[], start = MONITOR.startDate): number | null {
  const from = `${Number(start.slice(0, 4)) - 3}${start.slice(4)}`;
  const k = all.filter((t) => t.exitDate >= from && t.exitDate < start).length;
  return k > 0 ? k / 3 : null;
}

export function runMonitor(modelAll: FwdModelTrade[], journal: FwdJournalTrade[]): MonitorResult {
  const start = MONITOR.startDate;
  const fwd = modelAll
    .filter((t) => t.signalDate >= start && Number.isFinite(t.r))
    .sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : a.sym < b.sym ? -1 : 1));
  const r = fwd.map((t) => t.r);
  const { upper, lower } = sprtBounds();
  let llr = 0;
  let status: SprtStatus = "for-tidligt";
  const path: { d: string; llr: number }[] = [];
  for (const t of fwd) {
    if (status === "for-tidligt") {
      llr += llrIncrement(t.r);
      if (llr >= upper) status = "tabt-edge";
      else if (llr <= lower) status = "forenelig";
    }
    path.push({ d: t.exitDate, llr });
  }
  const en = expectedSampleSize();
  const rate = tradeRate(modelAll, start);
  const bench = OOS_BENCHMARK.map((x) => x[2]);
  const bm = meanEst(bench);
  let ks: MonitorResult["ks"] = null;
  if (r.length >= MONITOR.ksMinN) {
    const k = ksTwoSample(r, bench);
    ks = { ...k, n: r.length, flagged: k.p < MONITOR.ksLevel };
  }
  const W = MONITOR.rollingWindow;
  const rolling: { d: string; mean: number }[] = [];
  for (let i = W - 1; i < r.length; i++) rolling.push({ d: fwd[i].exitDate, mean: r.slice(i - W + 1, i + 1).reduce((a, b) => a + b, 0) / W });

  const jf = journal.filter((j) => j.openedDate >= start && j.r !== null && Number.isFinite(j.r));
  const byKey = new Map(fwd.map((t) => [`${t.sym}|${t.signalDate}`, t.r]));
  const diffs: number[] = [];
  for (const j of jf) {
    if (!j.signalDate) continue;
    const m = byKey.get(`${j.sym}|${j.signalDate}`);
    if (m !== undefined) diffs.push(j.r! - m);
  }
  return {
    start,
    model: meanEst(r),
    sprt: {
      llr,
      upper,
      lower,
      status,
      path,
      expectedN: en,
      tradesPerYear: rate,
      expectedYears: { h0: rate ? en.h0 / rate : null, h1: rate ? en.h1 / rate : null },
      remainingH0: Math.max(0, Math.ceil(en.h0 - r.length)),
    },
    ks,
    rolling,
    journal: meanEst(jf.map((j) => j.r!)),
    execution: { ...meanEst(diffs), matched: diffs.length },
    benchmark: { n: bench.length, mean: bm.mean!, sd: Math.sqrt(bm.se! ** 2 * bench.length) },
  };
}

const STATUS_TXT: Record<SprtStatus, string> = {
  "for-tidligt": "Too early to say",
  forenelig: "Consistent with the backtest",
  "tabt-edge": "Evidence of a lost edge",
};

const ciRow = (label: string, e: MeanEst, hint?: string): StatRow => ({
  label,
  value: e.mean,
  unit: "R",
  digits: 3,
  ...(e.lo !== null && e.hi !== null ? { ci: [e.lo, e.hi] as [number, number] } : {}),
  ...(e.se !== null ? { se: e.se } : {}),
  hint: hint ?? `R per trade · n ${e.n}`,
});

export function monitorPanels(m: MonitorResult): AnalysisPanel[] {
  const s = m.sprt;
  const yrs = s.expectedYears.h0;
  const main: AnalysisPanel = {
    id: "fwd",
    title: `Forward monitor · C1 since ${dayYear(m.start)}`,
    status: "ok",
    note:
      `All model trades on the 20 live pairs with a signal from ${dayYear(m.start)}. Compared with the backtest out of sample (${m.benchmark.n} trades, ${signed(m.benchmark.mean, 3)} R). ` +
      `With an edge as small as this, a decision typically takes about ${Math.round(s.expectedN.h0)} trades${yrs ? ` (≈ ${yrs.toFixed(0)} years)` : ""}, so "too early" is the normal answer for a long time and not an error. ` +
      `The parameters were sealed before the start (research/forward-monitor.json). Information only: changes nothing about signals or sizing.`,
    views: [
      {
        kind: "stats",
        rows: [
          { label: "Status (SPRT)", value: STATUS_TXT[s.status], unit: "", tone: s.status === "tabt-edge" ? "amber" : null, hint: `log-LR ${signed(s.llr, 2)} · limits ${signed(s.lower, 2)} / ${signed(s.upper, 2)}` },
          { label: "Forward trades", value: m.model.n, unit: "", digits: 0 },
          { label: "Trades to the expected decision", value: s.remainingH0, unit: "", digits: 0, hint: s.tradesPerYear ? `≈ ${(s.remainingH0 / s.tradesPerYear).toFixed(1)} years at ${s.tradesPerYear.toFixed(0)} trades a year` : undefined },
          ciRow("E[R] forward", m.model),
          { label: "E[R] backtest (OOS)", value: m.benchmark.mean, unit: "R", digits: 3, hint: `sd ${m.benchmark.sd.toFixed(2)} R` },
          {
            label: "Drift in the distribution (KS)",
            value: m.ks ? m.ks.p : `needs ${MONITOR.ksMinN} trades`,
            unit: "",
            digits: 3,
            tone: m.ks?.flagged ? "amber" : null,
            hint: m.ks ? `D ${m.ks.d.toFixed(3)} · p < ${MONITOR.ksLevel} = the shape differs` : undefined,
          },
        ],
      },
      { kind: "line", d: s.path.map((p) => p.d), series: [{ name: "log-LR", v: s.path.map((p) => +p.llr.toFixed(4)), color: "amber" }], refLines: [{ y: s.upper, label: "lost edge" }, { y: s.lower, label: "consistent" }, { y: 0, label: "" }] },
      ...(m.rolling.length
        ? [{ kind: "line" as const, d: m.rolling.map((x) => x.d), series: [{ name: `E[R] rolling ${MONITOR.rollingWindow}`, v: m.rolling.map((x) => +x.mean.toFixed(4)), color: "blue" as const }], refLines: [{ y: m.benchmark.mean, label: "backtest" }, { y: 0, label: "0" }] }]
        : []),
    ],
  };
  const exec: AnalysisPanel = {
    id: "fwd-exec",
    title: "Your account against the model",
    status: m.journal.n ? "ok" : "insufficient",
    ...(m.journal.n ? {} : { reason: "no-data" as const }),
    note: m.journal.n
      ? "The journal's closed trades since the start, plus the deviation from the model on the same signals (negative = you get less than the model: slippage, late entry, manual exit). Not part of the SPRT."
      : "No closed journal trades since the start yet.",
    views: m.journal.n
      ? [
          {
            kind: "stats",
            rows: [ciRow("E[R] your trades", m.journal), ciRow("Deviation from the model", m.execution, `R per trade · ${m.execution.matched} matched signals`)],
          },
        ]
      : [],
  };
  return [main, exec];
}

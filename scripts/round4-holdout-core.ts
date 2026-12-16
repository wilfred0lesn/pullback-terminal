// Round 4 · hold-out evaluation core (pure given a raw TD panel and the frozen file). Used by the one-shot
// script after all seal/manifest checks; smoke-testable on in-sample data without touching the one-look guard.
import { LIVE_SYMBOLS } from "../src/lib/config";
import type { CostModel } from "../src/lib/quant/round4/costs";
import { cleanTd, commonCalendar, dataQualityStop, finalize, type Panel } from "../src/lib/quant/round4/data";
import { bootstrapPaths, ftmoBootstrap, normalize, type NormStream, type Sizing } from "../src/lib/quant/round4/ftmo";
import { bootPMeanPositive, mean, nwSe, pFromT, sd, sharpe } from "../src/lib/quant/round4/stats";
import type { Stream } from "../src/lib/quant/round4/stream";
import { holm } from "../src/lib/research/inference";
import { buildAll, costPips, IDS, liveC1Metrics, loadRates } from "./round4-common";
import { tradesFor } from "./round3-lib";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function evaluateHoldout(raw: Panel, FROZEN: any, opts: { lastDay?: string; liveFrom?: string; paths?: number } = {}) {
  const lastDay = opts.lastDay ?? "2011-12-30";
  const nPaths = opts.paths ?? 10000;
  const td = cleanTd(raw);
  const fin = finalize(td.panel);
  const dq = dataQualityStop(fin.panel, FROZEN.dqLevels);
  const panel: Panel = Object.fromEntries(Object.entries(fin.panel).filter(([s]) => !dq[s].excluded));
  const cal = commonCalendar(panel).filter((d) => d <= lastDay);
  const cm: CostModel = { costPips: costPips(), stopSlipPips: 0.5, markup: 1.5, rates: loadRates(), signalLag: 2 };
  const B = buildAll(panel, cal, cm, { f6bPartner: FROZEN.f6bPartner, e0: 0, e1: cal.length - 1 });
  const S = B.streams;
  const ALL = [...IDS, "CTRL", "B2", "B3", "B4"];
  const NS: Record<string, NormStream> = Object.fromEntries(ALL.map((id) => [id, normalize(S[id])]));

  /** Evaluation window per stream: from the first month-end after normalisation is ready, to the last day. */
  function window(id: string): [number, number] {
    const ok = NS[id].ok.findIndex((v) => v === 1);
    if (ok < 0) return [-1, -1];
    let t = ok;
    while (t + 1 < cal.length && cal[t].slice(0, 7) === cal[t + 1].slice(0, 7)) t++;
    return [t + 1, cal.length - 1];
  }
  const DEFAULT_SIZING: Sizing = { sigmaCap: 0.08, kappa: 1 };
  const sizingOf = (id: string): Sizing => FROZEN.frozen.find((f: { id: string }) => f.id === id)?.sizing ?? (id === "T01" ? FROZEN.c1Bar.T01.sizing : id === "CTRL" ? FROZEN.c1Bar.CTRL.sizing : DEFAULT_SIZING);
  const res: Record<string, unknown> = {};
  const evalStats: Record<string, { months: number; trades: number; testable: boolean; mean: number; p: number; M2_12: number; M4: number; sharpe: number }> = {};
  for (const id of ALL) {
    const [a, b] = window(id);
    if (a < 0 || b - a < 200) {
      evalStats[id] = { months: 0, trades: 0, testable: false, mean: NaN, p: NaN, M2_12: NaN, M4: NaN, sharpe: NaN };
      continue;
    }
    const x = Array.from(S[id].ret.subarray(a, b + 1));
    const months = (b - a + 1) / 21;
    const s: Stream = S[id];
    const trades = s.rTrades ? s.rTrades.filter((t) => t.d >= cal[a]).length : s.nTrades;
    const testable = months >= 60 && (!s.rTrades || trades >= 150);
    const pool = Array.from({ length: b - a + 1 }, (_, k) => a + k);
    const m = ftmoBootstrap(NS[id], bootstrapPaths(pool, 504, nPaths, 20261117, 21), sizingOf(id));
    evalStats[id] = { months, trades, testable, mean: mean(x), p: bootPMeanPositive(x), M2_12: m.M2_12, M4: m.M4, sharpe: sharpe(x) };
    res[id] = { from: cal[a], to: cal[b], sizing: sizingOf(id), tNW: mean(x) / nwSe(x), pNW: pFromT(mean(x) / nwSe(x)), ...evalStats[id], ftmo: m, expR: s.rTrades ? mean(s.rTrades.filter((t) => t.d >= cal[a]).map((t) => t.r)) : undefined };
  }
  const c1BarHO = Math.max(evalStats.T01.M2_12, evalStats.CTRL.M2_12);
  const frozenIds: string[] = FROZEN.frozen.map((f: { id: string }) => f.id);
  const holmP = holm(frozenIds.map((id) => evalStats[id].p));
  const LIT = new Set(["T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10", "T11", "T12", "T13", "T14", "T16", "T17", "T18", "T19", "B2", "B3", "B4"]);
  const verdict = frozenIds.map((id, k) => {
    const e = evalStats[id];
    const ho1 = holmP[k] < 0.05;
    const ho2 = e.M2_12 >= c1BarHO;
    const ho3 = e.M4 > 0;
    return { id, holmP: holmP[k], HO1: ho1, HO2: ho2, HO3: ho3, testable: e.testable, adopt: ho1 && ho2 && ho3 && e.testable, label: LIT.has(id) ? "konsistenstjek – litteraturens egen stikprøve" : "out-of-sample for valget" };
  });
  const c1rT = (s: Stream, a: number) => (s.rTrades ?? []).filter((t) => t.d >= cal[a]).map((t) => t.r);
  const c1Report = Object.fromEntries((["T01", "CTRL"] as const).map((id) => {
    const r = c1rT(S[id], window(id)[0]);
    const se = sd(r) / Math.sqrt(r.length);
    return [id, { n: r.length, expR: mean(r), se, t: mean(r) / se, p: pFromT(mean(r) / se), flag: mean(r) <= 0 ? "C1 ikke bekræftet 2001–2011" : null, label: "delvist set i aggregat (TradingView 2004 →); parametre ikke tunet på det" }];
  }));
  // Descriptive (outside the gates): C1 with LIVE sizing on the hold-out
  const liveSpecs = LIVE_SYMBOLS.filter((s) => panel[s.sym]?.length);
  const liveBars = Object.fromEntries(liveSpecs.map((s) => [s.sym, panel[s.sym]]));
  const liveTrades = liveSpecs.flatMap((s) => tradesFor(s, panel[s.sym], costPips(), {}));
  const liveSizingC1 = liveC1Metrics(liveSpecs, liveBars, liveTrades.filter((t) => t.entryDate >= cal[0]), cal.find((d) => d >= (opts.liveFrom ?? "2003-01-01")) ?? cal[0], cal.at(-1)!);
  const out = {
    utc: new Date().toISOString(),
    calendar: { from: cal[0], to: cal.at(-1), days: cal.length },
    cleaning: { td: td.counts, final: fin.counts, dataQualityStop: dq, excluded: Object.keys(dq).filter((s) => dq[s].excluded), defectYears: Object.fromEntries(Object.entries(td.counts).filter(([, c]) => c.defectYears.length).map(([s, c]) => [s, c.defectYears])) },
    caveats: [
      "Grænsetesten (in-sample) lå uden for tolerance i begge æraer (TD mod NY-close: ΔE[R] 0.05–0.14 R), så hold-out (TD 1day) siger mindre om live-C1 (NY-close) end ønsket.",
      "C1 er 'delvist set i aggregat (TradingView 2004 →); parametre ikke tunet på det'.",
      "F1–F5 og B1–B4: konsistenstjek – 2001–2011 er litteraturens egen stikprøve.",
      "Hold-outs dagsgrænse er ukendt (sandsynligvis NY16/NY17); defektår (R2c) og datakvalitets-stop (R2h) er anvendt automatisk og rapporteret her.",
    ],
    liveSizingC1Descriptive: liveSizingC1,
    streams: res,
    c1BarM2_12: c1BarHO,
    verdict,
    c1: c1Report,
  };
  return out;
}

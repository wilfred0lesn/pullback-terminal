// Aktieanalyse: bars ind → tal og UI-paneler ud. Ren, deterministisk, ingen I/O. Alt er beskrivende:
// ingen købs-/salgssignaler og ingen påstand om edge.
import { annVol, fitGarch, forecastVar, halfLife, simulateVolBands, volPercentile } from "./garch";
import { fitHmm2, hmmUsable } from "./hmm";
import { alignedReturns, regress } from "./market";
import { est } from "./math";
import { drawdowns, histogram, logReturns, retOver, shape, sharpe, simpleReturns, varEs, volCC, volYZ, ytd } from "./risk";
import { distSmaAtr, mom12_1, varianceRatio } from "./trend";
import type { AnalysisPanel, EquityBars, EquityMetrics, EquityResult, StatRow } from "./types";

export * from "./types";
export { pcaPanel, watchlistPca } from "./pca";
export { sectorEtf, SECTOR_ETFS } from "./sectors";

/** Minimum for at beregne noget som helst; GARCH/HMM kræver 500 afkast. */
/** Bump ved ændringer i beregning eller tekster, så caches hos kalderen ikke serverer forældede paneler. */
export const EQUITY_ANALYSIS_VERSION = "1.1";

export const DEFAULT_MIN_BARS = 260;
export const DEFAULT_MIN_MODEL = 501;

/** Fjerner bars med ikke-endelige eller ikke-positive kurser (robusthed mod datafejl). */
export function cleanBars(b: EquityBars): EquityBars {
  const keep: number[] = [];
  for (let i = 0; i < b.c.length; i++) {
    const ok = [b.o[i], b.h[i], b.l[i], b.c[i]].every((x) => Number.isFinite(x) && x > 0) && b.h[i] >= b.l[i];
    if (ok && (keep.length === 0 || b.d[i] > b.d[keep[keep.length - 1]])) keep.push(i);
  }
  const pick = <T,>(a: T[]) => keep.map((i) => a[i]);
  return { sym: b.sym, d: pick(b.d), o: pick(b.o), h: pick(b.h), l: pick(b.l), c: pick(b.c), v: pick(b.v) };
}

const SPLIT_RATIOS = [2, 3, 4, 5, 8, 10, 15, 20, 25, 50];

/**
 * Reserve for ujusterede data: et overnatsgab, der matcher et typisk splitforhold (±3 %), tolkes som split,
 * og alle tidligere kurser divideres med forholdet. Indekser falder aldrig 50 % på én nat, så falske
 * positiver kræver et ægte aktiekrak på præcis et splitforhold.
 */
export function adjustSplits(b: EquityBars): { bars: EquityBars; splits: { d: string; ratio: number }[] } {
  const splits: { d: string; ratio: number }[] = [];
  const f = new Array<number>(b.c.length).fill(1);
  for (let i = 1; i < b.c.length; i++) {
    const q = b.c[i - 1] / b.o[i];
    for (const k of SPLIT_RATIOS)
      for (const r of [k, 1 / k])
        if (Math.abs(q / r - 1) < 0.03) {
          splits.push({ d: b.d[i], ratio: r });
          for (let j = 0; j < i; j++) f[j] *= r;
        }
  }
  if (!splits.length) return { bars: b, splits };
  return {
    bars: { ...b, o: b.o.map((x, i) => x / f[i]), h: b.h.map((x, i) => x / f[i]), l: b.l.map((x, i) => x / f[i]), c: b.c.map((x, i) => x / f[i]), v: b.v.map((x, i) => x * f[i]) },
    splits,
  };
}

/** Tal i tekster: punktum som resten af terminalen (komma kun i CSV). */
export const dk = (x: number, d: number) => x.toFixed(d);

const pct = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : x * 100);
const r4 = (x: number) => +x.toFixed(4);

export interface AnalyzeOpts {
  /** Mindste antal bars for de beskrivende paneler (default 260) */
  minBars?: number;
  /** Mindste antal bars for GARCH og HMM (default 501; under 400 frarådes) */
  minModelBars?: number;
  /** Højst så mange seneste bars bruges til GARCH/HMM/Sharpe/fordeling (default 1260) */
  maxWindow?: number;
  /** Hvad kilden er justeret for. "unknown" (default) giver en advarsel i panelteksten. */
  adjusted?: "all" | "splits" | "none" | "unknown";
}

/** Rækkeformat (prod eq_bars) → kolonner. */
export function fromRows(sym: string, rows: { d: string; o: number; h: number; l: number; c: number; v?: number | null }[]): EquityBars {
  return { sym, d: rows.map((r) => r.d), o: rows.map((r) => +r.o), h: rows.map((r) => +r.h), l: rows.map((r) => +r.l), c: rows.map((r) => +r.c), v: rows.map((r) => (r.v === null || r.v === undefined ? NaN : +r.v)) };
}

export function analyzeStock(rawBars: EquityBars, rawBench: EquityBars | null, opts: AnalyzeOpts = {}): EquityResult {
  const MIN_BARS = opts.minBars ?? DEFAULT_MIN_BARS;
  const MIN_MODEL = Math.max(opts.minModelBars ?? DEFAULT_MIN_MODEL, 300);
  const W = opts.maxWindow ?? 1260;
  const { bars: b, splits } = adjustSplits(cleanBars(rawBars));
  const n = b.c.length;
  const asOf = n ? b.d[n - 1] : "";
  const lr = logReturns(b.c);
  const sr = simpleReturns(b.c);
  const dd = drawdowns(b.c);
  const enough = n >= MIN_BARS;
  const modelOk = n >= MIN_MODEL;

  // A1 / A4
  const sh = enough ? shape(sr) : null;
  const v95 = enough ? varEs(sr, 0.95) : null;
  const v99 = enough ? varEs(sr, 0.99) : null;
  const shp = enough ? sharpe(sr.slice(-W)) : null;

  // A2
  let market: EquityMetrics["market"] = null;
  let scatter: { x: number[]; y: number[]; intercept: number } | null = null;
  if (rawBench && enough) {
    const bb = cleanBars(rawBench);
    const al = alignedReturns(b.d, b.c, bb.d, bb.c);
    const y = al.y.slice(-252);
    const x = al.x.slice(-252);
    const reg = regress(y, x);
    if (reg) {
      market = { beta: reg.beta, alphaAnn: reg.alphaAnn, corr: reg.corr, r2: reg.r2, idioVol: reg.idioVol, n: reg.n };
      scatter = { x, y, intercept: reg.intercept };
    }
  }

  // A3
  const g = modelOk ? fitGarch(lr.slice(-W)) : null;
  let garch: EquityMetrics["garch"] = null;
  let bands: ReturnType<typeof simulateVolBands> | null = null;
  if (g && g.converged) {
    bands = simulateVolBands(g, 21);
    const band = (h: number) => {
      const mid = annVol(forecastVar(g, h));
      // SE tilnærmet fra 95 %-båndet (asymmetrisk; lo/hi er de simulerede kvantiler)
      return { value: mid, se: (bands!.hi[h - 1] - bands!.lo[h - 1]) / (2 * 1.959964), lo: bands!.lo[h - 1], hi: bands!.hi[h - 1] };
    };
    garch = {
      omega: g.omega,
      alpha: g.alpha,
      beta: g.beta,
      persistence: g.persistence,
      halfLifeDays: halfLife(g.persistence),
      volNow: annVol(g.sigma2[g.sigma2.length - 1]),
      vol1: band(1),
      vol5: band(5),
      vol21: band(21),
      volPctile: volPercentile(g),
    };
  }

  // A6
  const hm = modelOk ? fitHmm2(lr.slice(-W)) : null;
  const hmOk = hm !== null && hmmUsable(hm);
  let regime: EquityMetrics["regime"] = null;
  if (hm && hmOk) {
    const h = hm.high;
    const lo = (1 - h) as 0 | 1;
    regime = {
      pHigh: hm.pHighFiltered[hm.pHighFiltered.length - 1],
      volLow: Math.sqrt(hm.var[lo] * 252),
      volHigh: Math.sqrt(hm.var[h] * 252),
      expDurHighDays: 1 / (1 - hm.A[h][h]),
      expDurLowDays: 1 / (1 - hm.A[lo][lo]),
    };
  }

  // A5
  const vrs = enough ? [2, 3, 4, 5, 10, 15, 20].map((q) => varianceRatio(lr.slice(-W), q)) : [];
  const vr5 = vrs.find((v) => v?.q === 5) ?? null;
  const trend: EquityMetrics["trend"] = enough
    ? { mom12_1: mom12_1(b.c), distSma200Atr: distSmaAtr(b.h, b.l, b.c), vr5: vr5?.vr ?? null, vrZ5: vr5?.z ?? null, vrP5: vr5?.p ?? null }
    : null;

  let adv: number | null = null;
  if (n >= 20) {
    let s = 0;
    let k = 0;
    for (let i = n - 20; i < n; i++)
      if (Number.isFinite(b.v[i]) && b.v[i] > 0) {
        s += b.v[i] * b.c[i];
        k++;
      }
    adv = k >= 10 ? s / k : null;
  }

  const metrics: EquityMetrics = {
    sym: b.sym,
    asOf,
    n,
    perf: {
      r1m: retOver(b.c, 21),
      r3m: retOver(b.c, 63),
      r6m: retOver(b.c, 126),
      ytd: ytd(b.d, b.c),
      r1y: retOver(b.c, 252),
      maxDD: dd.maxDD,
      curDD: dd.curDD,
      daysSinceHigh: dd.daysSinceHigh,
    },
    risk: {
      volCC63: volCC(lr, 63),
      volYZ63: volYZ(b.o, b.h, b.l, b.c, 63),
      volCC252: volCC(lr, 252),
      var95: v95?.var ?? null,
      es95: v95?.es ?? null,
      var99: v99?.var ?? null,
      es99: v99?.es ?? null,
      skew: sh?.skew ?? null,
      exKurt: sh?.exKurt ?? null,
      jbP: sh?.jbP ?? null,
    },
    sharpe: shp,
    market,
    garch,
    regime,
    trend,
    liquidity: { advUsd20: adv },
    splitsAdjusted: splits,
  };

  // ── Paneler ────────────────────────────────────────────────────────────────
  const short = (id: string, title: string, need: number): AnalysisPanel => ({
    id,
    title,
    status: "insufficient",
    reason: "short-history",
    note: `Kræver mindst ${need} handelsdage; der er ${n} (mangler ${Math.max(0, need - n)}).`,
    views: [],
  });
  const panels: AnalysisPanel[] = [];
  const d1y = b.d.slice(-252);

  // perf
  if (!enough) panels.push(short("perf", "Afkast og drawdown", MIN_BARS));
  else {
    const base = b.c[n - d1y.length];
    const lines: { name: string; v: (number | null)[]; color?: "amber" | "blue" | "dim" }[] = [
      { name: b.sym, v: b.c.slice(-252).map((x) => r4((x / base) * 100)), color: "amber" },
    ];
    if (rawBench) {
      const bb = cleanBars(rawBench);
      const m = new Map(bb.d.map((d, i) => [d, bb.c[i]]));
      const b0 = m.get(d1y[0]);
      if (b0) lines.push({ name: bb.sym, v: d1y.map((d) => (m.has(d) ? r4((m.get(d)! / b0) * 100) : null)), color: "dim" });
    }
    const p = metrics.perf;
    panels.push({
      id: "perf",
      title: "Afkast og drawdown",
      status: "ok",
      note:
        "Historiske afkast. De siger intet om fremtidige afkast." +
        ({ all: "", splits: " Kurser er splitjusteret, men ikke udbyttejusteret: alle afkast er kursafkast uden udbytte (for udbyttebetalende aktier undervurderes totalafkastet typisk 0.5–3 % om året).", none: " Kurser er IKKE justeret for splits/udbytte; splits rettes automatisk, når de kan genkendes.", unknown: " Det er endnu ikke bekræftet, at kurserne er splitjusteret; afkast kan være påvirket af ujusterede splits (genkendelige splits rettes automatisk)." } as const)[opts.adjusted ?? "unknown"] +
        (splits.length ? ` Data så ujusterede ud: ${splits.map((x) => `split ${x.ratio >= 1 ? x.ratio + ":1" : "1:" + Math.round(1 / x.ratio)} ${x.d}`).join(", ")} er justeret automatisk.` : ""),
      views: [
        {
          kind: "stats",
          rows: [
            { label: "1 måned", value: pct(p.r1m), unit: "%", digits: 1 },
            { label: "3 måneder", value: pct(p.r3m), unit: "%", digits: 1 },
            { label: "6 måneder", value: pct(p.r6m), unit: "%", digits: 1 },
            { label: "År til dato", value: pct(p.ytd), unit: "%", digits: 1 },
            { label: "1 år", value: pct(p.r1y), unit: "%", digits: 1 },
            { label: "Maks. drawdown", value: pct(p.maxDD), unit: "%", digits: 1, hint: `over ${n} dage` },
            { label: "Nuværende drawdown", value: pct(p.curDD), unit: "%", digits: 1, tone: p.curDD < -0.2 ? "amber" : null },
            { label: "Dage siden top", value: p.daysSinceHigh, unit: "dage", digits: 0 },
          ],
        },
        { kind: "line", d: d1y, series: lines, unit: "indeks", refLines: [{ y: 100, label: "start" }] },
        { kind: "line", d: d1y, series: [{ name: "Drawdown", v: dd.dd.slice(-252).map((x) => r4(x * 100)), color: "dn" }], unit: "%" },
      ],
    });
  }

  // market
  if (!rawBench) panels.push({ id: "market", title: "Markedsrisiko mod SPY", status: "error", reason: "no-benchmark", note: "Benchmark (SPY) mangler.", views: [] });
  else if (!market || !scatter) panels.push(short("market", "Markedsrisiko mod SPY", MIN_BARS));
  else {
    const m = market;
    panels.push({
      id: "market",
      title: "Markedsrisiko mod SPY",
      status: "ok",
      note: `Beta: hvor meget aktien typisk bevæger sig, når SPY bevæger sig 1 %. Alpha er næsten aldrig statistisk forskellig fra 0${
        m.alphaAnn.lo < 0 && m.alphaAnn.hi > 0 ? " (heller ikke her: intervallet indeholder 0)" : ""
      }. Seneste ${m.n} dage, robuste (HC1) standardfejl.`,
      views: [
        {
          kind: "stats",
          rows: [
            { label: "Beta", value: m.beta.value, unit: "x", digits: 2, ci: [m.beta.lo, m.beta.hi], se: m.beta.se },
            { label: "Alpha (år)", value: m.alphaAnn.value * 100, unit: "%", digits: 1, ci: [m.alphaAnn.lo * 100, m.alphaAnn.hi * 100], se: m.alphaAnn.se * 100 },
            { label: "Korrelation", value: m.corr, unit: "", digits: 2 },
            { label: "R² (andel forklaret af SPY)", value: m.r2 * 100, unit: "%", digits: 0 },
            { label: "Idiosynkratisk vol", value: m.idioVol * 100, unit: "%", digits: 1 },
          ],
        },
        {
          kind: "scatter",
          x: scatter.x.map((v) => r4(v * 100)),
          y: scatter.y.map((v) => r4(v * 100)),
          xLabel: "SPY dagsafkast %",
          yLabel: `${b.sym} dagsafkast %`,
          fit: { slope: m.beta.value, intercept: scatter.intercept * 100 },
        },
      ],
    });
  }

  // vol
  if (!modelOk) panels.push(short("vol", "Volatilitet og GARCH-prognose", MIN_MODEL));
  else if (!garch || !bands || !g)
    panels.push({
      id: "vol",
      title: "Volatilitet og GARCH-prognose",
      status: "insufficient",
      reason: "no-convergence",
      note: "GARCH-modellen konvergerede ikke til et brugbart fit (fx ingen målbar volatilitetsklyngning). Ingen prognose vises.",
      views: [{ kind: "stats", rows: [{ label: "Realiseret vol 3 mdr.", value: pct(metrics.risk.volCC63), unit: "%", digits: 1 }] }],
    });
  else {
    const gd = garch;
    const tail = 252;
    const rv: (number | null)[] = [];
    for (let i = lr.length - tail; i < lr.length; i++) {
      if (i < 21) {
        rv.push(null);
        continue;
      }
      let s = 0;
      for (let k = i - 20; k <= i; k++) s += lr[k] * lr[k];
      rv.push(r4(Math.sqrt((s / 21) * 252) * 100));
    }
    const cond = g.sigma2.slice(-tail - 1, -1).map((s2) => r4(annVol(s2) * 100));
    const hd = Array.from({ length: 21 }, (_, i) => `+${i + 1}d`);
    panels.push({
      id: "vol",
      title: "Volatilitet og GARCH-prognose",
      status: "ok",
      note: `GARCH(1,1): volatilitet klumper sig og vender ${gd.halfLifeDays !== null && gd.halfLifeDays < 15 ? "hurtigt" : "langsomt"} tilbage mod sit gennemsnit (halveringstid ${
        gd.halfLifeDays ? gd.halfLifeDays.toFixed(0) + " dage" : "n/a"
      }). Båndet (5–21 dage) er 95 % af simulerede udfald for den realiserede vol, ikke en garanti.`,
      views: [
        {
          kind: "stats",
          rows: [
            { label: "Betinget vol nu", value: gd.volNow * 100, unit: "%", digits: 1 },
            { label: "Prognose 1 dag", value: gd.vol1.value * 100, unit: "%", digits: 1, hint: "intet interval: én dags udsving er for støjende" },
            { label: "Prognose 5 dage", value: gd.vol5.value * 100, unit: "%", digits: 1, ci: [gd.vol5.lo * 100, gd.vol5.hi * 100] },
            { label: "Prognose 21 dage", value: gd.vol21.value * 100, unit: "%", digits: 1, ci: [gd.vol21.lo * 100, gd.vol21.hi * 100] },
            { label: `Percentil (${dk(Math.min(lr.length, W) / 252, 1)} år)`, value: gd.volPctile * 100, unit: "%", digits: 0, tone: gd.volPctile > 0.9 ? "amber" : null },
            { label: "Yang-Zhang vol 3 mdr.", value: pct(metrics.risk.volYZ63), unit: "%", digits: 1 },
            { label: "α · β (persistens)", value: `${dk(gd.alpha, 3)} · ${dk(gd.beta, 3)} (${dk(gd.persistence, 3)})`, unit: "" },
          ],
        },
        {
          kind: "line",
          d: d1y,
          series: [
            { name: "Realiseret 21d", v: rv, color: "dim" },
            { name: "GARCH betinget", v: cond, color: "amber" },
          ],
          unit: "%",
        },
        // Båndet starter ved 5 dage: realiseret vol over 1–4 dage er domineret af enkeltdage og giver meningsløst brede bånd
        { kind: "bands", d: hd.slice(4), mid: bands.mid.slice(4).map((x) => r4(x * 100)), lo: bands.lo.slice(4).map((x) => r4(x * 100)), hi: bands.hi.slice(4).map((x) => r4(x * 100)), unit: "%" },
      ],
    });
  }

  // dist
  if (!enough || !sh) panels.push(short("dist", "Fordeling og halerisiko", MIN_BARS));
  else {
    const r = sr.slice(-W);
    const hist = histogram(r.map((x) => x * 100), 41);
    panels.push({
      id: "dist",
      title: "Fordeling og halerisiko",
      status: "ok",
      note: `Historisk VaR/ES på dagsafkast (seneste ${r.length} dage). ${
        (sh.jbP ?? 1) < 0.01 ? "Afkastene er tydeligt ikke normalfordelte: halerne er federe, end normalfordelingen (grå) forudsiger." : ""
      }`,
      views: [
        {
          kind: "stats",
          rows: [
            { label: "VaR 95 % (1 dag)", value: pct(v95?.var), unit: "%", digits: 2, hint: "tab overskredet ca. 1 dag ud af 20" },
            { label: "ES 95 %", value: pct(v95?.es), unit: "%", digits: 2, hint: "gennemsnitstab de dage" },
            { label: "VaR 99 %", value: pct(v99?.var), unit: "%", digits: 2 },
            { label: "ES 99 %", value: pct(v99?.es), unit: "%", digits: 2 },
            { label: "Skævhed", value: sh.skew, unit: "", digits: 2 },
            { label: "Excess kurtosis", value: sh.exKurt, unit: "", digits: 1, tone: sh.exKurt > 3 ? "amber" : null, hint: "0 = normalfordeling" },
            { label: "Jarque-Bera p", value: sh.jbP < 1e-4 ? "< 0.0001" : sh.jbP, unit: "", digits: 4 },
          ],
        },
        { kind: "hist", bins: hist.map((h) => ({ x0: r4(h.x0), x1: r4(h.x1), n: h.n, ref: +h.ref.toFixed(2) })), unit: "%" },
      ],
    });
  }

  // sharpe
  if (!shp) panels.push(short("sharpe", "Sharpe med usikkerhed", MIN_BARS));
  else {
    const years = shp.n / 252;
    panels.push({
      id: "sharpe",
      title: "Sharpe med usikkerhed",
      status: "ok",
      note: `Sharpe over ${dk(years, 1)} år (rente sat til 0). Standardfejlen (Mertens) tager højde for skævhed og fede haler. Intervallet viser, hvor lidt få års data siger om den "sande" Sharpe.`,
      views: [
        {
          kind: "stats",
          rows: [
            { label: "Sharpe (år)", value: shp.value.value, unit: "", digits: 2, ci: [shp.value.lo, shp.value.hi], se: shp.value.se },
            { label: "P(sand Sharpe > 0)", value: shp.psr0 * 100, unit: "%", digits: 0, hint: "Probabilistic Sharpe Ratio" },
            {
              label: "År for SE ±0.25",
              value: Math.ceil((shp.value.se / 0.25) ** 2 * years),
              unit: "",
              digits: 0,
              hint: "data der skal til for et interval på ±0.5",
            },
          ],
        },
      ],
    });
  }

  // trend
  if (!trend) panels.push(short("trend", "Trend og random walk-test", MIN_BARS));
  else {
    const okVr = vrs.filter((v): v is NonNullable<typeof v> => v !== null);
    const rows: StatRow[] = [
      { label: "Momentum 12-1 mdr.", value: pct(trend.mom12_1), unit: "%", digits: 1 },
      { label: "Afstand til SMA200", value: trend.distSma200Atr, unit: "x", digits: 1, hint: "i ATR(14)" },
    ];
    if (vr5) {
      const vrSe = Math.abs(vr5.z) > 1e-9 ? Math.abs((vr5.vr - 1) / vr5.z) : 0;
      rows.push(
        { label: "Variance ratio (5 d)", value: vr5.vr, unit: "", digits: 2, ci: [vr5.vr - 1.96 * vrSe, vr5.vr + 1.96 * vrSe], se: vrSe, hint: "1 = random walk" },
        { label: "p-værdi (robust z)", value: vr5.p, unit: "", digits: 3 },
      );
    }
    panels.push({
      id: "trend",
      title: "Trend og random walk-test",
      status: "ok",
      note:
        "Variance ratio > 1 betyder, at afkast har haft tendens til at fortsætte, og < 1, at de har haft tendens til at vende. " +
        (vr5 && vr5.p > 0.05 ? "Her kan random walk ikke afvises (p > 0.05)." : "Tester 7 horisonter: enkelte lave p-værdier kan være held."),
      views: [
        { kind: "stats", rows },
        { kind: "line", d: okVr.map((v) => `${v.q}d`), series: [{ name: "VR(q)", v: okVr.map((v) => r4(v.vr)), color: "amber" }], refLines: [{ y: 1, label: "random walk" }] },
      ],
    });
  }

  // regime
  if (!modelOk) panels.push(short("regime", "Volatilitetsregime (HMM)", MIN_MODEL));
  else if (!hm || !hmOk || !regime)
    panels.push({
      id: "regime",
      title: "Volatilitetsregime (HMM)",
      status: "insufficient",
      reason: "no-convergence",
      note: "Modellen fandt ikke to tydeligt adskilte regimer (eller konvergerede ikke), så der vises intet regime.",
      views: [],
    });
  else {
    const pH = hm.pHighFiltered.slice(-252);
    panels.push({
      id: "regime",
      title: "Volatilitetsregime (HMM)",
      status: "ok",
      note: `To skjulte tilstande (rolig/urolig) fittet på ${dk(Math.min(lr.length, W) / 252, 1)} års dagsafkast. Sandsynligheden er filtreret (bruger kun data til og med hver dag). Beskrivende, ikke et handelssignal.`,
      views: [
        {
          kind: "stats",
          rows: [
            { label: "P(urolig tilstand) i dag", value: regime.pHigh * 100, unit: "%", digits: 0, tone: regime.pHigh > 0.5 ? "amber" : null },
            { label: "Vol i rolig tilstand", value: regime.volLow * 100, unit: "%", digits: 1 },
            { label: "Vol i urolig tilstand", value: regime.volHigh * 100, unit: "%", digits: 1 },
            { label: "Forventet varighed, urolig", value: regime.expDurHighDays, unit: "dage", digits: 0 },
            { label: "Forventet varighed, rolig", value: regime.expDurLowDays, unit: "dage", digits: 0 },
          ],
        },
        { kind: "line", d: d1y.slice(-pH.length), series: [{ name: "P(urolig)", v: pH.map((x) => r4(x)), color: "amber" }], refLines: [{ y: 0.5, label: "50 %" }] },
      ],
    });
  }

  return { metrics, panels };
}

export { est };

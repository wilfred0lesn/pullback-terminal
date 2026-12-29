// KUN TIL UDVIKLING: opdigtede LAB-data, så visningen kan bygges, før Quant udgiver
// research/lab-status.json. Indlæses kun i udviklingstilstand, og skærmen viser tydeligt "TESTDATA".
// Scenariet er set fra 1. marts 2029, så alle tre tilstande kan ses. Tallene er syntetiske, men
// indbyrdes konsistente: gennemsnit, SE, t og historik er regnet på de samme opdigtede observationer.
// X1's regel, tekst og forsegling er de rigtige fra research/forward-candidates.json.

import type { LabCandidate, LabHistPoint } from "./types";

export const LAB_MOCK_ASOF = "2029-03-01";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

function gauss(r: () => number) {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Forskyd de ændrede observationer, så det samlede gennemsnit bliver præcis `target`. */
function shiftTo(x: number[], changed: boolean[], target: number): number[] {
  const k = changed.filter(Boolean).length;
  const add = (target * x.length - x.reduce((a, b) => a + b, 0)) / k;
  return x.map((v, i) => (changed[i] ? v + add : v));
}

/** Løbende gennemsnit, SE og t efter hver observation. */
function running(x: number[], dates: string[]): { hist: LabHistPoint[]; mean: number; se: number; t: number } {
  const hist: LabHistPoint[] = [];
  let s = 0;
  let mean = 0;
  let se = 0;
  let t = 0;
  for (let i = 0; i < x.length; i++) {
    s += x[i];
    const n = i + 1;
    mean = s / n;
    const sd = n > 1 ? Math.sqrt(x.slice(0, n).reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : 0;
    se = n > 1 ? sd / Math.sqrt(n) : 0;
    t = se > 0 ? mean / se : 0;
    hist.push({ date: dates[i], cumMean: mean, t });
  }
  return { hist, mean, se, t };
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Datoer jævnt fordelt fra `from` til `to` (begge inkl.). */
function spread(n: number, from: string, to: string): string[] {
  const a = Date.parse(from);
  const b = Date.parse(to);
  return Array.from({ length: n }, (_, i) => isoDay(a + ((b - a) * i) / Math.max(1, n - 1)));
}

/** Sidste dag i hver måned fra (år, måned) og `n` måneder frem. */
function monthEnds(y: number, m: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => isoDay(Date.UTC(y, m + i, 0)));
}

const r2 = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(2);
const r3 = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(3);

// ── X1: exit-SMA9, parret R, i skygge efter første kig ──────────────────────
function x1(): LabCandidate {
  const n = 62;
  const r = rng(9);
  const changed = Array.from({ length: n }, (_, i) => i % 2 === 0);
  const raw = changed.map((c) => (c ? 0.03 + 0.42 * gauss(r) : 0));
  const d = shiftTo(raw, changed, 0.021);
  const run = running(d, spread(n, "2026-11-17", "2029-02-25"));
  const look = run.hist[59];
  return {
    id: "X1-exit-sma9",
    change: "exitLen 7 → 9. Everything else as C1.",
    origin:
      "Round 3: same direction in training, hold-out and fresh pairs (pooled paired t 2.35, n 618), but the pre-registered limit on fresh data was not reached (t 0.79 < 1.0). Found among about 60 tried variants, so the earlier evidence has selection bias.",
    sealedUtc: "2026-11-16T23:30:00Z",
    sealHash: "838c52804c87751d2a14a1895e7d932908d33138d62f96de58e83a7f1d27f69d",
    metric: "paired",
    unit: "R",
    rule: { minPairs: 60, minChanged: 30, threshold: 1.645, maxLooks: 5 },
    progress: { n, nChanged: changed.filter(Boolean).length, looksUsed: 1, nextLookAt: 90, perYear: 27 },
    est: { mean: run.mean, se: run.se, t: run.t, ci: [run.mean - 1.96 * run.se, run.mean + 1.96 * run.se] },
    status: "skygge",
    reason: `First look at n = 60: average ${r3(look.cumMean)} R > 0, but t ${r2(look.t)} < 1.645. The rule says: keep collecting without a change.`,
    history: run.hist,
  };
}

// ── S1: selvstændig, kontinuerlig (pct_month) med SPRT ──────────────────────
const S1_SPRT = { mu0: 0, mu1: 0.6, sigma: 2.887, alpha: 0.1, beta: 0.1 };

function s1(): LabCandidate {
  const n = 27;
  const r = rng(21);
  const raw = Array.from({ length: n }, () => 0.5 + S1_SPRT.sigma * gauss(r));
  const x = shiftTo(raw, raw.map(() => true), 0.55);
  const run = running(x, monthEnds(2026, 12, n));
  const k = (S1_SPRT.mu1 - S1_SPRT.mu0) / S1_SPRT.sigma ** 2;
  const llr = n * k * (run.mean - (S1_SPRT.mu0 + S1_SPRT.mu1) / 2);
  return {
    id: "S1-testdata-kontinuerlig",
    change: "Continuous strategy (test data): monthly return scaled to 10% yearly volatility, without trades.",
    origin: "Invented to test the view. The real candidate comes from Quant's round 4.",
    sealedUtc: "2026-11-16T23:30:00Z",
    sealHash: "test-data-not-sealed",
    metric: "standalone",
    unit: "pct_month",
    rule: { threshold: 1.645, maxLooks: 1, sprt: S1_SPRT },
    progress: { n, looksUsed: 0, nextLookAt: n + 1, perYear: 12 },
    est: { mean: run.mean, se: run.se, t: run.t },
    status: "skygge",
    reason: `log-LR ${r2(llr)} is between the limits −2.20 and +2.20: too early to say. No change.`,
    history: run.hist,
  };
}

// ── X2: parret R, afvist ved første kig ────────────────────────────────────
function x2(): LabCandidate {
  const n = 60;
  const r = rng(5);
  const changed = Array.from({ length: n }, (_, i) => i % 4 !== 3);
  const raw = changed.map((c) => (c ? -0.01 + 0.38 * gauss(r) : 0));
  const d = shiftTo(raw, changed, -0.021);
  const run = running(d, spread(n, "2026-11-17", "2029-02-11"));
  return {
    id: "X2-testdata-stop",
    change: "stopAtr 2.0 → 1.75 (test data). Everything else as C1.",
    origin: "Invented to test the view.",
    sealedUtc: "2026-11-16T23:30:00Z",
    sealHash: "test-data-not-sealed",
    metric: "paired",
    unit: "R",
    rule: { minPairs: 60, minChanged: 30, threshold: 1.645, maxLooks: 5 },
    progress: { n, nChanged: changed.filter(Boolean).length, looksUsed: 1, nextLookAt: n, perYear: 27 },
    est: { mean: run.mean, se: run.se, t: run.t, ci: [run.mean - 1.96 * run.se, run.mean + 1.96 * run.se] },
    status: "afvist",
    reason: `Rejected at the first look (n = 60): average difference ${r3(run.mean)} R ≤ 0. The rule says reject; the candidate is not adopted.`,
    history: run.hist,
  };
}

export const LAB_MOCK: LabCandidate[] = [x1(), s1(), x2()];

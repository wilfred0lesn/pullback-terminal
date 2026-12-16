// Mekanisk karaktergivning efter den forseglede skala i research/protocol.json.
// Senior-reviewet bruger denne funktion uændret i hver runde.

const POINTS = { "A+": 4.3, A: 4.0, "A-": 3.7, "B+": 3.3, B: 3.0, "B-": 2.7, "C+": 2.3, C: 2.0, "C-": 1.7, "D+": 1.3, D: 1.0, "D-": 0.7, F: 0 };
const fromPoints = (p) => {
  const order = Object.entries(POINTS).sort((a, b) => b[1] - a[1]);
  let best = "F";
  let bestD = Infinity;
  for (const [g, v] of order) {
    const d = Math.abs(v - p);
    if (d < bestD - 1e-9) {
      best = g;
      bestD = d;
    }
  }
  return best;
};

/**
 * @param res      research/results-holdout.json (train + holdout)
 * @param checks   tjeklister for proces, realisme og risiko (booleans med begrundelse)
 * @param primary  "C1" | "C0" — den kandidat der vurderes (protokollens primære er C1)
 * @param sizing   nøgle i res.holdout.ftmo for den valgte risikostørrelse
 */
function gradeAll(res, checks, primary = "C1", sizing = "C1_cap2") {
  const H = res.holdout;
  const T = res.train;
  const s = H[primary];
  const out = [];

  // Profitabilitet
  {
    const m = s.m;
    const g = m >= 0.08 && s.pf >= 1.35 && s.yearsPositive >= 0.75 ? "A+" : m >= 0.06 && s.pf >= 1.25 ? "A" : m >= 0.04 && s.pf >= 1.15 ? "B" : m >= 0.02 ? "C" : m >= 0 ? "D" : "F";
    out.push({ area: "Profitabilitet", grade: g, evidence: { m, pf: s.pf, yearsPositive: s.yearsPositive } });
  }
  // Statistisk evidens
  {
    const t = s.tHolm;
    const dsr = T.dsr.dsr;
    const g = t >= 3 && dsr >= 0.95 ? "A+" : t >= 2.5 && dsr >= 0.9 ? "A" : t >= 2 ? "B" : t >= 1 ? "C" : t >= 0 ? "D" : "F";
    out.push({ area: "Statistisk evidens", grade: g, evidence: { tHolm: t, dsr } });
  }
  // Robusthed
  {
    const c = [
      ["positiv på hold-out", s.m > 0],
      ["positiv i walk-forward", H.walkForward.stats.m > 0],
      ["≥ 80 % naboer positive", H.neighboursPositive >= 0.8],
      ["intet par/år > 50 % af gevinsten", s.sumR > 0 && s.maxPairShare <= 0.5 && s.maxYearShare <= 0.5],
    ];
    const k = c.filter((x) => x[1]).length;
    const g = k === 4 ? "A+" : k === 3 ? "A" : k === 2 ? "B" : k === 1 ? "C" : T[primary].m > 0 ? "D" : "F";
    out.push({ area: "Robusthed", grade: g, evidence: Object.fromEntries(c) });
  }
  // Risikostyring (tjekliste)
  {
    const r = checks.risk;
    const base = r.dollarSim && r.currencyRule && r.dailyLossOk;
    const g = base && r.gapHistoricalOk && r.gapExtremeOk && r.worstCaseDocumented ? "A+" : base && r.gapHistoricalOk ? "A" : r.cppi ? "B" : "C";
    out.push({ area: "Risikostyring", grade: g, evidence: r });
  }
  // Realisme (tjekliste: hver manglende sænker ét trin)
  {
    const r = checks.realism;
    const missing = Object.values(r).filter((v) => v === false).length;
    const g = ["A+", "A", "B", "C", "D", "F"][Math.min(5, missing)];
    out.push({ area: "Realisme i backtesten", grade: g, evidence: r });
  }
  // Forskningsproces
  {
    const r = checks.process;
    const missing = Object.values(r).filter((v) => v === false).length;
    const g = ["A+", "A", "B", "C", "D", "F"][Math.min(5, missing)];
    out.push({ area: "Forskningsproces", grade: g, evidence: r });
  }
  // FTMO
  {
    const f = H.ftmo[sizing];
    const breaches = checks.risk.historicalBreaches;
    const g = f.funded >= 0.6 && breaches === 0 && f.years <= 1.5 ? "A+" : f.funded >= 0.5 && breaches === 0 ? "A" : f.funded >= 0.4 ? "B" : f.funded >= 0.3 ? "C" : f.funded >= 0.2 ? "D" : "F";
    out.push({ area: "Egnethed som FTMO-værktøj", grade: g, evidence: { funded: f.funded, years: f.years, breaches } });
  }
  // Samlet: dobbelt vægt på profitabilitet og evidens
  const w = out.map((x, i) => (i < 2 ? 2 : 1));
  const pts = out.reduce((a, x, i) => a + POINTS[x.grade] * w[i], 0) / w.reduce((a, x) => a + x, 0);
  return { grades: out, overall: fromPoints(pts), points: pts, allAplus: out.every((x) => x.grade === "A+") };
}

module.exports = { gradeAll, POINTS };

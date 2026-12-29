// A8 watchlist-struktur: korrelationsmatrix og PCA af log-afkast på fælles datoer.
import { signed } from "../../format";
import { eigSym, mean, sd } from "./math";
import type { AnalysisPanel, EquityBars } from "./types";

export interface PcaResult {
  symbols: string[];
  n: number;
  corr: number[][];
  explained: number[];
  loadings: number[][];
  /** Marchenko-Pastur øvre grænse for egenværdier fra ren støj: (1+√(p/n))² */
  mpUpper: number;
  /** Antal egenværdier over støjgrænsen */
  nSignal: number;
}

export function watchlistPca(series: EquityBars[], window = 504, only?: string[]): PcaResult | null {
  const pick = only ? new Set(only.map((s) => s.toUpperCase())) : null;
  const ok = series.filter((s) => s.c.length > 60 && (!pick || pick.has(s.sym.toUpperCase())));
  if (ok.length < 3) return null;
  const sets = ok.map((s) => new Map(s.d.map((d, i) => [d, s.c[i]])));
  const common = ok[0].d.filter((d) => sets.every((m) => m.has(d))).slice(-(window + 1));
  if (common.length < 61) return null;
  const R = ok.map((_, k) => {
    const out: number[] = [];
    for (let i = 1; i < common.length; i++) out.push(Math.log(sets[k].get(common[i])! / sets[k].get(common[i - 1])!));
    return out;
  });
  const n = R[0].length;
  const p = R.length;
  const Z = R.map((r) => {
    const m = mean(r);
    const s = sd(r);
    return r.map((x) => (x - m) / s);
  });
  const corr = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => {
      let s = 0;
      for (let t = 0; t < n; t++) s += Z[i][t] * Z[j][t];
      return s / (n - 1);
    }),
  );
  const { values, vectors } = eigSym(corr);
  const tot = values.reduce((a, b) => a + b, 0);
  const mpUpper = (1 + Math.sqrt(p / n)) ** 2;
  // Fortegn: gør største komponent positiv for stabil visning
  const loadings = vectors.map((v) => {
    const k = v.reduce((bi, x, i) => (Math.abs(x) > Math.abs(v[bi]) ? i : bi), 0);
    return v[k] < 0 ? v.map((x) => -x) : v;
  });
  return {
    symbols: ok.map((s) => s.sym),
    n,
    corr,
    explained: values.map((v) => v / tot),
    loadings,
    mpUpper,
    nSignal: values.filter((v) => v > mpUpper).length,
  };
}

/**
 * @param only    valgfrit udsnit af tickers (fx brugerens watchlist ud af hele universet)
 * @param maxMatrix korrelationsmatrixen vises kun for de første `maxMatrix` tickers efter |PC1-ladning| (default 30)
 */
export function pcaPanel(series: EquityBars[], only?: string[], maxMatrix = 30): AnalysisPanel {
  const r = watchlistPca(series, 504, only);
  const base = { id: "pca", title: "Structure of the favourites (PCA)" };
  if (!r)
    return { ...base, status: "insufficient", reason: "short-history", note: "Needs at least 3 stocks with ≥ 60 trading days in common.", views: [] };
  const top = (k: number) =>
    r.loadings[k]
      .map((x, i) => ({ s: r.symbols[i], x }))
      .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))
      .slice(0, 3)
      .map((o) => `${o.s} ${signed(o.x, 2)}`)
      .join(", ");
  return {
    ...base,
    status: "ok",
    note:
      `PC1 is typically "the market": how much the stocks move together. ` +
      `Only ${r.nSignal} of ${r.symbols.length} components are above the noise limit (Marchenko-Pastur); the rest cannot be told from chance with ${r.n} days.`,
    views: [
      {
        kind: "stats",
        rows: [
          ...r.explained.slice(0, 3).map((e, k) => ({ label: `PC${k + 1} explains`, value: e * 100, unit: "%" as const, digits: 1, hint: top(k) })),
          { label: "Components above noise", value: r.nSignal, unit: "" as const, digits: 0, hint: `limit λ > ${r.mpUpper.toFixed(2)}` },
          { label: "Days in the calculation", value: r.n, unit: "dage" as const, digits: 0 },
        ],
      },
      matrixView(r, maxMatrix),
    ],
  };
}

function matrixView(r: PcaResult, maxMatrix: number) {
  const idx = r.symbols.map((_, i) => i);
  const keep = idx.length <= maxMatrix ? idx : [...idx].sort((a, b) => Math.abs(r.loadings[0][b]) - Math.abs(r.loadings[0][a])).slice(0, maxMatrix).sort((a, b) => a - b);
  return {
    kind: "matrix" as const,
    labels: keep.map((i) => r.symbols[i]),
    m: keep.map((i) => keep.map((j) => +r.corr[i][j].toFixed(3))),
    min: -1,
    max: 1,
  };
}

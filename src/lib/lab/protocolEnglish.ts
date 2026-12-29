// Runde 4-protokollen er forseglet på dansk (research/protocol-round4.json) og må ikke ændres. Her står reglerne på engelsk.
// En oversættelse vises kun, når den danske tekst er præcis den, der blev oversat (samme sha256); ellers vises originalen.
// Kun på serveren (node:crypto).
import { createHash } from "node:crypto";
import type { ProtocolText } from "@/components/lab/round4";

const ENGLISH: Record<string, { sha: string; text: string }> = {
  statement: {
    sha: "e04eb0ce98f7e99f",
    text: `Aim: the best live result at FTMO, not the best backtest. All strategies, parameters, costs, data cleaning, metrics, tests, selection rules and the hold-out verdict are fixed here before any strategy has been run on data. In-sample is a splice of sources (TD 1day before 2020-01-30, NY-17 bars after it; see data.source). The data has been looked at for data quality (range, triangles, weekend bars) but not for strategy results. The period is NOT blind, however: C1 and simple trend rules (SMA/Donchian in the benchmark round) have already been run on NY close data for 2012–2026. The parameters from the literature are used unchanged, so this cannot have guided the parameters, but the period is not blind. The hold-out (2001–2011) is fetched only after the seal and the go-ahead of whoever leads the work, and is evaluated ONCE. C1's parameters, DEFAULT_PARAMS, Pine, the app and the database are not changed by this round.`,
  },
  eligibility: {
    sha: "fa5d2fa0119e4973",
    text: `A stream s ≠ C1 is adoptable in-sample if ALL of these hold: Romano-Wolf adjusted p < 0.05 · DSR (N = 23) ≥ 0.95 · global PBO < 0.20 · the maximum of M4(s) over the sizing grid > the C1 bar, where the C1 bar = the best of T01 (C1 with lag) and the control 'C1 as traded today' (fill at the next open), each with its own best sizing in-sample. The control stays outside N; a candidate must not pass by beating a weakened C1.`,
  },
  frozen: {
    sha: "4a0dac70db9c1ade",
    text: `Frozen candidates = up to 3 adoptable streams with the highest M4 (best sizing). If none is adoptable, the set is empty (C1 is still tested). Sizing per frozen candidate, T01 and 'C1 as traded today' by sizing.rule (frozen together with the candidates).`,
  },
  holdout: {
    sha: "152a4c2d8c42be61",
    text: `ONE look. The script loads the hold-out only if protocol-round4.sha256 and round4-frozen.sha256 match, and writes research/round4-holdout-opened.json. A new run only to fix crashes (never rules); every run is logged. All 23 streams, benchmarks and C1 are reported in the hold-out regardless of the gate (no file drawer). HO1: one-sided p(mean daily return > 0) by stationary bootstrap (block 21, B = 10,000) < 0.05 after Holm over the frozen candidates. · HO2: M2 (≤ 12 months) ≥ the C1 bar in the hold-out = the best of T01 and 'C1 as traded today', each with its frozen sizing, on TD bars. · HO3: M4 > 0 in the hold-out. · The coverage minimum is met. F1–F5 (and B1–B4): 'consistency check: the literature's own sample' (2001–2011 was part of the literature's data, so it is not out-of-sample for them). F7b and our combinations/sizing (F6): out-of-sample for the choice. C1 (T01, the control, F7a and the C1 part of F5/F6): 'partly seen in aggregate (TradingView 2004 →); parameters not tuned on it'. C1-20's first separate test on 2001–2011 (with lag and as traded today), marked 'partly seen in aggregate (TradingView 2004 →; 1,564 trades, +0.035 R, PF 1.19, mixed with 2012–2026, not split by period); parameters not tuned on it': n, E[R] ± SE, t and one-sided p are reported; E[R] ≤ 0 ⇒ the mark 'C1 not confirmed 2001–2011'. Nothing is changed automatically.`,
  },
  adoption: {
    sha: "83776ed3f14a02d8",
    text: `A frozen candidate that is adoptable in-sample AND passes HO1–HO3 is proposed to the user LIVE ALONGSIDE C1 with 50% of the frozen sizing and a sealed forward monitor. C1 is not replaced until forward data shows it.`,
  },
  forward: {
    sha: "3412a19dfa62fdfb",
    text: `Standalone SPRT on monthly returns at 10% vol: H0 μ = 0, H1 μ = 0.5 × the in-sample monthly mean, σ = the in-sample monthly standard deviation, α = β = 0.10, returns clipped to ±3σ. Trade-based ones (F7a's extra pairs): based on R like the C1 monitor.`,
  },
};

export function protocolEnglish(texts: ProtocolText[]): ProtocolText[] {
  return texts.map((t) => {
    const en = ENGLISH[t.key];
    if (!en || createHash("sha256").update(t.text).digest("hex").slice(0, 16) !== en.sha) return t;
    return { ...t, text: en.text, translated: true };
  });
}

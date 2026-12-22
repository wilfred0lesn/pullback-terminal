# Entries, signal frequency, regimes and universe: findings

**None of the 15 variants gets an FTMO account funded faster than the live model. Keep C1 on 20 pairs, one slot, cheapest signal first.**

All 15 produced less R per year through the single slot than H0 out of sample, and all 15 had a lower chance of being funded within 2 years. One number points the other way: regime 0.20 had more accounts funded within 1 year (23% against 16%), but it was well behind at 2 years (30% against 71%) and on the median. No variant caused an FTMO breach, but neither did H0, so there was no risk improvement to gain either.

- Harness: `scripts/swarm/eval-entries.ts` (`--check` runs only the integrity checks)
- Full output: `research/swarm-entries-universe.json`
- The variants and decision rule were committed in `21d7d93`, before the first full run. The harness was not changed afterwards.

## Main result, 2021-01 to 2026-11

Gap-safe sizing (2.2% cap, 25% of buffer, 1 slot, full costs), with 254 weekly starts. H1 trades 28 pairs, the rest 20.
"Funded" means phase 1 (+10%) and phase 2 (+5%) both passed. Median days count unfinished attempts (Kaplan-Meier); "-" means fewer than half got there.

| Variant | Signals/yr | Mean R | Slot trades/yr | Slot R/yr | Funded ≤1y | Funded ≤2y | Median days: phase 1 / funded |
|---|---|---|---|---|---|---|---|
| **H0 live C1, 20 pairs** | 51.5 | +0.085 | 20.8 | **3.27** | 16% | **71%** | 312 / **582** |
| H1 28 pairs | 68.5 | +0.059 | 23.2 | 1.98 | 9% | 17% | 539 / 1274 |
| H1 fresh 8 last in line | 68.5 | +0.059 | 23.2 | 2.28 | 9% | 17% | 499 / 1246 |
| H2 zIn 1.35 | 66.5 | +0.031 | 24.5 | 2.75 | 6% | 23% | 396 / 900 |
| H2 zIn 1.25 | 78.9 | +0.007 | 26.2 | 2.05 | 3% | 38% | 554 / 932 |
| H3 regime 0.25 | 58.6 | +0.074 | 22.5 | 2.94 | 15% | 41% | 311 / 735 |
| H3 regime 0.20 | 65.4 | +0.064 | 24.7 | 2.48 | 23% | 30% | 455 / 812 |
| H3 skip dead markets | 37.5 | +0.087 | 16.5 | 1.78 | 0% | 10% | 665 / 1051 |
| H3 skip wild markets | 40.2 | +0.026 | 18.2 | 2.46 | 5% | 42% | 353 / - |
| H3 both ATR gates | 26.2 | -0.004 | 14.0 | 1.01 | 0% | 7% | 1431 / 1865 |
| H4 deepest z first | 51.5 | +0.085 | 21.1 | 2.69 | 11% | 25% | 414 / - |
| H4 strongest trend first | 51.5 | +0.085 | 21.0 | 2.66 | 11% | 51% | 365 / 694 |
| H4 fixed pair order | 51.5 | +0.085 | 20.5 | 3.08 | 8% | 24% | 442 / 1029 |
| H5 meanLen 7 | 40.9 | +0.073 | 17.6 | 1.76 | 1% | 39% | 449 / - |
| H5 meanLen 8 | 46.5 | +0.051 | 19.4 | 2.10 | 0% | 23% | 507 / - |
| H5 second trigger added | 75.3 | +0.017 | 25.4 | 2.26 | 7% | 36% | 478 / - |

The 1-year and 2-year columns use different sets of starts (only those with enough data after them).

**Risk:** 0 breaches and 0 dead accounts in every row, both normally and with an extra 1R gap on every stop. The worst day was 2.4% (4.6% under gap stress), against the 5% limit. H0's worst peak-to-trough drawdown was 13.7%. Three variants fail the risk rule (at most 1 point worse than H0): H4 by z (16.4%), H4 by trend (16.6%) and meanLen 8 (15.6%).

## Why more signals do not help

The bottleneck is the single slot, not the number of signals. H1 adds 33% more signals, but only 12% more trades fit through the slot, and they are worse on average. H2 at 1.25 adds 53% more signals and loses almost all of the edge.

## In-sample, out-of-sample and fresh pairs

Mean R per signal, then slot R/yr:

| Variant | Core 10, 2014-20 (IS) | Core 10, 2021-26 | Holdout 10, 2021-26 | Fresh 8, 2020-26 |
|---|---|---|---|---|
| H0 | +0.089 / 0.55 | +0.089 / 1.91 | +0.082 / 1.93 | **-0.024 / -0.94** |
| zIn 1.35 | +0.055 / -0.13 | +0.014 / 0.74 | +0.046 / 2.08 | -0.002 / -0.34 |
| zIn 1.25 | +0.015 / -1.06 | +0.021 / 1.31 | -0.007 / 0.64 | -0.027 / -0.62 |
| regime 0.25 | +0.078 / 0.48 | +0.088 / 2.44 | +0.061 / 1.81 | -0.026 / -1.23 |
| regime 0.20 | +0.064 / 0.47 | +0.047 / 1.57 | +0.080 / 2.02 | -0.040 / -1.59 |
| skip dead | +0.038 / -0.48 | +0.117 / 1.02 | +0.063 / 0.41 | +0.028 / -0.38 |
| skip wild | +0.089 / **1.13** | +0.044 / 1.38 | +0.009 / 1.40 | -0.063 / -1.08 |
| meanLen 7 | +0.109 / 0.68 | +0.077 / 1.97 | +0.071 / 1.67 | +0.051 / 0.44 |
| meanLen 8 | +0.107 / 0.21 | +0.033 / 1.70 | +0.066 / 1.54 | +0.033 / 0.34 |
| second trigger | +0.030 / 0.32 | +0.026 / 1.78 | +0.007 / 1.03 | +0.017 / -0.15 |

## Verdict per hypothesis

"Diff" is slot R/yr against H0, with a 90% interval from a paired month-block bootstrap.

- **H1, 28 pairs: rejected.** Diff -1.28 [-2.50, -0.07]. The fresh 8 lose money on their own: 106 trades, -0.024R. Round 3 already rejected this under a sealed rule, so this repeats that answer on the same data. Fresh-pair costs are not the reason: mean R is -0.023 to -0.024 under all three cost sets. GBPCAD looks good (+0.356R), but on 15 trades, and picking it now would be hindsight.
- **H2, lower zIn: rejected.** 1.35: -0.51 [-1.64, +0.61]. 1.25: -1.20 [-3.15, +0.76]. Both were also worse in sample. The walk-forward kept 1.50 every year.
- **H3, regime and ATR gates: rejected.**
  - "Skip wild" is the clearest overfit: best of all variants in sample (1.13 against 0.55), then worse than H0 out of sample (2.46 against 3.27). The walk-forward picked it all six years and lost 0.80 R/yr.
  - Regime 0.25 came closest: -0.33 [-1.32, +0.58]. It beats H0 on the core pairs and loses on the holdout pairs, which is what noise looks like.
- **H4, tie-breaks: rejected.** Lowest spread-to-ATR **is already the live rule**, since cost in R ranks identically. The alternatives gave -0.57 (z), -0.60 (trend) and -0.18 (fixed order).
- **H5, faster pullback: rejected.** A shorter mean gives *fewer* signals at z 1.5, not more. Diffs: -1.50, -1.16 and -1.00. meanLen 7 and 8 are the only variants with positive mean R *and* positive slot R/yr on every set, including the fresh 8, but on the 20 live pairs the slot earns clearly less than with H0.

## Do not trust the 71%

H0 is the best row, but its level is flattering:

1. **Tie-break luck.** With random choices between simultaneous signals, H0 averages **32%** funded within 2 years (16-55% over 25 orders). The live order beats all 25. That may be partly real, but the rule was seen to do well on this data in round 3, and fixed pair order beat it in 2014-2020. (The random runs use starts every 4 weeks, not weekly.)
2. **Monte Carlo is lower.** With tie-break luck removed, H0 passes *phase 1 alone* within 2 years 57% of the time, or 44% if the edge is one standard error lower. H1 gets 49%.
3. **The edge itself is unproven.** H0's mean R has a 90% interval of -0.034 to +0.209. Its deflated Sharpe is 0.49 counting all 206 variants tried in this project (0.95 is the usual bar). That is probably generous, because it assumes independent trades.

Averaged over random tie-breaks, regime 0.25 and 0.20 edge past H0 on slot R/yr (2.81 and 2.67 against 2.60), but not on funded within 2 years (31% and 26% against 32%). That is a tie, not a finding.

## What "out of sample" means here

- C1 was chosen on the core 10 over 2013-2026, so the core 2021-26 column is not out of sample **for H0**. This favours H0. The holdout 10 are the cleaner comparison; there, regime 0.20 and zIn 1.35 scored slightly above H0 (2.02 and 2.08 against 1.93).
- The holdout and fresh sets had both been opened before, and round 3 tried about 60 similar variants on the 20 pairs. No untouched history is left.
- Only 9 core pairs have data before 2020 (NZDUSD starts in 2020), so in-sample selection is thin. The fresh 8 have none.
- Weekly starts overlap heavily. 254 starts over 5.9 years contain only a few independent challenges, so gaps of 10-20 points mean little.
- With about 20 slot trades a year, small improvements cannot be detected. This shows no variant is *demonstrably better*, not that each one is worse.
- Rule d (positive R on the fresh 8) is one H0 fails too. It decided nothing: every variant already failed rules a and b.
- Fresh-pair costs follow the requested 1.4-1.8 pips. That is below the sealed 2.4 for GBPNZD; the sealed and stricter sets are in the JSON.
- Swap is a flat 0.5 pip per night, not real broker rates.

## What does change speed

Position size does; entries do not. With the terminal's faster challenge rules (3% cap, a third of the buffer; its recovery mode is not modelled), the same H0 trades give 41% funded within 1 year, 77% within 2, and a median of 451 days instead of 582. There were no breaches on the actual history. But with an extra 1R gap on every stop, **234 of 254 starts breach**, and the worst day is 6.2%. No entry variant beat H0's 77% there either.

## Recommendation

1. Change nothing in the entries, the filters or the universe.
2. Do not run more parameter searches on this history. It is used up.
3. If one idea is worth logging forward, it is regime 0.25, on paper only and with a rule written down first. At about 20 trades a year, an answer will take years.

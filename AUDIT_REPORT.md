# Strategy swarm: audit report

Branch `research/opus-5-6-strategy-swarm`. Research only: the live C1 signal and risk settings are unchanged.

W1, W2 and W3 are the three research workers: baseline and speed, entries and universe, exits and sizing. The audit replayed 13 rule sets through a separately written FTMO simulator. Its results are in `research/swarm-audit.json`.

## 1. Verdict

**Nothing tested is proven to beat live C1 safely. Keep C1 as it is.**

- **Keep:** C1's entries, exits, 20 pairs, one slot, cheapest signal first, and its sizing (25% of buffer, 2.2% cap). Keep the fast engine for research.
- **Investigate:** the exact gap ceiling at 25% of buffer. It was faster on average in every window it was run on, never breached in the 1R gap test, and left almost no extra dead accounts there (35.2% against 34.2%). It cuts the median time to pass phase 1 from 397 to 371 days, but mostly by risking more per trade. It adds no edge.
- **Reject:** every entry, universe, exit and multi-slot variant, and the combined candidate. Also reject the app's "fast" and 67% recovery rules if a 1R gap must be survivable.

Three findings limit how far any of these results can be trusted, including C1's own:

1. **"Zero breaches" depends on stops filling at the stop price.** If each stop instead fills at that day's worst price, live C1 breaches the daily limit in 21.5% of Monte Carlo paths. That is a pessimistic bound, not a forecast.
2. **The edge is unproven.** The 8 fresh pairs lose money (-0.019R per signal), and so did the live 20 per signal in 2024-2026 (-0.051R).
3. **The headline pass rate is flattered by signal order.** With that luck removed, C1 passes phase 1 in 65.3% of paths, not 86.2%.

**Decision for you:** `recommendedRules` in `src/lib/config.ts` suggests the "fast" rule for Challenge and Verification, not the 2.2% rule audited here as live C1. The code comments call this deliberate, since a breach there costs only the fee. It still fails the 1R gap test in 90.4% of paths.

## 2. Engine speed and parity

**The fast engine is an exact replacement for the reference engine in research sweeps.**

- **Audit check:** 61 configurations (the default and 60 random) on 20 pairs gave 1,220 engine runs, 40,625 trades and 31,086,570 compared numbers. The largest difference was 0.
- **Portfolio rules W1 had not covered:** 335 rolling starts matched, including the 3% cap, two slots and the 1R gap.
- **W1's own check:** 0 difference across 659,322 trade numbers. Both runs found 517 trades with default settings.

| 100-config sweep | Reference, CPU ms | Fast, CPU ms | Audit speedup | W1 speedup |
|---|---|---|---|---|
| Rule sweep, metrics only | 28,045 | 687 | 40.8x | 41.04x |
| Rule sweep, full output | 28,045 | 1,289 | 21.8x | 19.14x |
| Length sweep, metrics only | 26,768 | 1,815 | 14.7x | 13.99x |
| Length sweep, full output | 26,768 | 2,562 | 10.4x | 10.01x |

- Compare CPU time, not wall time: other work was running on the machine.
- The gain is for repeated sweeps. W1 measured a single cold run as slower than the reference (0.62x).

**The audit simulator was checked too.** It matched `simulatePortfolio` on 76 starts and W3's simulator on 1,000 paths.

**No look-ahead was found.** Replacing all later prices with distorted ones changed none of 39,369 earlier trades in 3,584 runs. Entry timing and fill order had 0 errors.

## 3. Baseline against candidates

How to read the tables:

- **Monte Carlo (MC):** 3,000 paths over 1,095 days, starting from $100,000. Every rule on the same market sees the same paths.
- **Replay:** 205 weekly starts in real order, each followed for 730 days. The starts overlap heavily.
- **Funded:** phase 1 (+10%) and phase 2 (+5%) both passed.
- **Max total DD:** measured from the starting balance, as FTMO does, unless marked "from peak".
- **Dead:** the remaining buffer is too small for the minimum lot.
- **Gap MC:** every stop loses an extra 1R. **Planned gap day:** the largest daily loss if an open trade stops with a 1R gap at the scenario's worst costs. The limit is 5%.
- **">1,095" and ">730":** fewer than half the attempts got there in time.

### Live 20, 2021-01-01 to 2026-12-02

Trades:

| Candidate | Signals | Win rate | Mean R per signal (t) | Slot trades | Mean R per slot trade (t) | Return, % of account/yr |
|---|---|---|---|---|---|---|
| **Live C1** (25% of buffer, 2.2% cap) | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 7.10 |
| Exact ceiling, 25% | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 7.61 |
| Exact ceiling, 33% | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 7.61 |
| App "fast" (33%, 3% cap) | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 9.69 |
| App "fast" + 67% recovery | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 9.69 |
| 33% of buffer, 2.2% cap | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 7.10 |
| 45% of buffer, 2.2% cap | 303 | 64.0% | +0.081 (2.00) | 122 | +0.157 (2.38) | 7.10 |
| Exit SMA9 | 301 | 66.4% | +0.120 (2.77) | 111 | +0.201 (2.76) | 8.23 |
| Time stop 5 bars | 303 | 61.1% | +0.087 (2.23) | 125 | +0.160 (2.57) | 7.40 |
| Regime 0.25 | 346 | 64.0% | +0.068 (1.78) | 132 | +0.131 (2.04) | 6.42 |
| zIn 1.35 | 392 | 60.5% | +0.035 (1.00) | 145 | +0.117 (2.01) | 6.23 |
| Skip wild ATR | 237 | 61.4% | +0.021 (0.46) | 107 | +0.135 (2.06) | 5.35 |
| 28 pairs | 403 | 63.7% | +0.057 (1.62) | 136 | +0.094 (1.49) | 4.71 |

Win rates come from the W2 and W3 files, because the audit file does not store them. The W2 rows (regime, zIn, wild ATR, 28 pairs) end on 2026-11-13, so their signal counts differ slightly.

Monte Carlo (no rule breached a limit in this run):

| Candidate | Pass phase 1 | Pass ≤1y | Funded | Median days: phase 1 / funded | Max daily DD | Max total DD | Dead |
|---|---|---|---|---|---|---|---|
| **Live C1** (25% of buffer, 2.2% cap) | 86.2% | 45.2% | 71.0% | 397 / 725 | 2.39% | 9.75% | 0.0% |
| Exact ceiling, 25% | 86.7% | 49.4% | 71.9% | 371 / 683 | 2.49% | 9.77% | 0.0% |
| Exact ceiling, 33% | 87.6% | 51.0% | 74.0% | 358 / 652 | 2.49% | 9.82% | 0.4% |
| App "fast" (33%, 3% cap) | 88.1% | 62.2% | 76.0% | 273 / 533 | 3.26% | 9.82% | 0.5% |
| App "fast" + 67% recovery | 88.4% | 62.3% | 77.0% | 273 / 528 | 3.26% | 9.85% | 7.7% |
| 33% of buffer, 2.2% cap | 86.9% | 46.0% | 73.0% | 395 / 700 | 2.39% | 9.82% | 0.4% |
| 45% of buffer, 2.2% cap | 87.0% | 46.1% | 73.7% | 393 / 694 | 2.39% | 9.84% | 1.5% |
| Exit SMA9 | 90.5% | 52.2% | 78.5% | 354 / 624 | 2.39% | 9.80% | 0.0% |
| Time stop 5 bars | 88.3% | 45.5% | 73.3% | 395 / 689 | 2.35% | 9.68% | 0.0% |
| Regime 0.25 | 80.7% | 44.4% | 63.8% | 410 / 775 | 2.39% | 9.79% | 0.0% |
| zIn 1.35 | 82.0% | 42.0% | 65.4% | 428 / 785 | 2.35% | 9.79% | 0.0% |
| Skip wild ATR | 77.4% | 32.4% | 57.4% | 525 / 928 | 2.39% | 9.79% | 0.0% |
| 28 pairs | 73.2% | 34.4% | 52.4% | 549 / 1,036 | 2.39% | 9.81% | 0.1% |

Replay and gap stress:

| Candidate | Replay: pass phase 1 ≤2y | Replay: funded ≤2y | Replay: median days phase 1 | Gap MC: pass phase 1 | Gap MC: daily breach | Gap MC: dead | Gap MC: max daily DD | Planned gap day |
|---|---|---|---|---|---|---|---|---|
| **Live C1** (25% of buffer, 2.2% cap) | 92.2% | 71.2% | 399 | 38.0% | 0.0% | 34.2% | 4.58% | 4.79% |
| Exact ceiling, 25% | 92.7% | 75.6% | 328 | 38.7% | 0.0% | 35.2% | 4.82% | 4.85% |
| Exact ceiling, 33% | 95.1% | 77.6% | 320 | 41.7% | 0.0% | 56.6% | 4.82% | 4.85% |
| App "fast" (33%, 3% cap) | 94.6% | 77.6% | 217 | 23.5% | 90.4% | 0.0% | 6.25% | 6.53% |
| App "fast" + 67% recovery | 92.7% | 77.1% | 217 | 23.5% | 90.4% | 0.0% | 6.25% | 6.53% |
| 33% of buffer, 2.2% cap | 92.2% | 76.1% | 396 | 40.7% | 0.0% | 55.6% | 4.58% | 4.79% |
| 45% of buffer, 2.2% cap | 92.2% | 77.6% | 396 | 42.4% | 0.0% | 68.6% | 4.58% | 4.79% |
| Exit SMA9 | 81.5% | 76.1% | 291 | 46.7% | 0.0% | 27.3% | 4.58% | 4.79% |
| Time stop 5 bars | 99.5% | 67.8% | 376 | 50.0% | 0.0% | 19.9% | 4.55% | 4.67% |
| Regime 0.25 | 95.6% | 41.0% | 458 | 34.4% | 0.0% | 46.8% | 4.58% | 4.79% |
| zIn 1.35 | 88.3% | 25.9% | 465 | 28.6% | 0.0% | 44.9% | 4.55% | 4.79% |
| Skip wild ATR | 76.1% | 42.9% | 390 | 34.7% | 0.0% | 29.6% | 4.58% | 4.79% |
| 28 pairs | 63.4% | 22.9% | 581 | 24.4% | 0.0% | 55.5% | 4.55% | 4.87% |

No rule breached a limit in the replay without gap stress. "Fast" with recovery also breached the total limit in 0.03% of gap paths.

### Live 20, 2014-2020 (Monte Carlo)

| Rule | Pass phase 1 | Funded | Max daily / total DD | Dead | Planned gap day |
|---|---|---|---|---|---|
| **Live C1** | 37.5% | 15.6% | 2.29% / 9.66% | 0.0% | 5.00% |
| Exact ceiling, 25% | 39.3% | 16.8% | 2.44% / 9.68% | 0.0% | 4.85% |
| Exact ceiling, 33% | 41.4% | 19.7% | 2.44% / 9.80% | 0.3% | 4.85% |
| App "fast" | 48.5% | 25.7% | 3.14% / 9.80% | 0.3% | 6.81% |
| App "fast" + recovery | 49.1% | 26.2% | 3.14% / 9.84% | 11.9% | 6.81% |

C1's planned gap day here is 4.996%, just under the limit. One EURCHF trade causes it.

### Fresh 8, 2021-2026 (Monte Carlo)

C1 has 100 signals here at -0.019R each (62.0% win rate, from W3), and 58 slot trades at -0.042R.

| Rule | Pass phase 1 | Funded | Max daily / total DD | Gap MC: pass phase 1 | Gap MC: daily breach | Gap MC: dead | Planned gap day |
|---|---|---|---|---|---|---|---|
| **Live C1** | 13.3% | 3.1% | 2.37% / 9.72% | 5.9% | 0.0% | 18.8% | 4.87% |
| Exact ceiling, 25% | 14.8% | 3.7% | 2.48% / 9.73% | 6.6% | 0.0% | 19.5% | 4.85% |
| Exact ceiling, 33% | 15.2% | 4.1% | 2.48% / 9.82% | 6.8% | 0.0% | 50.4% | 4.85% |
| App "fast" | 23.8% | 9.3% | 3.23% / 9.82% | 9.1% | 97.5% | 0.0% | 6.64% |
| App "fast" + recovery | 24.0% | 9.4% | 3.23% / 9.85% | 9.1% | 97.5% | 0.0% | 6.64% |

More size raises the pass rate even though these pairs lose money. A higher pass rate is therefore not evidence of a better strategy.

### Core 10 and Holdout 10

**These numbers are W2's, not the audit's.** The audit did not run Core and Holdout separately, and no worker ran the sizing or exit candidates on them. Sizing changes use the same trades as C1, but their pass rates on these sets are unknown.

| Window | Candidate | Signals | Win rate | Mean R | Slot R/yr | Replay: pass phase 1 ≤2y | Median days phase 1 | MC: pass phase 1 ≤2y | Max daily DD | Max DD from peak | Gap stress: worst day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Core 10, 2014-20 | **Live C1** | 168 | 60.1% | +0.089 | 0.55 | 10.0% | not reached | 34.7% | 2.29% | 13.0% | 4.48% |
| Core 10, 2014-20 | Regime 0.25 | 190 | 60.5% | +0.078 | 0.48 | 17.2% | not reached | 32.9% | 2.29% | 13.1% | 4.48% |
| Core 10, 2014-20 | zIn 1.35 | 229 | 59.8% | +0.055 | -0.13 | 2.3% | not reached | 31.7% | 2.82% | 13.9% | 4.98% |
| Core 10, 2014-20 | Skip wild ATR | 133 | 62.4% | +0.089 | 1.13 | 27.6% | 926 | 30.5% | 2.29% | 11.3% | 4.48% |
| Core 10, 2021-26 | **Live C1** | 144 | 64.6% | +0.089 | 1.91 | 67.8% | 578 | 42.5% | 2.38% | 13.3% | 4.58% |
| Core 10, 2021-26 | Regime 0.25 | 170 | 65.3% | +0.088 | 2.44 | 82.7% | 389 | 50.2% | 2.38% | 12.0% | 4.58% |
| Core 10, 2021-26 | zIn 1.35 | 182 | 58.8% | +0.014 | 0.74 | 30.7% | not reached | 31.6% | 2.35% | 16.7% | 4.55% |
| Core 10, 2021-26 | Skip wild ATR | 110 | 63.6% | +0.044 | 1.38 | 28.2% | 1,187 | 29.5% | 2.38% | 14.5% | 4.58% |
| Holdout 10, 2021-26 | **Live C1** | 158 | 63.9% | +0.082 | 1.93 | 38.1% | 813 | 43.1% | 2.39% | 11.3% | 4.55% |
| Holdout 10, 2021-26 | Regime 0.25 | 174 | 62.6% | +0.061 | 1.81 | 26.7% | 1,043 | 39.3% | 2.39% | 10.7% | 4.55% |
| Holdout 10, 2021-26 | zIn 1.35 | 208 | 62.0% | +0.046 | 2.08 | 32.7% | 787 | 35.9% | 2.36% | 11.1% | 4.55% |
| Holdout 10, 2021-26 | Skip wild ATR | 126 | 59.5% | +0.009 | 1.40 | 13.4% | 1,810 | 19.2% | 2.39% | 12.1% | 4.55% |

- The replay columns here use W2's own weekly starts, and median days include unfinished attempts.
- Nothing breached a limit in this table, with or without gap stress.
- W1 also has full-history Core and Holdout baselines from 2013. They use other start dates and are not comparable with this table.

## 4. Findings by workstream

### W1: baseline and speed

- **Confirmed:** parity, speedup and trade counts.
- **Easy to misread:** W1's 97.0% phase 1 pass rate for Live 20 has no time limit. Its Monte Carlo gives 48.8% within two years, and 29.4% with no edge at all.

### W2: entries and universe

- **Confirmed: reject all 15 variants.** W2's evaluation script is unchanged since the commit that fixed its decision rule (`21d7d93`).
- **More signals do not help, because one slot is the bottleneck.** 28 pairs gives 403 signals instead of 303, but only 136 slot trades instead of 122, and they are worse (+0.094R against +0.157R).
- **Clearest overfit: skip wild ATR.** It was the best variant in sample (1.13 slot R/yr against 0.55), then fell behind out of sample (2.46 against 3.27).
- **Closest miss: regime 0.25.** It beats C1 on Core but not on Holdout, and in the audit it funds 63.8% against 71.0%.

### W3: exits and sizing

- **Confirmed: reject the exit and multi-slot changes.** The audit re-ran SMA9 and the 5-bar time stop. The other exits and all multi-slot rules rest on W3's simulator.
- **SMA9 looks best on Live 20 but is not proven.** It funds 78.5% against 71.0%, yet W3 found it 19 days slower on the fresh pairs. Fewer replay starts also passed phase 1 (81.5% against 92.2%).
- **The 5-bar time stop** funds 73.3%, but W3 found it 20 days slower in sample.

**The exact ceiling is mostly extra size.** It replaces the flat 2.2% cap with `4.85% / (2 + the trade's worst cost in R)`, which raises average risk from 2.164% to 2.308%.

| Rule | Median days, phase 1 | Mean days (capped) | Funded | Planned gap day |
|---|---|---|---|---|
| Live C1, 2.2% cap | 397 | 507 | 71.0% | 4.79% |
| Flat cap at the same average risk (2.308%) | 378 | 491 | 71.4% | 5.03% |
| Exact ceiling, 25% | 371 | 485 | 71.9% | 4.85% |

- Extra size explains 19 of the 26 days saved. The formula's real benefit is staying under 5% while using that size.
- The time saving is consistent: 13 to 30 mean days (90% interval). The pass-rate change is not distinguishable from zero (-0.4 to +2.4 points).
- At 33% of buffer it is faster still (358 days), but dead accounts under gap stress rise from 34.2% to 56.6%.

**Where W3 overstates safety:**

- **"Holds 4.85% on every trade" is only true at the assumed costs.** With a 1 pip swap per night, the planned gap day is 5.16% for the exact ceiling. Live C1 also goes over, at 5.10%.
- **"The worst loss was 1.10 times the budgeted risk" fits only the 2021-2026 trades.** The worst booked stop in the full history is -1.411R.

### Combined candidate

W3's file contains a combination of its in-sample winners (8-bar time stop plus exact ceiling at 40%) that `FINDINGS_EXITS.md` does not mention. These are W3's numbers; the audit did not re-run it.

| Set | Rule | Pass phase 1 | Funded | Median days | Avg days (capped) | Dead | Dead under 1R gap |
|---|---|---|---|---|---|---|---|
| IS | **Live C1** | 36.7% | 15.4% | >1,095 | 895 | 0.0% | 34.9% |
| IS | Exact ceiling, 40% | 42.2% | 19.6% | >1,095 | 858 | 1.5% | 79.0% |
| IS | Combined | 44.0% | 21.6% | >1,095 | 847 | 1.4% | 78.2% |
| OOS | **Live C1** | 86.8% | 72.5% | 386 | 496 | 0.0% | 31.2% |
| OOS | Exact ceiling, 40% | 88.5% | 76.2% | 344 | 461 | 1.0% | 61.0% |
| OOS | Combined | 88.4% | 75.8% | 349 | 464 | 0.9% | 61.0% |
| FRESH | **Live C1** | 14.1% | 3.5% | >1,095 | 1031 | 0.0% | 19.3% |
| FRESH | Exact ceiling, 40% | 16.5% | 4.3% | >1,095 | 1019 | 0.3% | 68.1% |
| FRESH | Combined | 16.5% | 4.3% | >1,095 | 1018 | 0.3% | 65.7% |
| ALL28 | **Live C1** | 73.9% | 55.4% | 502 | 601 | 0.1% | 52.4% |
| ALL28 | Exact ceiling, 40% | 76.9% | 60.9% | 438 | 558 | 3.8% | 78.7% |
| ALL28 | Combined | 74.8% | 58.2% | 464 | 574 | 4.4% | 80.0% |

**Reject.** It beats the exact ceiling alone in sample, but not on the 2021-2026 pairs. Under gap stress there, dead accounts rise from 31.2% to 61.0%. No entry change was ever combined with an exit or sizing change.

## 5. Fragile assumptions

### Stop fills

Of 143 historical stops across all 28 pairs, price went at least 1R past the stop on 6 of those days, and at most 1.79R. Only 1 opened beyond the stop. Daily bars cannot show where the stop would really have filled, so this test assumes the worst price of the day:

| Rule | MC: pass phase 1 | MC: funded | MC: daily breach | MC: total breach | MC: max daily DD | Replay: daily breach |
|---|---|---|---|---|---|---|
| **Live C1** | 59.7% | 41.4% | 21.5% | 0.0% | 6.09% | 45.4% |
| Exact ceiling, 25% | 61.2% | 43.0% | 20.2% | 0.0% | 6.58% | 45.9% |
| Exact ceiling, 33% | 62.0% | 44.6% | 21.2% | 0.0% | 6.58% | 44.9% |
| App "fast" | 62.6% | 46.8% | 30.7% | 0.0% | 8.33% | 14.1% |
| App "fast" + recovery | 62.3% | 46.7% | 30.6% | 5.1% | 8.33% | 14.1% |

- The exact ceiling is about as exposed as C1 here, not safer.
- "Fast" breaches less often than C1 in the replay, but more often in the Monte Carlo. The replay covers one price history with overlapping starts, so I give it less weight.
- On a fresh account, C1 can take 1.09R of extra slippage on its tightest trade before a daily breach. The exact ceiling can take 1.06R and "fast" 0.49R.

### Edge, costs and period

Each cell is pass phase 1 / funded, from the Monte Carlo:

| Scenario | **Live C1** | Exact ceiling, 25% | Exact ceiling, 33% | App "fast" |
|---|---|---|---|---|
| Recorded edge | 86.2% / 71.0% | 86.7% / 71.9% | 87.6% / 74.0% | 88.1% / 76.0% |
| Random order of same-day signals | 79.8% / 63.1% | 80.4% / 64.2% | 81.5% / 66.3% | 82.7% / 68.4% |
| Signal-order luck removed | 65.3% / 41.4% | 66.9% / 42.9% | 68.5% / 46.1% | 70.7% / 50.2% |
| Half edge | 64.6% / 40.5% | 66.0% / 41.9% | 67.8% / 45.0% | 70.0% / 49.2% |
| Zero edge | 36.3% / 15.2% | 38.0% / 16.7% | 40.4% / 19.2% | 45.3% / 23.6% |
| Spread x1.5, swap 1 pip | 81.2% / 62.4% | 81.7% / 63.6% | 83.1% / 66.9% | 83.6% / 69.0% |
| 2014-2017 only | 60.4% / 31.1% | 61.6% / 32.0% | 65.1% / 36.5% | 69.6% / 42.9% |
| 2018-2020 only | 17.3% / 5.7% | 18.6% / 6.5% | 19.9% / 7.2% | 26.6% / 11.4% |
| 2021-2023 only | 98.4% / 93.2% | 98.6% / 93.7% | 98.9% / 95.4% | 98.9% / 96.2% |
| 2024-2026 only | 69.9% / 50.4% | 70.9% / 51.8% | 72.1% / 53.6% | 73.3% / 56.0% |

- The ranking barely changes, but the level does. Period and edge matter far more than the choice of sizing rule.
- C1's phase 1 pass rate has a 90% interval of 49.2% to 99.6% when the history itself is resampled.

### Recovery from a nearly empty buffer

A $10,000 account at $9,110.65 with a +5% target, the default in `config.ts`:

| Rule | Pass | Dead | Pass, luck removed | 1R gap: total / daily breach | Worst fill: total / daily breach |
|---|---|---|---|---|---|
| **Live C1**, 25% | 9.3% | 67.0% | 1.7% | 0.0% / 0.0% | 0.0% / 0.6% |
| Exact ceiling, 25% | 9.7% | 67.0% | 1.8% | 0.0% / 0.0% | 0.0% / 0.6% |
| 45% of buffer, 2.2% cap | 29.8% | 54.1% | 11.2% | 0.0% / 0.0% | 7.4% / 3.2% |
| 67% of buffer, 3% cap | 32.5% | 64.5% | 16.1% | 76.4% / 13.7% | 13.0% / 4.3% |

W3 suggests 45% in place of 67%. That removes the breaches at a 1R gap, but not under worst fills. With order luck removed, both rules usually end dead.

### Data limits

- **The Swiss franc shock is missing for EURCHF.** Its bars jump from 2014-12-31 to 2015-01-19, a gap of 60R. USDCHF moved 12.65R on 2015-01-15. No sizing rule here would survive that against an open position.
- **No clean test data is left.** C1 was chosen on the Core pairs through 2026, and the other sets have been opened before. This swarm added 15 entry variants and 36 exit and sizing candidates.
- **Not modelled:** real broker swap rates, news spreads, price order within a day, and FTMO's minimum number of trading days.

## 6. Decisions

| Item | Decision | Why |
|---|---|---|
| C1 entries, exits, 20 pairs, one slot | **Keep** | No alternative was better in every window |
| C1 sizing: 25% of buffer, 2.2% cap | **Keep** | No breaches with a 1R gap on every stop; the exact ceiling is not proven safer |
| Fast engine | **Keep**, research only | Zero difference in 31 million numbers; about 10x to 41x less CPU time in sweeps |
| Exact ceiling, 25% of buffer | **Investigate** | Faster on average in every window it was run on, but mainly through size; depends on swap and stop-fill assumptions |
| Exact ceiling, 33% or 40% | **Reject** | Little extra speed; dead accounts under gap stress rise from 34% to 57% at 33% (audit), and from 31% to 61% at 40% (W3) |
| 33% or 45% of buffer, 2.2% cap | **Reject** for a fresh account | Saves 2 to 4 median days; dead accounts under gap stress rise from 34% to 56% and 69% |
| 45% instead of 67% in recovery | **Investigate** | No breaches at a 1R gap, but still breaches under worst fills |
| App "fast" rule (33%, 3% cap) | **Reject** under the gap constraint | Median 273 days, but 90.4% daily breaches with a 1R gap |
| 67% recovery rule | **Reject** under the gap constraint | 76.4% total and 13.7% daily breaches from the default account with a 1R gap |
| Exit SMA9 | **Investigate**, new data only | Best result on Live 20, slower on the fresh pairs |
| 5-bar time stop | **Reject** | Slightly faster on Live 20 2021-2026, slower in sample, no gain on the fresh pairs |
| Other exits: time stops, SMA4/5, targets, partials, trails | **Reject** | Slower, inconsistent or no effect (W3) |
| Two or three slots | **Reject** | Slower once total risk stays gap-safe (W3) |
| 28 pairs | **Reject** | Funded falls from 71.0% to 52.4%; the added pairs lose money |
| Lower zIn, ATR gates, other tie-breaks, shorter mean | **Reject** | None met W2's pre-set decision rule |
| Regime 0.25 | **Reject**; paper log at most | Better on Core, worse on Holdout and in the audit |
| Combined candidate | **Reject** | No gain over the exact ceiling alone on 2021-2026 data |

**Before adopting the exact ceiling:**

1. Replace the flat 0.5 pip swap with real broker rates and confirm the planned gap day stays under 5%.
2. Measure real stop fills, from intraday data or the MT5 log.
3. Write the acceptance rule down first, then judge it on new trades only. At about 21 slot trades a year, that will take years.

## 7. Reproduce

```
npx tsx scripts/swarm/audit-verify.ts            # everything, writes research/swarm-audit.json
npx tsx scripts/swarm/audit-verify.ts parity     # one section, prints only
npm test
```

The price files are not in the repo. For this report I read the saved results and did not re-run the simulations. `npm test` passes: 253 of 253.

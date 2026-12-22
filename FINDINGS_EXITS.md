# Exits, slots and sizing: what shortens days-to-pass?

Research branch only (`research/swarm-exits-sizing`). Nothing in `src/`, the live model or the sealed protocols was changed.
Rerun: `npx tsx scripts/swarm/eval-exits-sizing.ts` (about 25 s). Full output: `research/swarm-exits-sizing.json`.

## Answer

1. **No exit change earns adoption.** Time stops, a faster SMA, take-profits, partials and trails are slower, inconsistent or do nothing.
2. **Two slots are slower, not faster**, once total risk has to stay under the gap ceiling.
3. **One sizing change is faster and stays inside every limit:** replace the flat 2.2% cap with each trade's own gap ceiling,
   `4.85% / (2 + that trade's worst cost in R)`. Out of sample the median time to pass phase 1 falls from 386 to 354 days, with no breaches.
   This is about 7% more risk per trade, not a better edge.
4. **The app's "fast" rule (3% cap, 33% of buffer) is much faster (267 days) but breaks the gap constraint.** One stop with a 1R gap
   costs up to 6.5% in a day. The app currently recommends this rule for Challenge and Verification.
5. **The edge matters more than any of this.** On the 8 fresh pairs the model loses money, and only 14% pass phase 1 within three years.

## Method

| Set | Pairs | Entries | Used for |
|---|---|---|---|
| IS | 20 live pairs, bars cut at 2020-12-31 | 2014-2020 | the only set allowed to pick winners |
| OOS | 20 live pairs | 2021-01 to 2026-12-02 | judging |
| FRESH | 8 fresh pairs | 2021-01 to 2026-11-13 | judging |
| ALL28 | both, competing for the same slot | 2021-01 to 2026-11-13 | judging |

- **Costs:** spread and commission per side from the sealed protocols, 0.5 pip swap per night (Wednesday x3), 0.5 pip stop slippage.
  Open positions are marked after costs. If stop and target fall in the same bar, the stop is assumed to come first.
- **Replay:** a fresh $100k attempt (+10%, then +5%) starts every week on the real order of events and is followed for 730 days.
- **Monte Carlo (MC):** 3,000 paths of 60-day market blocks, 1,095-day horizon. All candidates see the same blocks.
- **Gap stress, two ways:** (a) every stop costs 1R extra; (b) every day, assume all open trades stop with a 1R gap and check the 5% and 10% limits.
- **Adoption rule, coded before the first run:** no breach in any test on any set, faster on IS, OOS and FRESH, and for exits and slots a 95% interval above zero.
- **Self-checks on every run:** 1,882 trades match `runEngine`, 48 starts match `simulatePortfolio`, and cutting the data at 2020 changes no earlier trade.

"Avg days" below is the mean number of days to pass phase 1, counting non-passers at the 1,095-day horizon. It is the selection score.

## Out-of-sample results (20 pairs, 2021-2026, Monte Carlo)

"Gap day" is the worst single-day loss if every open trade stops with a 1R gap; it must stay below 5%.
No candidate breached a limit at historical prices, so the breach column shows the runs where every stop gaps by 1R.

| Candidate | Pass P1 | Funded | Median days P1 | Avg days, vs baseline | Max daily / total DD | Gap day | Breach, all stops gap | Verdict |
|---|---|---|---|---|---|---|---|---|
| **E0 baseline** | 86.8% | 72.5% | 386 | 496 | 2.39 / 9.80% | 4.79% | 0% | baseline |
| Time stop 5 | 89.2% | 76.3% | 381 | -11 | 2.35 / 9.77% | 4.67% | 0% | reject: 20 days slower IS |
| Time stop 7 | 87.1% | 73.1% | 389 | 0 | 2.39 / 9.80% | 4.70% | 0% | reject |
| Time stop 8 (IS pick) | 86.6% | 72.2% | 395 | +6 | 2.39 / 9.80% | 4.72% | 0% | reject: failed OOS |
| Time stop 12 | 87.3% | 73.5% | 382 | -5 | 2.39 / 9.80% | 4.83% | 0% | reject: 5.05% gap day IS |
| Exit SMA4 | 73.4% | 49.7% | 642 | +178 | 2.38 / 9.74% | 4.79% | 0% | reject |
| Exit SMA5 | 83.9% | 63.9% | 502 | +87 | 2.38 / 9.64% | 4.79% | 0% | reject |
| Exit SMA9 (reference) | 90.3% | 79.7% | 342 | -50 | 2.39 / 9.77% | 4.79% | 0% | unproven: 19 days slower on FRESH |
| Take-profit 1.5R | 84.4% | 70.1% | 421 | +35 | 2.39 / 9.80% | 4.79% | 0% | reject |
| Take-profit 2R | 85.6% | 71.5% | 403 | +18 | 2.39 / 9.80% | 4.79% | 0% | reject |
| Take-profit 2.5R | 86.4% | 72.1% | 393 | +8 | 2.39 / 9.80% | 4.79% | 0% | reject |
| 50% at 1R + breakeven | 85.3% | 71.0% | 411 | +26 | 2.39 / 9.80% | 4.79% | 0% | reject |
| Trail 1 or 2 ATR after +1R | 86.8% | 72.5% | 386 | 0 | 2.39 / 9.80% | 4.79% | 0% | no effect |
| 2 slots x 1.1%, strict currency | 59.2% | 27.6% | 921 | +341 | 2.34 / 9.80% | 4.72% | 0% | reject: far slower |
| 2 slots, 1.5% then the rest, heat 2.2% | 73.7% | 49.1% | 663 | +202 | 2.33 / 9.80% | 4.73% | 0% | reject: far slower |
| 2 slots x 2.2%, heat 4.4% | 80.4% | 64.5% | 389 | +29 | 4.68 / 9.81% | **9.45%** | **36.9%** | reject: unsafe and slower |
| 33% of buffer, cap 2.2% | 87.8% | 74.2% | 382 | -8 | 2.39 / 9.82% | 4.79% | 0% | safe, tiny gain |
| 45% of buffer, cap 2.2% | 88.2% | 74.6% | 381 | -10 | 2.39 / 9.83% | 4.79% | 0% | safe, tiny gain |
| 67% of buffer, cap 2.2% | 88.1% | 74.9% | 381 | -12 | 2.39 / 9.84% | 4.79% | **56.9%** | reject: breaks the 10% limit |
| Risk capped at USD to target | 86.0% | 68.6% | 452 | +45 | 2.39 / 9.80% | 4.79% | 0% | reject: slower |
| **Exact ceiling, 25% of buffer** | 87.2% | 74.1% | **354** | **-22** | 2.49 / 9.80% | 4.85% | 0% | **safe, recommended** |
| **Exact ceiling, 33% of buffer** | 88.2% | 76.0% | **346** | **-33** | 2.49 / 9.82% | 4.85% | 0% | safe, thinner buffer |
| Exact ceiling, 40% (IS pick) | 88.5% | 76.2% | 344 | -35 | 2.49 / 9.83% | 4.85% | 0% | safe, more dead buffers |
| Cap 2.5%, no gap guard | 87.4% | 74.5% | 336 | -40 | 2.72 / 9.79% | **5.44%** | **71.5%** | reject: unsafe |
| App's "fast" rule (3%, 33%) | 88.4% | 77.8% | 267 | -98 | 3.26 / 9.82% | **6.53%** | **91.1%** | reject: unsafe |

The JSON also has take-profit 1R, 50% at 1R without breakeven, 3 slots, the direction-only currency rule, 2 slots at 3.0% heat, 20% and 40% of buffer, caps of 1.5-2.0%, and risk at half the USD to target. All were rejected except 40% of buffer (safe, 10 average days faster).

Every rule can lose almost the full 10% on its worst path. Sizing by buffer stops short of the limit; it does not prevent the drawdown.

## IS against OOS

| Candidate | Avg-days change: IS | OOS | FRESH | ALL28 |
|---|---|---|---|---|
| Baseline level | 895 | 496 | 1,031 | 601 |
| Time stop 8 | -10 | +6 | +2 | +18 |
| Exit SMA9 | -7 | -50 | +19 | -64 |
| 2 slots x 1.1% | +112 | +341 | +63 | +263 |
| Exact ceiling, 25% | -19 | -22 | -9 | -22 |
| Exact ceiling, 33% | -34 | -33 | -12 | -38 |
| Exact ceiling, 40% | -37 | -35 | -12 | -43 |
| App's "fast" rule | -110 | -98 | -77 | -96 |

| Baseline by set | R per slot trade | Pass P1, 3 years | Funded, 3 years | Pass P1 in replay, 2 years |
|---|---|---|---|---|
| IS | +0.025 | 36.7% | 15.4% | 14.9% |
| OOS | +0.157 | 86.8% | 72.5% | 92.2% |
| FRESH | -0.042 | 14.1% | 3.5% | 4.5% |
| ALL28 | +0.094 | 73.9% | 55.4% | 62.9% |

Replay on OOS: the baseline's median is 399 days, 328 with the exact ceiling at 25% and 320 at 33%.

Choosing the best exit again each year on past data (walk-forward, 2017-2026) returned 25.4% in total at fixed size, against 37.8% for leaving C1 alone.

## Why

- **The slot is empty two thirds of the time.** A trade is open on only 33% of OOS days. Freeing the slot sooner rarely lets in another trade: a 5-bar time stop adds 0.5 trades a year.
- **The time stop hardly ever fires:** 4 of 303 OOS trades. The SMA7 exit gets there first.
- **Few trades run far enough for a target.** Only 6% of OOS trades reach +1R and 1% reach +1.5R. A target or partial mostly trims the few large winners.
- **A second slot adds few trades and halves the risk.** Trades rise from 20.6 to 25.0 a year, but each carries half the risk, and the extra ones were worse in this sample (average falls from +0.157R to +0.104R).
  After a loss, a trade that is still open plus a newly sized one can also risk more than the remaining buffer if both gap. The daily check counted such days for every multi-slot rule.
- **Capping risk at the USD still needed only slows the finish.** It can only make trades smaller.
- **A bigger buffer share barely helps a fresh account,** because the 2.2% cap decides the size until the buffer has shrunk.

## The sizing change in detail

- The flat 2.2% assumes a gapped stop costs 2.20R on every trade. Most trades cost less, so there is unused room under the 4.85% ceiling.
- It is also slightly wrong the other way. One EURCHF trade in 2014-2020 had a worst case of 2.275R, which puts the current rule at a **4.996%** day.
  That is under 5% but uses up the whole safety margin. The exact ceiling holds 4.85% on every trade.
- It beat the baseline in all 20 random orderings of same-day signals (average days 487 to 468, or 458 at 33%). This check was added after the first results and did not affect the rule.
- **Cost of a larger buffer share:** if every stop gaps, accounts that end too small to trade rise from 31% (baseline) to 32% at 25%, 52% at 33% and 61% at 40%.

So I recommend the exact ceiling at 25%, even though IS picked 40%. That is my judgement on dead buffers, not the output of the rule: 40% gains another 13 average days and roughly doubles the dead accounts under stress.

**Buffer share has a hard limit.** With one slot, a 1R gap costs about 2.2 times the risk, so any share above 1 / 2.2 = 45% can break the 10% limit. The app's 67% "recovery" rule is above it.
Starting from the app's default account ($10k, balance 9,110.65, +5% target):

| Rule | Pass | Too small to trade | Breach, all stops gap |
|---|---|---|---|
| Baseline, 25% | 10.5% | 64.8% | 0% |
| 45% of buffer | 32.5% | 51.5% | 0% |
| 67% of buffer | 34.5% | 60.8% | 82.3% |

45% gets nearly all of the benefit without the breach risk. These odds still assume the strong OOS edge.

## If the edge is weaker

OOS Monte Carlo with a constant cost taken from every trade:

| Edge | Baseline: pass P1 / funded | Exact 33%: pass P1 / funded | Too small to trade: baseline / exact 33% |
|---|---|---|---|
| Half of OOS | 66.8% / 44.4% | 69.6% / 49.4% | 0.4% / 2.2% |
| Zero | 39.4% / 16.9% | 43.5% / 20.4% | 2.1% / 8.5% |
| -0.05R | 22.3% / 6.9% | 26.9% / 9.3% | 5.0% / 15.1% |

More size raises pass odds even with no edge, because variance alone can reach the target. A faster pass is therefore not evidence of a better strategy.

## Limits

- **OOS is not blind.** C1 was chosen on the 10 core pairs through 2026, and round 3 had already tried similar time stops and SMA exits on all 20 live pairs. Only the 8 fresh pairs were never used for selection, and they are negative.
- **The OOS baseline is flattered by signal order.** All 303 OOS signals average +0.081R, while the ones the slot took average +0.157R. With random order the replay average rises from 422 to 487 days.
- **The replay holds little independent evidence:** 205 overlapping starts cover roughly three separate two-year windows.
- **IS is thin.** Ten of the 20 pairs only have data from 2020.
- **The 1R gap has not happened in this data.** The worst loss was 1.10 times the budgeted risk. The "fast" rule breaks the daily limit at 1.67 times. The stress test is a precaution, not a forecast.
- **Not modelled:** news spreads, intraday order beyond the stop-first assumption, and FTMO's minimum of 4 trading days. About 6% of baseline paths pass a phase with fewer than 4 entry days (16% for "fast").

## Suggested next steps (none applied)

1. Consider the exact per-trade ceiling at 25% of buffer in place of the flat 2.2%.
2. Lower the 67% recovery rule to 45%.
3. Decide deliberately whether the "fast" rule's gap risk is acceptable for a Challenge, where a breach costs only the fee. It does not meet the constraint set for this study.
4. Keep SMA9 as a candidate for new data only. It has now looked good twice on seen pairs and missed on fresh ones both times.

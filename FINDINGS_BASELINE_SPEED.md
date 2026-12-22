# Baseline and fast research engine

Strategy: C1 = `DEFAULT_PARAMS`, unmodified, reference engine. Rates are fractions (0.25 = 25 %) unless marked %.
Numbers are copied unrounded from `research/swarm-baseline.json`. A full second run reproduced every baseline result exactly.

## Summary

- **Live 20 has a small positive edge:** mean R 0.0684 over 517 trades, t = 2.12. Core 10 (t = 1.70) and Holdout 10 (t = 1.37) are below 2 on their own.
- **Fresh 8 does not confirm it:** mean R −0.0232, profit factor 0.92, t = −0.36.
- **Historical pass rates look better than the Monte Carlo:** Live 20 passes phase 1 within two years in 50 of 55 rolling starts, against 0.4878 in the Monte Carlo. With zero edge the Monte Carlo still gives 0.2942.
- **Stop slippage is the main weakness:** an extra 1R loss on every stop cuts the Live 20 overall phase 1 pass rate from 0.970 to 0.493 and raises dead buffers from 0 to 0.358.
- **The fast engine matches exactly:** 0 difference in 659322 compared trade numbers.
- **Speedup on a 100-config sweep:** 41.04× CPU time for metrics only and 19.14× with full output. When every config changes the indicator lengths: 13.99× and 10.01×.

## Trades

| Metric | Core 10 | Holdout 10 | Live 20 | Fresh 8 |
|---|---:|---:|---:|---:|
| N trades | 328 | 188 | 517 | 106 |
| Win rate, % | 60.97560975609756 | 64.36170212765957 | 62.0889748549323 | 62.264150943396224 |
| Mean R | 0.06896763731187569 | 0.07335442720945304 | 0.06840407344482433 | -0.023155771551477106 |
| SD of R | 0.7363586619144544 | 0.7317859139847449 | 0.734921878635003 | 0.6677159796179266 |
| t-stat | 1.6962617545713468 | 1.3744255163915438 | 2.1163430174507094 | -0.3570429146530441 |
| Profit factor | 1.2634055873119345 | 1.277934702065838 | 1.2589966838876776 | 0.920161752332862 |
| Sum R | 22.621385038295227 | 13.79063231537717 | 35.36490597097418 | -2.454511784456573 |
| Max drawdown, R | 11.153168884948748 | 12.845143409850508 | 21.14721553522765 | 11.776428300665833 |
| Trades / year | 24.479362484675114 | 15.444669365721996 | 38.41217453213995 | 16.906768558951967 |
| Annualized Sharpe (daily stream) | 0.39408637496601995 | 0.3523278502246533 | 0.45205985043799246 | -0.13682599101945964 |
| Annualized Sharpe (per trade) | 0.46339996857258975 | 0.3939413713667781 | 0.5768663879558885 | -0.14259286343764507 |
| First entry | 2013-06-04 | 2014-09-11 | 2013-06-04 | 2020-07-30 |
| Last exit | 2026-10-28 | 2026-11-13 | 2026-11-19 | 2026-11-06 |
| Data file | `bars.json` | `bars-holdout.json` | `bars-20live.json` | `bars-fresh.json` |
| First / last bar | 2012-11-15 / 2026-11-13 | 2012-10-30 / 2026-11-13 | 2012-10-30 / 2026-12-02 | 2020-01-29 / 2026-11-13 |

Live 20 is Core 10 plus Holdout 10 from a separate, slightly later data file, so it is not independent evidence.
The daily Sharpe books closed R on the exit day, with zero on other trading days. The per-trade Sharpe is mean/SD × √(trades per year).

## Rolling-start FTMO challenge, live rules

One new $10,000 challenge on the 1st of each month: +10 % phase 1, +5 % phase 2, 10 % total loss, 5 % daily loss, one open position, lowest-cost signal first.

| Metric | Core 10 | Holdout 10 | Live 20 | Fresh 8 |
|---|---:|---:|---:|---:|
| Monthly starts | 150 | 66 | 67 | 66 |
| First / last start | 2013-06-01 / 2025-11-01 | 2020-06-01 / 2025-11-01 | 2020-06-01 / 2025-12-01 | 2020-06-01 / 2025-11-01 |
| Phase 1 pass rate, overall | 0.9466666666666667 | 0.7272727272727273 | 0.9701492537313433 | 0.25757575757575757 |
| Phase 1 still open at data end | 0.05333333333333334 | 0.2727272727272727 | 0.029850746268656716 | 0.7424242424242424 |
| Phase 1 pass within 1y (hits/starts) | 0.11333333333333333 (17/150) | 0.21212121212121213 (14/66) | 0.582089552238806 (39/67) | 0 (0/66) |
| Phase 1 pass within 2y (hits/starts) | 0.2608695652173913 (36/138) | 0.4444444444444444 (24/54) | 0.9090909090909091 (50/55) | 0.037037037037037035 (2/54) |
| Phase 1 pass within 3y (hits/starts) | 0.4603174603174603 (58/126) | 0.6666666666666666 (28/42) | 1 (43/43) | 0 (0/42) |
| Median calendar days to pass | 978 | 529 | 317 | 653 |
| Mean calendar days to pass | 1203.894366197183 | 602.2083333333334 | 402.7846153846154 | 648 |
| Median trades to pass | 40 | 21 | 16 | 16 |
| Mean trades to pass | 44.09154929577465 | 24.083333333333332 | 21.70769230769231 | 16.823529411764707 |
| Breach rate, daily loss | 0 | 0 | 0 | 0 |
| Breach rate, total loss | 0 | 0 | 0 | 0 |
| Dead-buffer rate | 0 | 0 | 0 | 0 |
| Funded (phase 1 + 2), overall | 0.7533333333333333 | 0.21212121212121213 | 0.7761194029850746 | 0 |
| Funded within 1y (hits/starts) | 0.006666666666666667 (1/150) | 0 (0/66) | 0.11940298507462686 (8/67) | 0 (0/66) |
| Funded within 2y (hits/starts) | 0.06521739130434782 (9/138) | 0.07407407407407407 (4/54) | 0.6363636363636364 (35/55) | 0 (0/54) |
| Funded within 3y (hits/starts) | 0.15873015873015872 (20/126) | 0.16666666666666666 (7/42) | 0.9302325581395349 (40/43) | 0 (0/42) |
| Breach rate, phases 1 + 2 | 0 | 0 | 0 | 0 |
| Max daily DD, % of account | 2.355526301922273 | 2.3513432041139457 | 2.3513432041139457 | 2.3509289212977817 |
| Max total DD from peak, % of account | 13.225443757085014 | 10.972855210995368 | 13.416498477659497 | 12.352760508264272 |
| Worst day: date | 2025-12-10 | 2024-06-28 | 2024-06-28 | 2021-04-20 |
| Worst day: trade | NZDUSD short, stop, model R -1.0850328266954736 | AUDNZD short, stop, model R -1.113437028043153 | AUDNZD short, stop, model R -1.113437028043153 | CADCHF long, stop, model R -1.0733876482043174 |

- Overall rates count recent starts that have not finished as not passed. The 1, 2 and 3-year rates include only starts with that much data after them, so their denominators differ and the rate can fall as the horizon grows.
- Days and trades to pass cover passed attempts only. The median is the upper median.
- Total drawdown is measured from the peak closing equity, while FTMO's 10 % limit is measured from the initial balance. That is why it can exceed 10 % without a breach.
- Monthly starts overlap heavily. They are not independent samples.
- "Dead buffer" means the remaining loss room is too small for the minimum lot.

## Gap stress: every stop loses an extra 1R

| Metric | Core 10 | Holdout 10 | Live 20 | Fresh 8 |
|---|---:|---:|---:|---:|
| Monthly starts | 150 | 66 | 67 | 66 |
| First / last start | 2013-06-01 / 2025-11-01 | 2020-06-01 / 2025-11-01 | 2020-06-01 / 2025-12-01 | 2020-06-01 / 2025-11-01 |
| Phase 1 pass rate, overall | 0.13333333333333333 | 0.21212121212121213 | 0.4925373134328358 | 0.10606060606060606 |
| Phase 1 still open at data end | 0.06666666666666667 | 0.10606060606060606 | 0.14925373134328357 | 0.2727272727272727 |
| Phase 1 pass within 1y (hits/starts) | 0.07333333333333333 (11/150) | 0.12121212121212122 (8/66) | 0.29850746268656714 (20/67) | 0 (0/66) |
| Phase 1 pass within 2y (hits/starts) | 0.08695652173913043 (12/138) | 0.12962962962962962 (7/54) | 0.509090909090909 (28/55) | 0.018518518518518517 (1/54) |
| Phase 1 pass within 3y (hits/starts) | 0.07936507936507936 (10/126) | 0.11904761904761904 (5/42) | 0.6046511627906976 (26/43) | 0 (0/42) |
| Median calendar days to pass | 365 | 323 | 310 | 689 |
| Mean calendar days to pass | 401.5 | 367.35714285714283 | 374.24242424242425 | 684.2857142857143 |
| Median trades to pass | 15 | 11 | 16 | 16 |
| Mean trades to pass | 13.95 | 13.071428571428571 | 18.060606060606062 | 16.428571428571427 |
| Breach rate, daily loss | 0 | 0 | 0 | 0 |
| Breach rate, total loss | 0 | 0 | 0 | 0 |
| Dead-buffer rate | 0.8 | 0.6818181818181818 | 0.3582089552238806 | 0.6212121212121212 |
| Funded (phase 1 + 2), overall | 0.03333333333333333 | 0 | 0.11940298507462686 | 0 |
| Funded within 1y (hits/starts) | 0.006666666666666667 (1/150) | 0 (0/66) | 0 (0/67) | 0 (0/66) |
| Funded within 2y (hits/starts) | 0.036231884057971016 (5/138) | 0 (0/54) | 0.14545454545454545 (8/55) | 0 (0/54) |
| Funded within 3y (hits/starts) | 0.015873015873015872 (2/126) | 0 (0/42) | 0.13953488372093023 (6/43) | 0 (0/42) |
| Breach rate, phases 1 + 2 | 0 | 0 | 0 | 0 |
| Max daily DD, % of account | 4.526452603844555 | 4.465875783005449 | 4.463131428227862 | 4.541124537234555 |
| Max total DD from peak, % of account | 18.85083541542792 | 19.220004325465506 | 17.606691827283083 | 14.898587753017818 |
| Worst day: date | 2025-12-10 | 2023-12-08 | 2024-06-28 | 2021-04-20 |
| Worst day: trade | NZDUSD short, stop, model R -1.0850328266954736 | EURCAD long, stop, model R -1.035422633266917 | AUDNZD short, stop, model R -1.113437028043153 | CADCHF long, stop, model R -1.0733876482043174 |

The worst simulated day is 4.541124537234555 % (Fresh 8), against the 5 % daily limit. No attempt breaches a limit; they end with a dead buffer instead.
This tests a fixed 1R of slippage and does not bound a larger gap.

## Monte Carlo

5,000 paths, block length 8, seed 20261113, $10,000 start, phase 1 only. The pool holds the trades one open slot can take, shifted to the mean R of all trades.

| Metric | Core 10 | Holdout 10 | Live 20 | Fresh 8 |
|---|---:|---:|---:|---:|
| Pool size (one-slot trades) | 186 | 119 | 235 | 62 |
| Trades / year | 14 | 16.2 | 21 | 9.6 |
| 1y: P(pass) | 0.11 | 0.1792 | 0.2564 | 0.0586 |
| 1y: P(dead) | 0 | 0 | 0.0004 | 0 |
| 1y: P(open) | 0.89 | 0.8208 | 0.7432 | 0.9414 |
| 1y: median trades to pass | 11 | 12 | 15 | 8 |
| 1y: median years to pass | 0.7857142857142857 | 0.7407407407407408 | 0.7142857142857143 | 0.8333333333333334 |
| 1y: mean final balance, USD | 10194.575640430141 | 10230.838719549694 | 10266.234703343081 | 9967.623853183046 |
| 2y: P(pass) | 0.3692 | 0.4022 | 0.4878 | 0.1414 |
| 2y: P(dead) | 0.0052 | 0.0006 | 0.0114 | 0.0002 |
| 2y: P(open) | 0.6256 | 0.5972 | 0.5008 | 0.8584 |
| 2y: median trades to pass | 18 | 18 | 21 | 13 |
| 2y: median years to pass | 1.2857142857142858 | 1.1111111111111112 | 1 | 1.3541666666666667 |
| 2y: mean final balance, USD | 10335.309562895924 | 10383.642910820536 | 10412.238025825489 | 9952.530920205696 |
| 3y: P(pass) | 0.4966 | 0.536 | 0.6 | 0.2082 |
| 3y: P(dead) | 0.0164 | 0.0068 | 0.0332 | 0.0072 |
| 3y: P(open) | 0.487 | 0.4572 | 0.3668 | 0.7846 |
| 3y: median trades to pass | 21 | 22 | 24 | 15 |
| 3y: median years to pass | 1.5 | 1.3580246913580247 | 1.1428571428571428 | 1.5625 |
| 3y: mean final balance, USD | 10421.870260861246 | 10477.246846252448 | 10506.43024908456 | 9932.82778348407 |
| SE of mean R | 0.04065860538682259 | 0.05337097306083191 | 0.032321827265611267 | 0.06485430910729233 |
| 2y P(pass), zero edge | 0.1994 | 0.2244 | 0.2942 | 0.1638 |
| 2y P(pass), edge −1 SE | 0.2688 | 0.2724 | 0.3932 | 0.0792 |
| 2y P(pass), edge +1 SE | 0.4756 | 0.5544 | 0.5892 | 0.2092 |
| 2y P(pass), balance and target in config.ts | 0 | 0.0008 | 0.0046 | 0 |
| 2y P(dead), same | 0.3592 | 0.345 | 0.501 | 0.3734 |
| 2y P(open), same | 0.6408 | 0.6542 | 0.4944 | 0.6266 |

The `config.ts` rows use the balance and target of `DEFAULT_ACCOUNT` instead of a fresh $10,000 phase 1 account.

## Without the cost-priority tie-break

Same rolling starts, but same-day signals are taken in symbol order.

| Metric | Core 10 | Holdout 10 | Live 20 | Fresh 8 |
|---|---:|---:|---:|---:|
| Monthly starts | 150 | 66 | 67 | 66 |
| First / last start | 2013-06-01 / 2025-11-01 | 2020-06-01 / 2025-11-01 | 2020-06-01 / 2025-12-01 | 2020-06-01 / 2025-11-01 |
| Phase 1 pass rate, overall | 0.9666666666666667 | 0.45454545454545453 | 0.9104477611940298 | 0.25757575757575757 |
| Phase 1 still open at data end | 0.03333333333333333 | 0.5 | 0.08955223880597014 | 0.7424242424242424 |
| Phase 1 pass within 1y (hits/starts) | 0.10666666666666667 (16/150) | 0.21212121212121213 (14/66) | 0.4925373134328358 (33/67) | 0 (0/66) |
| Phase 1 pass within 2y (hits/starts) | 0.2391304347826087 (33/138) | 0.37037037037037035 (20/54) | 0.7818181818181819 (43/55) | 0.037037037037037035 (2/54) |
| Phase 1 pass within 3y (hits/starts) | 0.42063492063492064 (53/126) | 0.38095238095238093 (16/42) | 0.8837209302325582 (38/43) | 0 (0/42) |
| Median calendar days to pass | 1028 | 384 | 337 | 653 |
| Mean calendar days to pass | 1193.9172413793103 | 393.93333333333334 | 466.4918032786885 | 648 |
| Median trades to pass | 40 | 12 | 19 | 16 |
| Mean trades to pass | 43.43448275862069 | 14.3 | 25.81967213114754 | 16.823529411764707 |
| Breach rate, daily loss | 0 | 0 | 0 | 0 |
| Breach rate, total loss | 0 | 0 | 0 | 0 |
| Dead-buffer rate | 0 | 0.045454545454545456 | 0 | 0 |
| Funded (phase 1 + 2), overall | 0.8533333333333334 | 0.07575757575757576 | 0.7014925373134329 | 0 |
| Funded within 1y (hits/starts) | 0.006666666666666667 (1/150) | 0 (0/66) | 0.07462686567164178 (5/67) | 0 (0/66) |
| Funded within 2y (hits/starts) | 0.06521739130434782 (9/138) | 0.09259259259259259 (5/54) | 0.34545454545454546 (19/55) | 0 (0/54) |
| Funded within 3y (hits/starts) | 0.12698412698412698 (16/126) | 0.11904761904761904 (5/42) | 0.4418604651162791 (19/43) | 0 (0/42) |
| Breach rate, phases 1 + 2 | 0 | 0 | 0 | 0 |
| Max daily DD, % of account | 2.355526301922273 | 2.3513432041139457 | 2.3513432041139457 | 2.3509289212977817 |
| Max total DD from peak, % of account | 13.072618028332254 | 16.01193595359304 | 13.455524533928855 | 12.352760508264272 |
| Worst day: date | 2025-12-10 | 2024-06-28 | 2024-06-28 | 2021-04-20 |
| Worst day: trade | NZDUSD short, stop, model R -1.0850328266954736 | AUDNZD short, stop, model R -1.113437028043153 | AUDNZD short, stop, model R -1.113437028043153 | CADCHF long, stop, model R -1.0733876482043174 |

## Fast engine: parity

Compared on real data for all 20 `LIVE_SYMBOLS` with `deepStrictEqual` (no tolerance). Largest absolute difference: **0**.

| Symbol | Trades | Identical |
|---|---:|---|
| EURUSD | 27 | yes |
| GBPUSD | 37 | yes |
| USDJPY | 46 | yes |
| AUDUSD | 31 | yes |
| USDCAD | 28 | yes |
| USDCHF | 33 | yes |
| NZDUSD | 10 | yes |
| EURJPY | 40 | yes |
| GBPJPY | 44 | yes |
| EURGBP | 32 | yes |
| EURCHF | 28 | yes |
| EURAUD | 10 | yes |
| EURCAD | 17 | yes |
| GBPCHF | 20 | yes |
| GBPAUD | 10 | yes |
| AUDNZD | 17 | yes |
| AUDJPY | 28 | yes |
| CADJPY | 24 | yes |
| CHFJPY | 19 | yes |
| NZDJPY | 16 | yes |

Total with default parameters: 517 trades. In addition:

- Rule sweep: 2020 engine runs, 61867 trades, identical.
- Length sweep: 2020 engine runs, 48020 trades, identical.
- In each timed sweep: 100 portfolio runs, 6700 rolling starts and 100 Monte Carlo runs, identical.

## Fast engine: speed

Apple M1 Pro, 8 cores, Node v24.22.3, single thread. Work per config: 20 pairs · 1 continuous portfolio · 67 rolling starts · 5000 Monte Carlo paths × 42 trades.
Each sweep has one reference run and three fast runs (medians shown), and the fast runs include preparation from an empty cache.

**Use the CPU ratio.** The machine was busy with other programs. In the rule sweep the reference took 41293.99 ms of wall time for 25558.57 ms of CPU time, so the 70.07× wall ratio is inflated.

### Rule sweep: 100 configs of `zIn`, `stopAtr`, `exitLen`

| | Reference | Fast, full output | Fast, metrics only | Speedup full | Speedup metrics |
|---|---:|---:|---:|---:|---:|
| **Total, CPU ms** | 25558.57 | 1335.1 | 622.72 | **19.14×** | **41.04×** |
| Total, wall ms | 41293.99 | 1223.97 | 589.35 | 33.74× | 70.07× |
| engine, CPU ms | 1457.59 | 60.44 | 55.1 | 24.12× | 26.45× |
| portfolio, CPU ms | 866.71 | 79.44 | 28.74 | 10.91× | 30.16× |
| rolling, CPU ms | 21688.07 | 166.22 | 162.7 | 130.48× | 133.3× |
| monteCarlo, CPU ms | 1544.49 | 922.7 | 288.49 | 1.67× | 5.35× |

Wall ms of every run: reference [41293.99], full [2113.12, 1223.97, 1207.48], metrics [1980.15, 583.12, 589.35]. Load average before/after: [35.72, 33.25].

### Length sweep: 100 configs that each change the indicator lengths

| | Reference | Fast, full output | Fast, metrics only | Speedup full | Speedup metrics |
|---|---:|---:|---:|---:|---:|
| **Total, CPU ms** | 25382.41 | 2534.68 | 1814.11 | **10.01×** | **13.99×** |
| Total, wall ms | 25833.38 | 2211.11 | 1570.02 | 11.68× | 16.45× |
| engine, CPU ms | 1523.32 | 1244.03 | 1256.8 | 1.22× | 1.21× |
| portfolio, CPU ms | 852.61 | 49.2 | 30.34 | 17.33× | 28.1× |
| rolling, CPU ms | 21441.83 | 235.81 | 160.21 | 90.93× | 133.84× |
| monteCarlo, CPU ms | 1563.02 | 963.65 | 295.81 | 1.62× | 5.28× |

Wall ms of every run: reference [25833.38], full [2471.1, 2211.11, 2164.71], metrics [1591.44, 1542.04, 1570.02]. Load average before/after: [34.91, 33.67].

### One evaluation of the 20 pairs, engine only

CPU ms per evaluation, mean of 100 after 20 warm-up runs. Load average 32.25.

| | CPU ms | Speedup |
|---|---:|---:|
| `runEngine` | 13.622 | 1× |
| Fast, cold (prepares everything) | 22.136 | 0.62× |
| `fastRunEngine`, warm | 2.938 | 4.64× |
| `fastTrades`, warm | 0.27 | 50.45× |

The fast engine is **slower** for a single cold run. It pays off when the same bars are evaluated repeatedly.
Sweep strategy results are deliberately not reported: choosing a winner from them would be an unregistered parameter search.

## Reproduce

```
npx tsx scripts/swarm/baseline-eval.ts
npx tsx scripts/swarm/bench-fast-engine.ts parity   # then rules, lengths, pairs, one at a time
npm test
```

Full test suite: 246 passed, 0 failed.

SHA-256 of the data files (not in the repo):

- Core 10: `9d8a0cfafaa42111445df2f977c04e0caddfa87c4c0defee08d71c7f716b5354`
- Holdout 10: `d61cf87d955c1110c11d091c3c3ad64ed8734dda0a15f58a26ee401dca7dc0a2`
- Live 20: `8ff4fa14594d977bd15c1a4443c063023066b7d08d92cba192d83c751bdd4e68`
- Fresh 8: `dd251aa24f6e6041dcdc6d713e8ccf1e1a01d5fd614bb109d01c47d8ed31edbb`

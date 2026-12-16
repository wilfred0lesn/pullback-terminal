# Port notes: Pine v2.5-13zsk to MQL5

Source of truth for the signal is `src/lib/quant/engine.ts` (C1). The Pine v6 scripts generated 2026-12-08 are the draft the EA was ported from. Where this file and `engine.ts` disagree, `engine.ts` wins. The parameters are the sealed C1 set: TSMOM 20/60/120, regime threshold 0.3, pullback z 1.5 against the trend, stop 2×ATR(20), exit when the close is through SMA7, time stop 10 bars, one open trade. Rounds 1–5 found no proven edge.

`mt5/Engine.mqh` is the same state machine as `runEngine`. The files live together in `mt5/` and are copied as one folder into `MQL5/Experts/FTMO-QS/`.

## What changed after the audit

- **SIGNAL_ONLY** is still the default. `SendMarket`, `CloseTicket` and `EnsureStop` each refuse before `Buy`, `Sell`, `PositionClose` or `PositionModify`. Callers still check the mode as well.
- **Daily bars** are built from H1. The cut is 17:00 America/New_York, using US daylight-saving rules, not the broker's D1 session. H1 opens are read as FTMO server time (GMT+2, or GMT+3 in EU daylight time), so a week where the US and Europe change clocks on different Sundays does not move the cut. The 17:00–18:00 New York hour contributes only its open and close, matching `aggregateDays` in `src/lib/data/aggregate.ts`.
- **The decision** runs on the first tick at or after 18:00 New York, on the bar that closed at 17:00. Entries, exits, modifies and the loss-guard flatten are all refused from 17:00 to 18:00. The flatten is not an exception: a market close in that hour pays the spread spike. If equity crosses the floor during the hour, the breach can already be on the account before the EA is allowed to close.
- **Fills are later than `engine.ts`.** The TypeScript engine fills an entry or a mean/time exit at the next day's open, which is 17:00 New York. This EA sends that order after 18:00 New York on purpose. The signal, the stop anchor and the exit test still use the 17:00 bar.
- **Isolated bad ticks** are not filtered. `src/lib/data/clean.ts` does that across the whole basket before `engine.ts` sees the bars. The EA does not, because that filter is not part of `runEngine`.
- The MQL5 in this tree was checked against `engine.ts` line by line. Whether MetaEditor compiled it is recorded in the pull request, not assumed here.

## What was ambiguous, and what the EA does

**1. Which sizing formula.** The strategy file has two. The order path (`strategy.entry`) uses

`min(67% of cushion, 3% of account, remaining daily-loss room, stress heat)`

and then a 10× notional cap. The alert and the scanner dashboard omit the daily-loss room and the leverage cap. The EA follows the order path, because that is the one that places a trade. With nothing else open, the numbers match that path. Open risk is also subtracted from the cushion and the daily room, which the Pine entry path never has to do because it only runs when it is flat. With max open = 1 and a flat account, that subtraction is zero.

**2. Sizing balance.** Pine cannot see the FTMO account, so the script asks for a typed balance. The EA uses the live balance. Set **Sizing balance** if you want the typed-in behaviour. No account balance is stored in this repo.

**3. Lots after a gap.** The Pine backtest sizes off the signal bar and does not resize when the next open is farther from the stop, so the real dollar risk can exceed the cap. The terminal's ticket code (`derive.ts` in the spec) does the opposite: distance is `max(planned, actual)`, and lots only shrink. **Shrink lots on a gap** defaults to true. Set it false to copy the backtest.

**4. "Close crosses SMA7".** The comment says *krydser* (crosses). The code is not `ta.crossover`. A long exits when `close > SMA7`, a short when `close < SMA7`, even if the close was already on that side. A bar that is both a mean exit and a time stop is labelled mean, matching `meanX ? "Mean" : "Tid"`.

**5. Same-bar priority.** On a bar where the position is open, the stop is tested against the high/low before the close is tested against the SMA. A stop-out does not set the "already exited" flag, so a new signal on that same close is allowed. A mean exit or a time stop does set it, so there is no new signal on that bar. The next bar may signal.

**6. Time stop.** `bar_index - fill >= 10`, and `fill` is the entry bar (the bar after the signal). The exit signal is the close of entry bar + 10. The order goes out at the next open. Counted from the entry open, that is the open of the 11th daily bar, if nothing else has closed the trade.

**7. Stop anchor.** The stop is `signal close ± stopAtr × ATR` of the signal bar. It is not moved to the fill, and it is not trailed. It is sent with the market order. If the broker rejects a naked order, or accepts it and the stop is missing, the EA closes the position. That close is still an order: SIGNAL_ONLY does not send it, and neither does the rollover hour.

**8. Order type.** Market on the first tick after 18:00 New York, using the bar that closed at 17:00. Not a limit at the z trigger, and not an order during the rollover hour. The "buy if next close is below X" figure in the Pine dashboard is display only.

**9. Several pairs on the same day.** The Pine scanner does not choose. It alerts every pair and the text says max one open, and one per currency per direction. The truncated terminal source says the lowest round-trip cost in R is taken first. The EA ranks by `2 × costPips × pip / stopDistance`, using the scanner's per-pair cost table, and breaks ties by the order of the symbol list. A signal that cannot fund the minimum lot is skipped and the next one is considered. The virtual engine on a pair you skip still marks that pair as in a trade, so it will not signal the same pullback again the next day. That is what `f_engine` does.

**10. Currency rule.** Long EURUSD is long EUR and short USD. Another trade may not also be long EUR, and may not also be short USD. The opposite USD direction does not conflict. Every open position on the account counts, not only this EA's. Only positions with this magic number are closed or exited by the EA.

**11. Pass target.** The strategy places a limit where this trade's profit would reach the verification target plus $5, and it also closes when equity crosses that level. The EA sends the limit once, measured from the expected fill (ask for a buy, bid for a sell), and the equity check does the rest. Pine recomputes the limit every bar. Doing that here would be a modify request every day for a level that barely moves. Set the target percent to 0 on a funded account (the spec's funded accounts have no target).

**12. The rolling challenge simulator** (pass, fail, reset, "one challenge" halt) is not ported. The account is the real one. Hitting the target closes our positions and blocks new entries until you reload the EA or turn **Close on pass** off.

**13. Daily-loss clock.** FTMO resets at midnight Europe/Prague. On the FTMO server (GMT+2/+3, EU daylight saving) that is 01:00 server time. The Pine simulator changes its day from the daily bar's Prague calendar date, which is the bar open, about 23:00 Prague. The EA uses midnight Prague, computed with the EU rule (last Sunday of March 01:00 UTC through last Sunday of October 01:00 UTC). The Python test checks that function against `Europe/Prague`.

The floor is **day-start balance minus 5% of the initial account**, not 5% of today's equity. That matches the simulator, where `dayStart` is the realized balance. Max loss is 10% of the initial account size input, not of the current balance, and it does not trail. The $15 safety margin sits on top of both floors. New trades stop, and with the default **Flatten before breach** the EA closes its own positions, while equity is still that margin above the floor. Flattening positions this EA did not open is a separate input and defaults off.

If the terminal's deal history cannot reconstruct the midnight balance, new entries stay blocked until it can. **Day-start balance** overrides that for the current Prague day only.

**14. The guard cannot see the future low of the bar.** Pine fails a challenge on the worst intrabar equity. The EA sees the latest equity, plus the broker stop. A gap between timer ticks can still cross the floor.

## Where an MT5 fill will not match a Pine fill

These are properties of the platforms, not of an unread line in the script.

- **Entry price.** Pine fills the next bar's open (on OANDA data that open is a bid) and charges a cash commission. MT5 buys at the ask and sells at the bid, then charges the broker's commission.
- **Stop fill.** Pine, for a long, fills at `min(open, stop) − slippage`. MT5 triggers the stop on the bid and fills at the broker's price, which on a gap is through the stop. The scanner's extra stop-slippage pips are a backtest cost. They do not change the signal, and the EA does not add them on top of the broker.
- **Stop that the daily bar touched but the position is still open.** The EA closes at market after 18:00 New York. Leaving it would also disable the mean exit, because the virtual trade has already ended. The daily low and the bid are not the same series, so this can close a trade the bid never traded.
- **Price already through the stop at the send.** The EA skips the entry. Pine fills at the next open and stops out on that bar.
- **Tick size.** The stop and the target are rounded to the broker tick. That is at most half a tick.
- **Swap.** The scanner charges a fixed number of pips per night and triples Wednesday, from the New York close's weekday. MT5 charges the broker's swap on the broker's triple-swap day. Swap does not change the signal in either place.
- **Currency value of a price move.** Pine uses `request.currency_rate` at the bar. The EA uses `OrderCalcProfit` at send time. On a cross the two can differ by the move in the quote currency since the signal close.
- **Rollover hour and bad ticks.** Days are built from H1 and the 17:00–18:00 New York wick is clipped to the body, as in the terminal. Isolated spikes are still not filtered (see above), so one bad hourly wick can still move ATR, z and the regime.
- **Daylight saving.** H1 opens are converted with the FTMO GMT+2/+3 rule and then cut at 17:00 New York. The cut does not follow server midnight in the weeks when the US and Europe disagree (early/mid March, and the last week of October).
- **History length.** Replaying 8,000 New York days (the default) is the whole state. A shorter window can still be "in" a trade the terminal has already closed, or the reverse, for about the length of one trade (the time stop is 10 bars). After the next flat bar they agree again.
- **Late start.** If 18:00 New York is already more than **Max entry delay** minutes ago (default 120) when the EA notices the closed day, the entry is logged and not sent. Exits are still sent. A restart stores the last processed day, so the same entry is not sent twice.
- **Path the EA skips.** If the portfolio rule skips a pair, that pair's engine still enters virtually. It will not fire again until that virtual trade ends. Turning the EA off for a day has the same shape: the replay catches up, and a signal whose fill bar has already passed is not chased.

## What was deliberately left out

- The pass/fail challenge counter and the "start a new challenge" reset.
- The dashboard graphics. The chart has a four-line status and, in CONFIRM, two buttons. The journal has one line per pair per day.
- Martingale, grids, news filters, and anything that trades more than once per New York day other than the guard flatten, which itself waits out 17:00–18:00 New York.

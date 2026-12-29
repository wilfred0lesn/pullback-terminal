# The design of Pullback Terminal

A dark command console for one trader. It is calm when nothing is wrong and impossible to misread when something is.
One idea carries it: **the account is an aircraft, and the loss floor is the ground.** Height is money. The widgets draw it; on Overview, Accounts and in the menu bar the open trade is shown on a candle chart instead.

The look belongs to a family of serious operations software: near-black surfaces, thin lines, small tracked labels, precise numbers.
Matte black, machined edges, cold white: an instrument, not a shop front. It is our own design. Never copy another company's logo, brand, names or page layouts.

## The rules
1. **Answer first.** The screens about the account start with one word (the verdict) and one sentence. Every other screen starts with a strip of key numbers.
2. **Panels hold data, never decoration.** A panel is a flat surface with a hairline and a title. No shadows, gradients, glow or textures.
3. **Colour means something.** See the table. If a colour has no meaning in a place, use bone or steel. What is chosen, active or pressable is shown with light and dark, never with a colour.
4. **Numbers are monospaced.** Prices, amounts, percentages, R, times and readings. Words are not.
5. **Every mark is data.** If a line, dot or tick does not encode a value, delete it. The terrain is the only scenery, and its summit is the exact floor.
6. **Say what is not known.** Old, missing or uncertain numbers are shown as that. A range belongs to its number, not to a footnote.

## Surfaces and ink (`Theme.swift`, `QS`)
| Name | Value | Use |
|---|---|---|
| `bg` | `030405` | the canvas |
| `base` | `06080B` | input fields and choices, sunk into a panel |
| `panel` | `0A0C10` | panels |
| `raised` | `141820` | the chosen item, a row under the pointer |
| `rule`, `edge` | white 8 %, 15 % | hairlines, the edge of a button |
| `bone` | `F0F3F7` | cold tungsten white: primary text, the active choice, the main button, counts on tabs |
| `dim` | `7C8594` | steel: names, units, secondary text, inactive icons, the track of a switch |
| `faint` | `525B68` | ticks not reached yet. Too dark for text |

| Colour | Value | Means |
|---|---|---|
| `up` | `2BB884` | positive, on, online, passed |
| `down` | `D94B57` | a loss, a fall, a stop, a loss limit (the line itself, and when it is reached) |
| `amber` | `C89232` | look here: uncertain, old, failed, few data, or something waiting for you. Never on a button, tab or choice |
| `ice` | `6B93B8` | the words Sell and Sold |

There is no orange and no accent colour. On a calm day the only colours on screen are results, the limit lines and the small dots that say a link is up.
Green and red never stand alone: the sign, the word or the direction says the same.
Charts use `series` in order (`E4E9F0`, `6B93B8`, `8A94A6`), at most three. All have at least 6:1 contrast on a panel. The second and third are equally light, so the third is always dashed, in the chart and in the legend. Bars above and below zero use `gain` and `loss`, the same values as `up` and `down`. A threshold that is not a loss limit is a dashed steel line.
A heat map is blue (`series[1]`) above zero and `loss` below, stronger further away, always with its scale. Blue and red stay apart for colour-blind eyes; green and red do not.
Candles are bone when the day closed up and steel when it closed down. Direction there is a shape, not good or bad news.

Corners are 4 on controls and tags and 6 on panels. Never rounder. The space between panels is 12, inside them 14.

## Four voices
- `qsVoice`: SF Pro Expanded Black. The verdict, pair names and a stock's symbol. Nothing else.
- `qsLabel`: small capitals with open tracking. Panel titles, column heads, names of key numbers, sidebar groups.
- `qsMono`: SF Mono. All numbers and readings.
- `qsText`: SF Pro. Sentences and names.

All four follow the user's text size.

## Parts (`Console.swift`, `Parts.swift`)
- **`KPIStrip`**: four to six numbers at the top of a screen. Name, value, one short detail. One row on a Mac, two columns on a phone.
- **`Panel`**: title on the left, source, count or a choice on the right.
- **`Telemetry`**: name on the left, reading on the right, a hairline between rows.
- **`Pip`**: a six-point dot. Solid when the state is known. It pulses only while something is loading, and never with Reduce Motion.
- **`Choice`**: a few words in one frame. The chosen one is raised with a white line under it.
- **`ChangeBadge`, `Tag`**: a signed percentage; a short descriptive mark. Tags describe, they are never signals.
- **`Feed`**: loading, failed, old or present data. A failed refresh keeps the old numbers and says how old they are.
- **`GoStyle`, `EdgeStyle`**: the one main action, white with black text; every other button, dark with a thin edge.
- **`Columns`**: panels side by side are equally tall. On a narrow screen they stack.
- **`ShareBar`**: parts of a whole as one bar, with every share written under it.
- **`AccountChart`**: balance after each closed trade against target (green) and floor (red), and the drawdown under it on the same days. Used in Lab and Time Machine.
- **`TimeChart`**: one line, a light wash, hairline grid, values on the right, a crosshair, and a readout above that follows it. Never two scales in one chart.

Liquid Glass exists only in the system's own bars: tab bar, its accessory, toolbar and sidebar. Never over data.

## Navigation
One place for everything, never two menus on top of each other. Nothing opens as a web page inside the app.
- **Mac and iPad sidebar:** Trading (Overview, Signals, Accounts, Lot Calculator), Markets (Stocks, Crypto, News), Research (My Edge, Lab, Simulators), System (Token Usage, Settings). ⌘1 to ⌘9 follow that order. The top shows the mark and the connection.
- **iPhone tabs:** Overview, Signals, Markets, Research, Accounts. A tab with more screens has one segmented control in the system bar. Settings is the gear, top right. Everything is one or two taps away.

## The chart
Daily candles of the trade that is open now, in light and dark only. Overview, Accounts and the menu bar panel use the same one.
- What it shows, in order: the selected account's open trade, a signal that account can take, a trade on another account (with its name), otherwise a pair. The menu picks any of them or any pair. When a picked trade closes, the next one takes its place.
- Candles are bone when the day closed up and steel when it closed down. The day in progress is hollow. No green or red here: the profit above the chart is the only number with a colour.
- Entry and Stop are solid lines with bone labels, Exit is dashed, Now is dotted. If two labels are close, move the label and keep the line true. The area between entry and stop is lightly filled: that is what the trade can cost.
- Solid thin line: the average the model exits on. Dashed: the 10-day average. Under the chart: how far the close was from the average (depth, in ATR). Bars that reach the signal limit are bone.
- Pointing at a day gives a dotted cross with date and price, and the numbers of that day above the chart.
- Every price comes from the server. A missing level is left out, never calculated. Old numbers: the last label says "Old" in amber. If new candles cannot be loaded, the old ones stay with the time they were loaded.

## The figure (widgets)
- Linear money scale. Target at the top, floor at the summit, the day limit as a red dashed line, now = the aircraft. Labels on the right, never overlapping; if two values are close, move the label and keep the line true.
- The drop line from the aircraft to the day limit carries the most important number: room today.
- The terrain is seeded by the account id, so every account has its own landscape. Drawn once, cached as an image.
- Funded account without target: no target line, and the text describes staying above the floor. Missing section: leave that part out and print the server's message in its place. Never draw a guessed value.
- Below the day limit or the floor: the aircraft is red and drawn where it is.
- Old data: the aircraft becomes an outline, and the verdict is "Check".

## The verdict
One word, taken from the same logic as the to-do list: Stop (the daily limit or the floor is reached), Close, Sell, Buy, Hold (trades open, nothing to do), Wait (no trades, nothing to do), Check (data or MT5 needs a look).
One sentence says exactly what and why. The word is white. Only Stop is red, Sell is steel blue, and Check and Close are amber.
More actions follow as plain sentences, most urgent first.
Anything that needs action counts for every account and names it. With nothing to do, the sentence is about the selected account and mentions open trades on the others; those trades are shown too.

## The lights
A runway of lights shows the trading day. Passed lights are dim, the remaining ones are lit, and the threshold is the close. They turn amber in the last hour. One light goes out at a time.

## The tape
Each trade is a tape with ticks at 0.1R, the same scale for every trade, stop at the left in red. The aircraft mark is the price now; signals show an open mark at entry and a tick at the expected exit.
Labels are the real prices. The distance to the stop is written in words.

## Screens
- **Overview:** verdict, key numbers, figure, trades and signals, session, MT5 link, data link.
- **Signals:** verdict for the signals (Take, Skip, None, or Stop when a loss limit is reached), then one panel per signal. Lots is the largest number because it is what the user types into MT5.
- **Accounts:** key numbers, the figure, and every number behind it as telemetry: capital, risk, loss limits. Server caveats in full below.
- **Lot Calculator:** the answer is the headline, live while typing. Loss today and balance come from the server with open trades at their stops; without them the screen says what is missing and gives no answer.
- **Stocks:** breadth on top, then Watchlist, Movers, Sectors or Screener. A stock opens with its price, fundamentals, technicals and the server's analyses. "Broad", "Mixed" and "Weak" only name the share of stocks above their 200-day average, and the share stands beside the word.
- **Crypto:** SOL and the dollar rate, the robots' rules and costs, and one public address. The robots run in the browser, so the app shows no results for them and says so.
- **News:** time, headline, source, currencies.
- **My Edge:** the server's numbers with their 95 % ranges, the running result, the breakdown and the log. Few trades gives a clear warning before any number. Expectancy only gets a colour when its whole range is on one side of zero.
  **Compare** puts the imported journal beside an account that is traded today. First a sentence with the verdict, never "better" or "worse" with under 30 trades in R on either side. Then the numbers side by side, both running results by trade number (current solid in `series[0]`, the journal dashed in `series[2]`), and each pair with the difference. R is the default, because dollars follow the size of the account. Differences have no colour. Without a journal the account stands alone.
- **Lab:** what is being tested and how close it is to an answer. Candidates as a table with one chosen, and its evidence against its own limit. The surface is a heat map of rolling Sharpe, strategy by month; the chosen row is also drawn against C1. Then every strategy tried with the three limits it had to pass, the years a decision takes, the locked protocol, and the model's past trades on a test account. With no new trades yet the screen says so and draws no curve.
- **Simulators:** one choice at the top, three tools. Each says in one sentence what it answers.
  - **Blind Test:** one signal without pair, date or price, in typical daily moves. Skip and Take look the same, because a colour on one of them would push the answer. The space after the signal is always equally wide, so it does not reveal how long the trade lasted. The score is always shown next to taking every signal. A round shows each signal twice, once upside down, and measures whether the two answers agree.
  - **Time Machine:** year by month, one mark per starting month (✓, ×, –, ·), and the chosen run as balance against target and floor with the drawdown under it. "Separate periods" stands beside the shares, because nearby months share trades.
  - **Luck Machine:** the best of many random strategies up to a line. What came after is hidden until the user asks for it.
- **Token Usage:** tokens per day and week, by kind, and a ledger. The count has no model, feature or price, so the screen does not estimate one.
- **Login:** the name, framed fields and the terrain.
- **Menu bar panel:** verdict, a small candle chart, lights, trades.
- **Widgets:** the verdict, room today on the account closest to its limit, and the age of the numbers. Small: the room as a tape. Medium: the figure without paths, on the account's own terrain. Lock Screen: type and the tape.
- **Live Activity:** the verdict, room today, the countdown and the lights, on the Lock Screen and in the Dynamic Island. The lights go out and turn amber by themselves, also when the app is asleep.

## Motion
The candles are revealed from left to right once when a chart appears (0.8 s, no bounce), and the price glides to its new place. After that only real changes move. Reduce Motion: none of it.

## Test for every screen
Can the most important number be read in one second? Is every colour explained by the table? Remove one element: is it worse? If not, leave it out.

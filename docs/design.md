# Teknisk tegning: one design, two surfaces

The website and the Mac app are the same drawing. Same type, same inks, same sheet, same title block, same strokes, same order.
The website leads; the app follows it. **All user-facing text is in English, on the website and in the app** (owner's wish, 29 Dec 2026), with the same words for the same thing. This file is the shared rule book; `apple/DESIGN.md` adds only what the app needs.

**The idea: a trade is a workpiece on an engineering drawing.** Price is the height, time is the width, and every number stands on the line it measures. The owner chose this direction from five sketches, and it is the whole style, not a layer on top of another one.
It is our own design: never copy a logo, a layout or a graphic from an inspiration image.

## It is a trading terminal first
- **Dense, not empty.** The Terminal sheet shows today's actions, the candle chart with the trade measured in it, all 20 pairs, open trades, orders and room to the loss limits on one 1440x900 screen without scrolling.
- **The chart is the main thing on the sheet**: candles, entry, stop, exit, price scale at the right, crosshair with readouts, drag to measure.
- **Worked from the keyboard.** The command line is always visible. Shortcuts stand beside what they do.
- **A pair is one object.** Choose EURUSD anywhere and it is the chosen one everywhere: list, chart, orders, market, my edge.

## Rules
1. **One sheet, not cards.** Areas share the lines between them. No box inside a box, no gaps between panels, no rounded corners, no shadows, no glow, no gradients. A line is there because two areas meet or because it measures something.
2. **The number stands on its line.** If a value is a distance (pips, R, dollars, days, room to a limit), draw it as a dimension with its number on the line. Do not repeat it in a tile beside it.
3. **Every mark is data.** No invented codes, serial numbers, drawing numbers, scale ratios, crosses, fold marks or stamps for looks. Lines that hold the sheet together are the only exception.
4. **Stealth.** Black, white and neutral grey (R=G=B). Meaning comes from stroke, shape, sign, hatching, inversion and words, never from hue.
   - **One exception, `--alarm` `D8483E`:** a loss limit is broken, or an open trade has no stop. The limit line or the mark itself is red, with a word. Never a surface, never an ordinary loss. On a normal day it is not on the screen.
5. **Answer first.** The first thing read on a sheet is what to do, or that there is nothing to do.
6. **One thing waits for you at a time.** An inverted label (white surface, black text) means "act on this". The chosen tab is the only other inverted thing.
7. **Direction is a shape.** Buy ▲, sell ▼ (drawn shapes, not glyphs). Price up is a filled white candle, price down a hollow grey one. Profit has +, loss has −.
8. **Say what is not known.** Old, missing and uncertain numbers are shown as such. A chance always stands with its span and says whether it is to pass or to survive.

## Strokes: the same meaning on every sheet
| Stroke | Means |
|---|---|
| 2 px white | the trade, a loss limit, the chosen thing |
| 1 px with arrows, number in italics on the line | a measurement |
| dash-dot | a centre line: the 10-day average, or zero |
| dashed | not reached yet: signal limit, exit, target |
| 45° hatching | can be lost, or has been lost from the top. Nothing else |
| zigzag break in an edge | the length is not known (a trade with no end date) |
| 1 px leader with a dot at its foot | a fact about exactly that spot |
| hairline | table rows, grid, areas |

The key to the strokes stands in the help (`?`) as **Key**, and the chart has a small button that shows it. A person must be able to learn it in half a minute.

## Inks
| Role | Web | App (`QS.`) | Value |
|---|---|---|---|
| ground | `--bg`, `--panel` | `bg`, `panel` | `060606` |
| row under the pointer | `--head` | `base` | `141414` |
| chosen row | `--panel-2` | `raised` | `242424` |
| hairline | `--line` | `rule` | `2B2B2B` |
| stroke: sheet edge, axis, control edge | `--line-2` | `edge` | `5C5C5C` |
| labels, units, inactive | `--dim` | `dim` | `969696` |
| body text | `--txt` | `text` | `C8C8C8` |
| ink: numbers, chosen, headings | `--white` | `bone` | `F4F4F4` |
| alarm | `--alarm` | `alarm` | `D8483E` |

Older names stay as aliases so nothing breaks: `--up`, `--amber`, `--long` = ink; `--dn` = `A8A8A8`; `--short`, `ice` = `969696`; `--off`, `faint` = `5C5C5C`. A heat map goes from ground to white with the sign in the cell.
Text is at least 4.5:1, lines that mean something at least 3:1 (`5C5C5C` is only for lines that hold the sheet).

## Type: Iosevka Charon Mono, one family
Weights 400 and 500. Narrow, even strokes, close to the lettering on a drawing. Dimensions are set in italics. Sentence case everywhere: **no uppercase labels, no letter-spacing**.
Sizes at 1440: 12 labels · 13 data and body · 16 key readings · 18 price · 22 sheet title · 28 today's action and pair name · 44 welcome only. **Nothing is smaller than 12** (the sketch's 11 was too small). At 1280 wide the spacing gets tighter before the type gets smaller; at 1700 and up one step larger.
Numbers are tabular, right-aligned in tables, and written the English way in both places (0.71728; −0.83%; $1,545; 28 Dec). A true minus sign (−), never a hyphen.

## The sheet
An edge line 10 px from the window, 1.5 px, `5C5C5C`. Everything stands inside it and the areas touch.

**Title block** Bottom right corner of every sheet, 412 wide (388 at 1280, 480 at 1700+). It is the menu, the clock and the state, always in the same place:
1. Sheets: `Terminal · Market · My Edge · Stocks · Crypto · More`. The chosen one is inverted and slides. `More` opens the **sheet list** (Sheets): every page, view and own screen with one line each and its shortcut.
2. The parts of the current sheet when it has any (Terminal: Overview, Compare, Analysis, Trades, All, own screens 1–4). Quiet text, the current one in ink with a 2 px line.
3. Time to the close, large, with the Copenhagen clock beside it · MT5 state.
4. Scale (1 R = 86 pips for the chosen pair) · age of prices · account, which opens the account switcher, profile and log out.

**Command line** along the bottom, left of the title block, 30 high: `/ pair, number, account, sheet or function`. All existing function codes work. Pairs have fixed numbers 1–20, `/14` picks pair 14. Its answer, a message or an error is written in the same line. Shortcut keys stand at its right.

**Drawing sheets** (Terminal overview, Market, My Edge) fill the window without scrolling: drawing at the left, a 412 column at the right with the list that belongs to it, title block under it.
**Long sheets** (all other pages and views): a head row (70 high: title 22, one sentence, the page's tabs or controls), then content that scrolls inside the sheet between head and bottom edge. The title block lies flat in one 34 px strip along the bottom: command line, MT5, clock, account, and the sheet menu in the same corner as always. Areas on long sheets are divided by hairlines in columns that line up, never by boxes with gaps.
**Phone (< 900)**: the edge goes, areas stack, the menu and clock lie at the top, rows are at least 40 high, the sheet scrolls. The drawing comes first.

## The Terminal sheet
Top row 70: **today's steps** as numbered circles, in the order they are to be done (from `headline`/`NextAction` rules). The first is filled and large. Each carries lots per account and stop. Choosing one shows its trade in the drawing and offers the real action (register, close). Nothing to do: the row says so and says what is nearest to a signal. Data missing, MT5 not running, rollover or a broken limit take the first place, in words.
**Drawing**: pair 28, price, change, trend today and at the next close, day readout, then the chart.
- Trade: entry and stop as 2 px lines, the loss zone hatched, dimensions in pips and R beside it, exit dashed, time stop as a width in trading days, open end as a break. Current price as an inverted tag on the scale.
- **The width never jumps.** The column for section A–A is always there. With a trade or an order it shows the trade cut through at today: one bar per account at the same heights, loss hatched and profit solid, in dollars. Without one it shows the pair's own facts: distance to a signal, the model's record in the pair, next news, spread and swap where the data has them.
- **The trade is never tiny.** The time window shortens (60, 40, 25 days) until entry to stop is at least a sixth of the chart height, as long as the last 25 days fit. `+` and `−` change the window by hand.
- At most two leaders. A leader finds a free place and may not cross a candle; if there is none, the text goes under the chart.
**Lower band**: detail B (the last five days enlarged, average and signal limit) and **room to the loss limits**: per account today and in total as two fixed numbers, the bar with today's part light and money at stake hatched, target as a dashed mark, and the chance with its span. A trade without stop or a broken limit is red here.
**Right column**: the 20 pairs with fixed numbers: price, day %, trend, position between the buy and the sell limit, status or pips to a signal. Under it open trades and orders from signals.

## The Market sheet
All pairs measured against their signal limit in ATR, grouped by trend, nearest first, the path of the last month, the distance as a dimension in pips. Below: how the chosen pair moves with the others, currency strength as vectors from a zero line, the chosen pair's facts. Calendar, news, TV and the correlation matrix follow when the sheet is scrolled, so nothing is lost.

## The My Edge sheet
Cumulative result in R as a stepped profile, the fall from the top hatched and measured, each trade as a bar on the same axis (loss hatched), three measures with their span, the break-even mark and the model as a diamond, and the trades in the right column. The comparison with the model follows below. Few trades: the span is wide and the sheet says how many are needed.

## Other pages
They are the same drawing with other subjects. Use the same strokes: a distance is a dimension, a limit is 2 px, a target is dashed, a loss is hatched, an average is dash-dot. Tables look like the parts list. Dialogs are a small sheet: 1.5 px white edge, title 22, no corner decoration.

## Welcome
Shown when the app is launched, or the site is opened after three hours away, and again from the sheet list. **The market as 20 plates in depth**, one per pair, ordered from the strongest downtrend to the strongest uptrend. A pair with something to do is lifted out of the row, in ink, with its number, its candles and its trade.
Lower left: greeting by the Copenhagen hour (Good night 0–4, Good morning 5–11, Good afternoon 12–17, Good evening 18–23), date, the day's one sentence at 44, one line of detail, the button. Lower right: four real checks (prices, accounts, MT5, market) beside the title block.
- Plates are drawn from the back to the front within 1 s. The button is ready at once.
- Enter, Space, Escape, a click or any key opens the terminal at once and is not passed on. It does not open by itself.
- Leaving, at most 900 ms: the plate for today's action turns to face you and grows into the chart, while the list and accounts can already be read and clicked. Axes and dimensions are drawn when it lands.
- Data that is not ready says so. Never a fake check. Reduced motion: everything stands finished.
- Deep links (`?fn=`, `?v=`, `?ws=`), pop-out windows and a return within the session skip it.
Login is the same sheet: edge, the plates as empty outlines (no numbers are known before login), the form at the lower left.

## Motion
One easing: `cubic-bezier(0.2, 0.8, 0.2, 1)`. Motion shows where something went, or that it was measured.
| What | Time |
|---|---|
| hover, press | 120 ms |
| the chosen sheet slides in the menu | 300 ms |
| new pair: dimensions are drawn again, line first, then number | 400 ms |
| between sheets: the chosen pair's line moves and becomes its path on the next sheet; the rest crossfades | 450 ms |
| long sheets: crossfade | 200 ms |
| a number that changed | rolls to its new value in 400 ms, no flash |
Nothing loops. No motion on live ticks. Nothing blocks a click. Reduced motion: all of it off.

## The drawing tools
One small set, the same names and the same look in both places: website `src/lib/drawing/*` + `src/components/drawing/*` (SVG), app `apple/Shared/Theme/Drawing/*` (`Canvas`).
line · dimension (vertical, horizontal, number on the line, arrows outside when there is no room) · leader · hatch · break · centre line · tag on the scale · section bar · span with marks (low–high, value, reference) · candles · limits bar · step number. A screen is put together from these; it does not draw its own variants.

## Test for every sheet
Can the day's most important number be read in one second? Does every distance stand on its line? Is every stroke in the table above? Is any text under 12? Would it look the same in the app and on the site? Does it still work as a trading terminal at 1280x720? Remove one line: is it worse? If not, leave it out.

## Shared rules from the last review

- Warnings in the top row take a second row instead of being hidden.
- Section A-A uses each account's own entry and stop. A trade without a stop has no loss amount.

# The app's design: technical drawing

The brief for the website and the app together is `docs/design.md`. This file only holds what the app adds. When they disagree, the brief wins.

The trade is an engineering drawing: entry, stop and exit are lines, the loss is hatched, and every distance is measured with its number on the line. The rest of the app is the sheet around it.

## Where it comes from
Colours, type, spacing and strokes come only from `Shared/Theme`. A screen never writes a colour, a font or its own version of a drawing.

- **`QS`** inks: `bg` sheet, `base` under the pointer, `raised` chosen, `rule` hairline, `edge` the sheet's own lines, `dim` labels, `text` sentences, `bone` readings and what matters, `alarm` red.
- **Red is for three things**: a loss limit that is reached, a trade that would break one, and a trade without a stop. A loss is not red; its minus sign and the hatch say it. In the widgets `down` is red, because it is only used for a broken limit there.
- **`QSFont`**: Iosevka Charon Mono (SIL OFL 1.1, see `Shared/Fonts/NOTE.md`), regular, medium and their italics. Italic is only for measured numbers in a drawing. It is registered at first use and checked by its PostScript name; if it is missing, the system's monospaced font takes over.
- The font has no ▲ ▼ ◇ ✓ → or ≥. Use the shapes `Triangle`, `Diamond`, `Check`, or a word.
- **`SheetSize`** (`\.sheet` in the environment) holds every size for the current window. Nothing is under 12.

## The window
The sheet's edge is the window's edge. There is no title bar, toolbar or sidebar. The three window buttons stand in the sheet's top left corner, and the empty part of the top row moves the window.

`MainWindow` draws the title block, the command line, warnings, welcome and key. A sheet only leaves room for them, so they stay still while sheets change.
- **Title block**, bottom right: sheets, their parts, time to the close, Copenhagen, MT5, scale, prices and account. Tall on a drawing sheet, one flat strip on a long sheet.
- **Command line**, bottom left: a pair by name or number, a sheet, an account or a function. ⌘K or `/`.
- **Warning**: old or failed numbers turn a full row at the top of the window white until it is solved.
- **Key and shortcuts**: `?`.

## Two kinds of sheet
- `DrawingSheet` fills the window without scrolling: steps, drawing, right column. The steps take a second row rather than hide a warning: only signals fold into "N more" (`StepPlan`).
- `LongSheet` has a head row and content that scrolls. The scroller lies over the sheet (`overlayScroller()`), so lines reach the edge.
- A short list that scrolls says how much is left with `moreBelow(row:)` and stops at a whole row.
- Section A–A draws each account with its own entry and stop. The price's side of the entry decides hatched or solid, not the sign of the money. A trade without a stop is open and red, with no loss amount.

Areas touch and are divided by hairlines. No boxes, gaps, corners, shadows or glow.

## Screens keep saying
- Old, missing or uncertain numbers are shown as that, in words, where the number would have been. A range belongs to its number.
- Every price comes from the server. A missing level is left out, never calculated. A distance is the difference between two shown values and says what it is.
- The account screens start with the verdict: Stop, Close, Sell, Buy, Hold, Wait or Check, and one sentence. Anything that needs action counts for every account and names it.
- Blind Test gives "Skip" and "Take the trade" the same look, because a difference would push the answer.
- Crypto shows no results for the robots, because they run in the browser, and says so.

## iPhone, iPad and widgets
They share the theme but keep their own layout and the system's own bars. `Altitude`, `Terrain`, `RoomTape` and `AircraftMark` belong to the widgets and the app lock. The app icon and the menu bar icon are one trade as a technical drawing: the hatched block, the thick entry line and one dimension arrow (`scripts/icon.swift`, the same measures as `scripts/make-icons.mjs` for the website).

## Motion
One easing, `Animation.qs(seconds)`. A line is drawn, then its number appears. A sheet fades in 200 ms, the welcome plate grows into the chart in 800 ms. Nothing loops, and Reduce Motion turns all of it off.

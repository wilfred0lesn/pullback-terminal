# Altitude: the design of Pullback Terminal

One idea, used everywhere: **the account is an aircraft, and the loss floor is the ground.**
Height is money. Nothing in the app may look as if it came from another idea.
Approved reference: the Overview prototype (one word, one figure, one row of lights, one trade).

## The five rules
1. **One figure per screen.** A screen has one drawing that carries its data. Everything else is type and thin rules.
2. **No containers.** No cards, tiles, boxes, panels or grouped backgrounds. Black runs edge to edge. Space and hairlines separate things.
3. **Three inks.** Bone `EDE6D6`, dim `9A968C`, international orange `FF5A1F`. Black behind. Ice `7FB6D9` is allowed only on the words Sold/Sell, and bone on Bought/Buy.
   Orange means one thing: a limit, a stop, or something that needs you now. Profit is not green and loss is not red: the sign and the position on the scale say it.
4. **Two voices.** SF Pro Expanded Black for the verdict and for pair names. SF Pro for everything else, with tabular figures. No monospace, no third style.
5. **Every mark is data.** If a line, dot or tick does not encode a value, delete it. The terrain is the only scenery, and its summit is the exact floor.

## Banned
Gradients as decoration, glow, blur, shadows, textures, noise, flip clocks, ring gauges, dot matrices, heat squares, coloured status pills,
an icon in front of every line, checkmark lists, rows of equal boxes, all-caps labels, badges for show, and any effect that is there to impress.
Glass exists only in the system's own bars.

## The figure
- Linear money scale. Target at the top, floor at the summit, the day limit as an orange dashed line, now = the aircraft. Labels on the right, never overlapping; if two values are close, move the label and keep the line true.
- The drop line from the aircraft to the day limit carries the most important number: room today.
- Paths ahead: exactly 100. Up to `lo` reach the target in full bone, from `lo` to `p` slightly thinner, from `p` to `hi` as fine dotted lines, the rest fade out without hitting anything.
  Text: "24 in 100 reach the target, range 9 to 46". They illustrate the server's probability; they are not forecasts, and the help text says so.
- The terrain is seeded by the account id, so every account has its own landscape. Drawn once, cached as an image.
- Funded account without target: no target line, and the text describes staying above the floor. Missing section: leave that part out and print the server's message in its place. Never draw a guessed value.
- Below the day limit or the floor: the aircraft is orange and drawn where it is.
- Old data: the aircraft becomes an outline, the paths disappear, and the verdict is "Check".

## The verdict
One word, taken from the same logic as the to-do list: Stop (the daily limit or the floor is reached), Close, Sell, Buy, Hold (trades open, nothing to do), Wait (no trades, nothing to do), Check (data or MT5 needs a look).
One sentence below it says exactly what and why. More actions follow as plain sentences, most urgent first.
Anything that needs action counts for every account and names it. With nothing to do, the sentence is about the selected account and mentions open trades on the others; those trades are shown too.

## The lights
A runway of lights shows the trading day. Passed lights are dim, the remaining ones are lit, and the threshold is the close. Remaining lights are bone; they turn orange in the last hour. One light goes out at a time.

## The tape
Each trade is a tape with ticks at 0.1R, the same scale for every trade, stop at the left in orange. The aircraft mark is the price now; signals show an open mark at entry and a tick at the expected exit.
Labels are the real prices. The distance to the stop is written in words.

## Screens
- **Overview:** verdict, figure, lights, trades.
- **Signals:** verdict for the signals (Take, Skip, None, or Stop when a loss limit is reached). Each signal is a pair name in Expanded Black, a tape, and one sentence. Lots is the largest number because it is what the user types into MT5.
- **Accounts:** the same figure at full height, then a specification sheet like a car poster: small label, value, three columns on a phone and up to six on a Mac, hairline between rows. Server caveats in full below.
- **Calculator:** the answer is the figure: lots in Expanded Black, live while typing. Inputs are values on hairlines, not boxes. A tape shows the stop against the room left. Loss today and balance come from the server with open trades at their stops; without them the screen says what is missing and gives no answer. The warning is one orange sentence.
- **News:** time in the left column, headline, source. Type only.
- **Login:** the terrain and the name. Fields on hairlines.
- **Menu bar panel:** verdict, a small figure without paths, lights, trades.
- **Widgets:** the verdict, room today on the account closest to its limit, and the age of the numbers. Small: the room as a tape, limit at the left in orange, ticks at a tenth of the day limit. Medium: the figure without paths, standing on the account's own terrain. Lock Screen: type and the tape.
- **Live Activity:** the verdict, room today, the countdown and the lights, on the Lock Screen and in the Dynamic Island. Compact: the room and ten lights. The lights go out and turn orange by themselves, also when the app is asleep.
- **More:** a plain typographic list with one line of explanation per page.

## Motion
On launch the aircraft flies in along its trail once (0.9 s, no bounce) and the paths open. After that only real changes move. Reduce Motion: none of it.

## Test for every screen
Cover the numbers: does it still belong to this app and no other? Remove one element: is it worse? If not, leave it out.

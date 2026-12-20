# Obsidian Telemetry: whole app and mobile cockpit

The design started in `/lab-ui` (phase 1, further down) and now covers the whole app (phase 2, first section).

Branch `swarm/ui-pinterest-lab-20261219`, local commits only. Nothing pushed or deployed. C1 engine, risk settings, auth, `.env` and databases are untouched.

## Phase 2: unified across the app

| Area | What changed |
|---|---|
| Shared tokens | `--ob-*` palette lives in `src/app/globals.css`. The older names (`--bg`, `--panel`, `--txt` …) are roles on top of it, so every screen follows. Glow, gradients, scanlines and the separate grey `.fx2` palette are gone. |
| Shared components | `src/app/obsidian-core.css`: MT5 strip, dot matrix, cells, micro-headers, active tabs, modals, login box. |
| Screens | `/`, `/aktier`, `/kant`, `/lab`, `/login`, `/register`, all modals, Launchpad and boot screens. |
| Charts | Price chart, stock chart, sparklines, heatmaps, correlation, Monte Carlo and the 3D surface use the new colours. |
| MT5 bar | Read-only `Mt5Bar` under the header on the four main screens. No heartbeat source exists, so it shows SIGNAL-ONLY with empty fields. It has no demo switch. |
| Navigation | COCKPIT tab on every screen; `/lab-ui` has the same tabs on desktop and "← TERMINAL" on mobile. |
| Responsive | FX key figures get their own row below 2000 px. On phones, tabs and menu buttons are 40 px high. |

**Colour meaning changed.** Amber/ice is price direction (long/short, up/down). Olive/red is P/L and state. They used to share green/red. In code: `move()` for price, `tone()` for P/L. Amber is also the warning colour, as in `/lab-ui`; warnings always carry a text label.

Unchanged: C1 engine, API routes, auth, database code, existing tests. The main app manifest keeps `#03050a`, because an existing test fixes that value, so the installed app's splash screen is very slightly blue.

### Verification, phase 2

| Check | Result |
|---|---|
| `npx next typegen && npx tsc --noEmit`, `npm run lint`, `npm run build` | Pass |
| All 23 test files, run in parallel groups | 208 pass, 0 fail (3 new in `tests/obsidian.test.ts`) |
| `node scripts/app-shots.mjs` (synthetic prices, no database) | No console errors or horizontal overflow at 360, 390, 1024, 1440 and 1920 px |

Not verified visually:

- `/login`: it redirects when no passcode is set. It uses the same styles as `/register`, which was checked.
- `/aktier` and `/kant` with real content, order tickets and open trades: there was no such data here.

## Preview

```
npm run dev      # then open http://localhost:3000/lab-ui
```

| URL | Shows |
|---|---|
| `/lab-ui` | Desktop cockpit, or the mobile app below 860 px |
| `/lab-ui?view=mobile` | Mobile app in a phone frame on desktop (also the VIS MOBIL button) |
| `/lab-ui?mt5=live` | Simulated MT5 state: `feed`, `live`, `signal`, `stale`, `offline`, `halted` |

## What was built

- **MT5 strip and mobile card.** Dot-matrix state word, heartbeat age, latency, AutoTrading, AllowLive, pairs, magic number and FTMO guard. The demo switcher is labelled SIMULATED / DEMO TELEMETRY, and every simulated state carries a SIMULERET tag.
- **Exposure and correlation arc.** 20 pairs on a currency-coloured spine, arcs for correlation (dashed = negative), net open risk per currency, and an outer ring where the half circle is the account's daily loss limit.
- **Structure chart.** Existing `lightweight-charts`, amber/ice candles, grey demand/supply zones, BOS/CHOCH lines, pullback level, live-price pill. Display only; not part of C1.
- **Signal bus.** One trace per pair running Scan → Filter → FTMO guard → out, stopping where the pair stops, with the reason. kCush, cap, max open and gap-stress cap are read from the account settings.
- **Mobile app.** Bottom navigation, swipeable pair cards tied to the chart, large headroom and close timer, safe-area handling.
- **PWA.** Own manifest (scope `/lab-ui`) and a separate offline worker. `/sw.js` (notifications) is unchanged. `/api` responses are never cached.

One selected pair is shared by every instrument.

## Things to know

1. **There is no MT5 heartbeat in this repo.** The default state is therefore SIGNAL-ONLY with no values. `Heartbeat` in `src/lib/labui/mt5.ts` is the contract a future source must fill.
2. **The daily limit shown is 5 %, not 3 %.** The brief says 3 %, but the account settings use `dayLossPct: 5`. The code's value is shown, with a "3 % ref" mark beside it. Please confirm which applies to the account.
3. **Default data is synthetic**: invented prices and account run through the real C1 engine. HENT LIVE reads the existing `/api/snapshot` and `/api/dashboard` once per click and resets MT5 to the real state. As for the existing terminal, `/api/snapshot` may rebuild and save an outdated snapshot on the server. In live mode kCush and cap show "ukendt", because the API does not return them.

## Design tokens

In `src/app/globals.css`, shared by every screen.

| Token | Value | Use |
|---|---|---|
| `--ob-bg` / `--ob-s1` / `--ob-s2` / `--ob-card` | `#000000` / `#0a0b0d` / `#111316` / `#141416` | Surfaces |
| `--ob-line` / `--ob-line-2` | `#1e2228` / `#343a43` | Hairlines |
| `--ob-olive` / `--ob-slate` / `--ob-ochre` | `#8c9a7a` / `#5b7a9e` / `#c48b3b` | Micro-headers |
| `--ob-amber` / `--ob-ice` | `#d9944a` / `#63b3d1` | Up/long, down/short |
| `--ob-live` / `--ob-bad` | `#a9c46c` / `#e5604f` | Live/ready, offline/blocked |

Small slate labels use a lighter `#7f9cbd` for legibility. Currency colours always appear next to the currency name.

## Files

- `src/app/lab-ui/` page and stylesheet
- `src/components/labui/` `Cockpit`, `Mt5`, `ArcGraph`, `StructureChart`, `Panels`, `bits`
- `src/lib/labui/` `feed` (new), `model`, `mt5`, `fixtures`
- `public/lab-ui-sw.js`, `public/icons/lab-ui.webmanifest`
- `tests/labui.test.ts`, `scripts/labui-shots.mjs`

Phase 1 changed no existing screen, route or dependency.

## Verification, phase 1

| Check | Result |
|---|---|
| `npx next typegen && npx tsc --noEmit` | Pass (there is no `typecheck` script; typegen is needed in a fresh checkout) |
| `npm run lint` | Pass |
| All 22 test files (same as `npm test`, run in three parallel groups) | 205 pass, 0 fail |
| `npm run build` | Pass |
| `node scripts/labui-shots.mjs` (dev server on port 3177) | No console errors or horizontal overflow at 360, 390, 1280, 1440 and 1920 px |
| `node scripts/labui-shots.mjs --offline` | Page HTML and CSS load from cache offline |

Not verified:

- **Offline interactivity.** Against the dev server the cached page shows but does not become interactive. A production server needs a passcode, so this was not tested there.
- **Live mode with real data.** Only the "no snapshot" message was exercised, since this worktree has no data.
- **Physical iPhone.** Mobile was checked in emulated Chrome only.

## Next steps

- Connect a real EA heartbeat, read-only, to the `Heartbeat` contract.
- Check offline use and installation on an iPhone against a logged-in production build.
- Return kCush and cap from `/api/dashboard` if they should show in live mode.

// Genererer de to TradingView-scripts (Pine v6) ud fra terminalens aktuelle model, par,
// omkostninger og konto. Kopiér-knappen kalder disse funktioner ved hvert tryk, så man
// altid får den seneste version. Scriptenes logik er den samme som i det oprindelige
// FTMO-QS / FTMO-QS Scanner; kun standardværdier, parliste og omkostninger kommer herfra.

import { STRESS_MARGIN_PCT, STRESS_STOP_R, type AccountSettings, type EngineParams, type SymbolSpec } from "./config";

/** Hæves når selve Pine-logikken ændres (ikke ved parameterændringer — de står i versionsteksten). */
export const PINE_LOGIC_VERSION = "2.5";

export interface PineInput {
  params: EngineParams;
  account: AccountSettings;
  accountName: string;
  symbols: SymbolSpec[];
  costPips: Record<string, number>;
  swapPipsPerNight: number;
  stopSlipPips: number;
  /** ISO-tidspunkt for genereringen */
  generatedAt: string;
}

const fl = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(6)));
const int = (x: number) => String(Math.round(x));

/** Kort fingeraftryk af model + konto, så to kopier kan sammenlignes. */
export function pineVersion(i: PineInput): string {
  const p = i.params;
  const a = i.account;
  const key = [p.zIn, p.stopAtr, p.exitLen, p.regimeThr, p.meanLen, p.atrLen, p.maxBars, a.kCush, a.capPct, a.maxOpen, a.stressCap === false ? 0 : 1, i.symbols.length, i.swapPipsPerNight].join("|");
  let h = 0;
  for (let k = 0; k < key.length; k++) h = (h * 31 + key.charCodeAt(k)) >>> 0;
  return `v${PINE_LOGIC_VERSION}-${h.toString(36).slice(0, 5)}`;
}

function header(i: PineInput, title: string, lines: string[]): string {
  const p = i.params;
  const a = i.account;
  const date = i.generatedAt.slice(0, 16).replace("T", " ");
  return [
    "//@version=6",
    "// ════════════════════════════════════════════════════════════════════════════════",
    `//  ${title}`,
    `//  Version ${pineVersion(i)} · genereret af FTMO-QS Terminal ${date} UTC`,
    "// ────────────────────────────────────────────────────────────────────────────────",
    `//  MODEL   Trend-pullback: z-grænse ${fl(p.zIn)} × ATR${p.atrLen}, stop ${fl(p.stopAtr)} × ATR, exit når close krydser SMA${p.exitLen},`,
    `//          tidsstop ${p.maxBars} dage, trendtærskel ${fl(p.regimeThr)} (TSMOM ${p.lb1}/${p.lb2}/${p.lb3} dage).`,
    `//  RISIKO  ${Math.round(a.kCush * 100)} % af bufferen pr. handel, højst ${fl(a.capPct * 100)} % af kontoen, højst ${a.maxOpen} åbne handler`,
    "//          og højst én åben handel pr. valuta i samme retning.",
    `//  KONTO   ${i.accountName}: $${a.acctSize.toLocaleString("en-US")} · ${a.phase} · balance $${a.balance.toFixed(2)} ved generering.`,
    ...lines.map((l) => `//  ${l}`),
    "//  Hent altid den seneste version med PINE-knappen i terminalen, når modellen eller kontoen ændres.",
    "// ════════════════════════════════════════════════════════════════════════════════",
  ].join("\n");
}

// ── FTMO-QS (strategi på ét chart) ─────────────────────────────────────────
export function strategyScript(i: PineInput): string {
  const p = i.params;
  const a = i.account;
  const target = a.targetPct > 0 ? a.targetPct : 10;
  const head = header(i, "FTMO-QS · Trend-Pullback + buffer-baseret risiko (CPPI)", [
    "EVIDENS Forseglet test på 10 valutapar, som modellen aldrig var tilpasset (14. nov. 2026):",
    "          +0,073R pr. handel efter omkostninger og swap, profit factor 1,28. Positiv, men ikke",
    "          statistisk bevist (t 0,96 efter korrektion). TradingView regner ikke swap med, så denne",
    "          backtest ser lidt bedre ud end terminalens.",
    "BRUG    Daily-chart på et af terminalens par. Brug FTMO-QS Scanner til at se alle par på én gang.",
  ]);
  return String.raw`${head}
strategy("FTMO Swing Quant · Trend-Pullback + CPPI", shorttitle = "FTMO-QS", overlay = true,
     initial_capital   = ${int(a.acctSize)},
     currency          = currency.USD,
     default_qty_type  = strategy.fixed,
     default_qty_value = 1000,
     pyramiding        = 0,
     commission_type   = strategy.commission.cash_per_contract,
     commission_value  = 0.00003,
     slippage          = 3,
     margin_long       = 0,
     margin_short      = 0,
     max_labels_count  = 50)

// ─── Inputs ─────────────────────────────────────────────────────────────────────
G_SIG = "1 · Signal (trend-pullback)"
regimeTf  = input.timeframe("D", "Regime-timeframe", group = G_SIG, tooltip = "Trend måles på daglige data. Brug Daily-chart (eller lavere).")
lb1       = input.int(${int(p.lb1)},  "TSMOM-lookbacks", minval = 2, group = G_SIG, inline = "lb")
lb2       = input.int(${int(p.lb2)},  "",                minval = 2, group = G_SIG, inline = "lb")
lb3       = input.int(${int(p.lb3)}, "",                minval = 2, group = G_SIG, inline = "lb")
volLen    = input.int(${int(p.volLen)}, "Volatilitets-vindue", minval = 10, group = G_SIG)
regimeThr = input.float(${fl(p.regimeThr)}, "Regime-tærskel (0–1)", minval = 0.0, maxval = 1.0, step = 0.05, group = G_SIG, tooltip = "Hvor stærk trenden skal være.")
meanLen   = input.int(${int(p.meanLen)}, "Middelværdi (SMA)", minval = 2, group = G_SIG)
zIn       = input.float(${fl(p.zIn)}, "Pullback-dybde (× ATR)", minval = 0.1, step = 0.25, group = G_SIG)
atrLen    = input.int(${int(p.atrLen)}, "ATR-længde", minval = 2, group = G_SIG)
stopAtr   = input.float(${fl(p.stopAtr)}, "Katastrofe-stop (× ATR)", minval = 0.5, step = 0.25, group = G_SIG)
exitLen   = input.int(${int(p.exitLen)}, "Exit: close krydser SMA", minval = 2, group = G_SIG)
maxBars   = input.int(${int(p.maxBars)}, "Tidsstop (bars)", minval = 1, group = G_SIG)

G_FT = "2 · FTMO-regler (backtest-simulator)"
acctSize   = input.float(${fl(a.acctSize)}, "Kontostørrelse ($)", minval = 100, group = G_FT)
targetPct  = input.float(${fl(target)}, "Profit target (%)", minval = 0.5, step = 0.5, group = G_FT, tooltip = "FTMO fase 1 = 10 %. Verification = 5 %.")
maxLossPct = input.float(${fl(a.maxLossPct)}, "Max loss (%)", minval = 1, group = G_FT)
dayLossPct = input.float(${fl(a.dayLossPct)}, "Max daily loss (%)", minval = 1, group = G_FT)
startPnL   = input.float(0.0, "Simuleret start-P/L ($)", group = G_FT, tooltip = "0 = frisk challenge (bedst til at evaluere strategien).")
safetyUsd  = input.float(${fl(a.safetyUsd)}, "Sikkerhedsmargin over gulvet ($)", minval = 0, group = G_FT, tooltip = "Buffer mod weekend-gaps og slippage.")
tpBufUsd   = input.float(${fl(a.tpBufUsd)}, "Target-buffer ($)", minval = 0, group = G_FT, tooltip = "Luk lidt over target, så spread/kommission ikke efterlader dig under.")
simMode    = input.string("Rullende", "Simulator", options = ["Rullende", "Én challenge"], group = G_FT, tooltip = "Rullende: starter en ny challenge efter hver pass/fail → statistik over hele historikken.")
btStart    = input.time(timestamp("01 Jan 2004 00:00 +0000"), "Backtest fra", group = G_FT)

G_RK = "3 · Risiko (buffer-baseret / CPPI)"
kCush       = input.float(${fl(a.kCush * 100)}, "Risiko pr. handel (% af buffer)", minval = 1, maxval = 95, step = 1, group = G_RK, tooltip = "Buffer = balance − (gulv + sikkerhedsmargin) − risiko i andre åbne handler.") / 100.0
capPct      = input.float(${fl(a.capPct * 100)}, "Loft: maks risiko pr. handel (% af konto)", minval = 0.1, maxval = 5, step = 0.05, group = G_RK) / 100.0
useStress   = input.bool(${a.stressCap === false ? "false" : "true"}, "Gap-sikring: hold risikoen så lav, at et stop med 1R gap ikke rammer dagligt tabsloft", group = G_RK)
maxLev      = input.float(10.0, "Maks gearing (notional ÷ equity)", minval = 1, maxval = 30, group = G_RK)
fxLotUnits  = input.float(${fl(a.lotUnits)}, "FX: enheder pr. lot", minval = 1, group = G_RK)
cfdLotUnits = input.float(1.0, "Indeks/CFD: enheder pr. lot", minval = 0.0001, group = G_RK, tooltip = "Tjek 'Contract size' i MT5: højreklik symbolet → Specification.")
lotStep     = input.float(${fl(a.lotStep)}, "Lot-step", minval = 0.0001, group = G_RK)

G_LV = "4 · Live (din rigtige FTMO-konto)"
liveBal  = input.float(${fl(+a.balance.toFixed(2))}, "Din balance nu ($)", group = G_LV, tooltip = "Opdatér efter hver lukket handel. Bruges til lots i dashboard og alerts.")
liveOpen = input.float(0.0, "Risiko i åbne handler andre steder ($)", minval = 0, group = G_LV, tooltip = "Sum af $-tab til stop i dine andre åbne handler. Trækkes fra bufferen.")
showDash = input.bool(true, "Vis dashboard", group = G_LV)
dashPos  = input.string("Øverst højre", "Placering", options = ["Øverst højre", "Øverst venstre", "Nederst højre", "Nederst venstre"], group = G_LV)
fwdStart = input.time(timestamp("14 Nov 2026 00:00 +0000"), "Forward fra (forseglet start)", group = G_LV, tooltip = "Handler med signal fra denne dato er ægte forward-data (aldrig brugt i research). Vises separat i dashboardet.")

// ─── Farver ─────────────────────────────────────────────────────────────────────
C_BG     = color.new(#0B1220, 0)
C_HEAD   = color.new(#1E293B, 0)
C_BORDER = #334155
C_TXT    = #E2E8F0
C_MUTED  = #94A3B8
C_UP     = #22C55E
C_DN     = #F43F5E
C_WARN   = #F59E0B
C_ACC    = #38BDF8

// ─── Signal ─────────────────────────────────────────────────────────────────────
f_tanh(float x) =>
    float xc = math.max(math.min(x, 10.0), -10.0)
    float e2 = math.exp(2.0 * xc)
    (e2 - 1.0) / (e2 + 1.0)

// Vol-skaleret time-series momentum, returnerer FORRIGE afsluttede bars værdi (ingen repaint)
f_regime(int l1, int l2, int l3, int vl) =>
    float r   = math.log(close / close[1])
    float vol = ta.stdev(r, vl)
    float s1  = f_tanh(math.log(close / close[l1]) / (vol * math.sqrt(l1)))
    float s2  = f_tanh(math.log(close / close[l2]) / (vol * math.sqrt(l2)))
    float s3  = f_tanh(math.log(close / close[l3]) / (vol * math.sqrt(l3)))
    float s   = (s1 + s2 + s3) / 3.0
    s[1]

float regime = request.security(syminfo.tickerid, regimeTf, f_regime(lb1, lb2, lb3, volLen), lookahead = barmerge.lookahead_on)

float atrV     = ta.atr(atrLen)
float meanMa   = ta.sma(close, meanLen)
float exitMa   = ta.sma(close, exitLen)
float z        = (close - meanMa) / atrV
float atrPct   = ta.percentrank(atrV, 252)
bool  upTrend  = not na(regime) and regime > regimeThr
bool  dnTrend  = not na(regime) and regime < -regimeThr
bool  longSig  = upTrend and not na(z) and z < -zIn
bool  shortSig = dnTrend and not na(z) and z > zIn
float stopDist = stopAtr * atrV

// Pris som næste bars close skal under/over for at udløse signal (ATR holdt konstant)
float sumPrev       = math.sum(close, meanLen - 1)
float nextLongTrig  = (sumPrev / meanLen - zIn * atrV) / (1.0 - 1.0 / meanLen)
float nextShortTrig = (sumPrev / meanLen + zIn * atrV) / (1.0 - 1.0 / meanLen)

// ─── Valuta & kontrakt ──────────────────────────────────────────────────────────
float usdPerUnit = syminfo.currency == "USD" ? syminfo.pointvalue : strategy.convert_to_account(syminfo.pointvalue)
float lotUnits   = syminfo.type == "forex" ? fxLotUnits : cfdLotUnits
float stepUnits  = lotStep * lotUnits

// ─── FTMO-konto ─────────────────────────────────────────────────────────────────
float tgtUsd    = acctSize * targetPct / 100.0
float dayLoss   = acctSize * dayLossPct / 100.0
// Stress-loft: samlet risiko der tåler at alle åbne stopper samme dag med 1R ekstra gap
float stressHeat = useStress ? acctSize * (dayLossPct - ${STRESS_MARGIN_PCT}) / 100.0 / ${STRESS_STOP_R} : 1e15
float hardFloor = acctSize - acctSize * maxLossPct / 100.0
float softFloor = hardFloor + safetyUsd
float passLvl   = acctSize + tgtUsd

var float  simBase     = strategy.initial_capital
var int    simStart    = time
var int    nPass       = 0
var int    nFail       = 0
var float  sumDaysPass = 0.0
var bool   resetting   = false
var bool   halted      = false
var float  dayStart    = na
var float  tradeRisk   = na
var float  stopLvl     = na
var string lastRes     = "–"
var int    lastClosed  = 0
var int    nTr         = 0
var int    nWin        = 0
var float  sumR        = 0.0
var float  sumR2       = 0.0
var int    sigTime     = 0
var int    nFw         = 0
var float  sumFw       = 0.0
var float  sumFw2      = 0.0
var float  grW         = 0.0
var float  grL         = 0.0

// Simuleret FTMO-balance (realiseret) for den igangværende challenge
f_simBal() =>
    acctSize + startPnL + (strategy.initial_capital + strategy.netprofit - simBase)

float simBal     = f_simBal()
float posSize    = strategy.position_size
float avgPx      = strategy.position_avg_price
float worstOpen  = posSize > 0 ? posSize * (low - avgPx) * usdPerUnit : posSize < 0 ? posSize * (high - avgPx) * usdPerUnit : 0.0
float simEqWorst = simBal + nz(worstOpen)

// FTMO-dagen skifter ved midnat CE(S)T
int  pragueDay = dayofmonth(time, "Europe/Prague")
bool newDay    = bar_index > 0 and pragueDay != pragueDay[1]
if na(dayStart) or newDay
    dayStart := nz(simBal[1], simBal)

// ─── R-statistik for lukkede handler ────────────────────────────────────────────
int closedNow = strategy.closedtrades
if closedNow > lastClosed
    for i = lastClosed to closedNow - 1
        float pnl = strategy.closedtrades.profit(i)
        float rr  = nz(tradeRisk) > 0 ? pnl / tradeRisk : 0.0
        nTr   += 1
        sumR  += rr
        sumR2 += rr * rr
        if sigTime >= fwdStart
            nFw    += 1
            sumFw  += rr
            sumFw2 += rr * rr
        if pnl > 0
            nWin += 1
            grW  += pnl
        else
            grL  -= pnl
    lastClosed := closedNow

// ─── Pass / fail / reset ────────────────────────────────────────────────────────
bool inBt = time >= btStart
if not inBt
    simStart := time
bool active  = not resetting and not halted
bool failNow = active and (simEqWorst <= hardFloor or simEqWorst <= dayStart - dayLoss)
bool passNow = active and not failNow and simBal >= passLvl
if failNow
    nFail     += 1
    lastRes   := "FAIL efter " + str.tostring((time - simStart) / 86400000.0, "0") + " dage"
    resetting := true
if passNow
    nPass       += 1
    sumDaysPass += (time - simStart) / 86400000.0
    lastRes     := "PASS efter " + str.tostring((time - simStart) / 86400000.0, "0") + " dage"
    resetting   := true
if resetting
    if strategy.position_size == 0
        simBase   := strategy.initial_capital + strategy.netprofit
        simStart  := time
        dayStart  := acctSize + startPnL
        resetting := false
        halted    := simMode == "Én challenge"
        simBal    := f_simBal()
    else
        strategy.cancel_all()
        strategy.close_all(comment = "Reset")

float simEq = simBal + strategy.openprofit
bool  simOn = not resetting and not halted

// ─── Positionsstyring ───────────────────────────────────────────────────────────
if simOn and strategy.position_size != 0
    float need = passLvl + tpBufUsd - simBal
    if simEq >= passLvl + tpBufUsd
        strategy.close_all(comment = "PASS")
    else if simEqWorst <= softFloor or simEq <= dayStart - dayLoss + safetyUsd
        strategy.close_all(comment = "Guard")
    else
        bool  isLong = strategy.position_size > 0
        float qAbs   = math.abs(strategy.position_size)
        float tpPx   = isLong ? strategy.position_avg_price + need / (qAbs * usdPerUnit) : strategy.position_avg_price - need / (qAbs * usdPerUnit)
        if isLong
            strategy.exit("XL", "L", stop = stopLvl, limit = tpPx, comment_loss = "Stop", comment_profit = "PASS")
        else
            strategy.exit("XS", "S", stop = stopLvl, limit = tpPx, comment_loss = "Stop", comment_profit = "PASS")
        int  barsIn = bar_index - strategy.opentrades.entry_bar_index(0)
        bool meanX  = isLong ? close > exitMa : close < exitMa
        if meanX or barsIn >= maxBars
            strategy.close_all(comment = meanX ? "Mean" : "Tid")

// ─── Sizing & entries (CPPI) ────────────────────────────────────────────────────
float cushion  = simBal - softFloor
float dayRoom  = simBal - (dayStart - dayLoss) - safetyUsd
float riskUsd  = math.max(0.0, math.min(kCush * cushion, capPct * acctSize, dayRoom, stressHeat))
float rawUnits = riskUsd / (stopDist * usdPerUnit)
float levUnits = maxLev * math.max(simEq, 0.0) / (close * usdPerUnit)
float qtyUnits = math.floor(math.min(rawUnits, levUnits) / stepUnits) * stepUnits
bool  canEnter = simOn and inBt and strategy.position_size == 0 and not na(qtyUnits) and qtyUnits >= stepUnits

// Buffer opbrugt: et gyldigt signal kan ikke handles med min-lot → kontoen er reelt død.
bool bufferDead = simOn and inBt and strategy.position_size == 0 and (longSig or shortSig) and not na(qtyUnits) and qtyUnits < stepUnits and kCush * cushion < capPct * acctSize
if bufferDead
    nFail     += 1
    lastRes   := "FAIL (buffer opbrugt) efter " + str.tostring((time - simStart) / 86400000.0, "0") + " dage"
    resetting := true

if canEnter and longSig
    stopLvl   := close - stopDist
    tradeRisk := qtyUnits * stopDist * usdPerUnit
    sigTime   := time
    float tpL = close + (passLvl + tpBufUsd - simBal) / (qtyUnits * usdPerUnit)
    strategy.entry("L", strategy.long, qty = qtyUnits, comment = "Long")
    strategy.exit("XL", "L", stop = stopLvl, limit = tpL, comment_loss = "Stop", comment_profit = "PASS")
else if canEnter and shortSig
    stopLvl   := close + stopDist
    tradeRisk := qtyUnits * stopDist * usdPerUnit
    sigTime   := time
    float tpS = close - (passLvl + tpBufUsd - simBal) / (qtyUnits * usdPerUnit)
    strategy.entry("S", strategy.short, qty = qtyUnits, comment = "Short")
    strategy.exit("XS", "S", stop = stopLvl, limit = tpS, comment_loss = "Stop", comment_profit = "PASS")

// ─── Live-sizing til din rigtige konto ──────────────────────────────────────────
float liveCush    = liveBal - softFloor - liveOpen
float liveRisk    = math.max(0.0, math.min(kCush * liveCush, capPct * acctSize, stressHeat - liveOpen))
float riskPerLot  = stopDist * usdPerUnit * lotUnits
float liveLots    = riskPerLot > 0 ? math.floor(liveRisk / riskPerLot / lotStep) * lotStep : na
float liveRiskAct = nz(liveLots) * riskPerLot
float liveNeed    = passLvl - liveBal
float needR       = liveRiskAct > 0 ? liveNeed / liveRiskAct : na
bool  lotsOk      = not na(liveLots) and liveLots >= lotStep

// ─── Signal-tilstand til live-handel (uafhængig af simulatoren) ─────────────────
var int   sPos  = 0
var int   sFill = 0
var float sStop = na
bool   sigEntryL   = false
bool   sigEntryS   = false
bool   sigExit     = false
bool   sigStopped  = false
bool   exitWasLong = false
string exitWhy     = ""

if sPos != 0 and bar_index >= sFill
    bool hitStop = sPos > 0 ? low <= sStop : high >= sStop
    if hitStop
        sigStopped := true
        sPos       := 0
    else
        bool mX = sPos > 0 ? close > exitMa : close < exitMa
        bool tX = bar_index - sFill >= maxBars
        if mX or tX
            sigExit     := true
            exitWasLong := sPos > 0
            exitWhy     := mX ? "close krydsede SMA" + str.tostring(exitLen) : "tidsstop " + str.tostring(maxBars) + " bars"
            sPos        := 0

if sPos == 0 and not sigExit
    if longSig
        sPos      := 1
        sFill     := bar_index + 1
        sStop     := close - stopDist
        sigEntryL := true
    else if shortSig
        sPos      := -1
        sFill     := bar_index + 1
        sStop     := close + stopDist
        sigEntryS := true

// ─── Alerts (opret: "alert() function calls only") ──────────────────────────────
if sigEntryL or sigEntryS
    string side  = sigEntryL ? "KØB (long)" : "SÆLG (short)"
    string lotsS = lotsOk ? str.tostring(liveLots, "0.00") + " lot (risiko ≈ $" + str.tostring(liveRiskAct, "0.00") + ", balance $" + str.tostring(liveBal, "0.00") + ")" : "buffer for lille til min-lot: spring over"
    alert("FTMO-QS · " + side + " " + syminfo.ticker + " · entry ≈ " + str.tostring(close, format.mintick) + " · STOP " + str.tostring(sStop, format.mintick) + " · " + lotsS + " · exit: close krydser SMA" + str.tostring(exitLen) + " eller efter " + str.tostring(maxBars) + " bars", alert.freq_once_per_bar_close)
if sigExit
    alert("FTMO-QS · LUK " + (exitWasLong ? "LONG " : "SHORT ") + syminfo.ticker + " nu (" + exitWhy + ")", alert.freq_once_per_bar_close)

// ─── Plots ──────────────────────────────────────────────────────────────────────
plot(meanMa, "SMA (middel)", color = color.new(C_MUTED, 30))
plot(exitMa, "SMA (exit)", color = color.new(C_WARN, 20))
plot(sPos != 0 ? sStop : na, "Stop", color = C_DN, style = plot.style_linebr, linewidth = 2)
bgcolor(upTrend ? color.new(C_UP, 94) : dnTrend ? color.new(C_DN, 94) : na, title = "Regime")
plotshape(sigEntryL, "Køb-signal", shape.triangleup, location.belowbar, C_UP, size = size.small)
plotshape(sigEntryS, "Salg-signal", shape.triangledown, location.abovebar, C_DN, size = size.small)
plotshape(sigExit, "Exit-signal", shape.xcross, location.abovebar, C_WARN, size = size.tiny)
plot(regime, "Regime-score", display = display.data_window)
plot(z, "Pullback z", display = display.data_window)

// ─── Dashboard ──────────────────────────────────────────────────────────────────
f_pos(string s) =>
    switch s
        "Øverst venstre"  => position.top_left
        "Nederst højre"   => position.bottom_right
        "Nederst venstre" => position.bottom_left
        => position.top_right

var table dash = table.new(f_pos(dashPos), 2, 17, bgcolor = C_BG, frame_color = C_BORDER, frame_width = 1, border_color = C_BORDER, border_width = 1)

// Middel ± standardfejl og t-værdi for R (kun visning)
f_meanSe(int n, float s1, float s2) =>
    float m  = n > 0 ? s1 / n : na
    float sd = n > 1 ? math.sqrt(math.max(s2 - n * m * m, 0.0) / (n - 1)) : na
    float se = n > 1 ? sd / math.sqrt(n) : na
    [m, se]

f_cell(int r, string k, string v, color vc, color bg) =>
    table.cell(dash, 0, r, k, text_color = C_MUTED, text_size = size.small, text_halign = text.align_left, bgcolor = bg)
    table.cell(dash, 1, r, v, text_color = vc, text_size = size.small, text_halign = text.align_right, bgcolor = bg)

// Strategier beregner kun på lukkede bars: når markedet er åbent, er sidste beregnede bar
// den før realtime-baren, så barstate.islast alene bliver aldrig sand.
if showDash and (barstate.islast or barstate.islastconfirmedhistory)
    f_cell(0, "FTMO-QS ${pineVersion(i)}", syminfo.ticker + " · " + timeframe.period, C_ACC, C_HEAD)

    string regTxt = na(regime) ? "n/a" : (regime >= 0 ? "+" : "") + str.tostring(regime, "0.00") + (upTrend ? " · OPTREND" : dnTrend ? " · NEDTREND" : " · neutral")
    f_cell(1, "Trend-regime", regTxt, upTrend ? C_UP : dnTrend ? C_DN : C_MUTED, C_BG)
    f_cell(2, "Pullback z", na(z) ? "n/a" : str.tostring(z, "0.00") + "  (grænse ±" + str.tostring(zIn, "0.0#") + ")", C_TXT, C_BG)

    string sigTxt = sigEntryL ? "▲ KØB ved åbning" : sigEntryS ? "▼ SÆLG ved åbning" : sigExit ? "✕ LUK nu (" + exitWhy + ")" : sPos > 0 ? "I LONG" : sPos < 0 ? "I SHORT" : "Afvent"
    color  sigCol = sigEntryL ? C_UP : sigEntryS ? C_DN : sigExit ? C_WARN : sPos != 0 ? C_ACC : C_MUTED
    f_cell(3, "Signal", sigTxt, sigCol, C_BG)

    string lvlKey = sPos != 0 ? "Stop" : "Trigger næste bar"
    string lvlTxt = sPos != 0 ? str.tostring(sStop, format.mintick) : upTrend ? "køb hvis close < " + str.tostring(nextLongTrig, format.mintick) : dnTrend ? "sælg hvis close > " + str.tostring(nextShortTrig, format.mintick) : "ingen (ingen trend)"
    f_cell(4, lvlKey, lvlTxt, C_TXT, C_BG)

    string lotTxt = lotsOk ? str.tostring(liveLots, "0.00") + " lot · risiko $" + str.tostring(liveRiskAct, "0.00") : "buffer for lille til min-lot"
    f_cell(5, "Lots (din konto)", lotTxt, lotsOk ? C_TXT : C_WARN, C_BG)
    f_cell(6, "Buffer over gulv", "$" + str.tostring(liveCush, "#,##0.00"), liveCush > 0 ? C_TXT : C_DN, C_BG)
    f_cell(7, "Mangler til target", "$" + str.tostring(liveNeed, "#,##0") + (na(needR) ? "" : "  ≈ " + str.tostring(needR, "0.0") + "R"), C_TXT, C_BG)

    f_cell(8, "BACKTEST · simulator", simMode, C_ACC, C_HEAD)
    float winPct = nTr > 0 ? 100.0 * nWin / nTr : na
    float avgR   = nTr > 0 ? sumR / nTr : na
    float pf     = grL > 0 ? grW / grL : na
    f_cell(9, "Handler · win-rate", str.tostring(nTr) + " · " + (na(winPct) ? "–" : str.tostring(winPct, "0") + "%"), C_TXT, C_BG)
    [mAll, seAll] = f_meanSe(nTr, sumR, sumR2)
    string erTxt = (na(avgR) ? "–" : (avgR >= 0 ? "+" : "") + str.tostring(avgR, "0.000") + "R") + (na(seAll) ? "" : " ± " + str.tostring(seAll, "0.000") + (seAll > 0 ? " · t " + str.tostring(mAll / seAll, "0.0") : "")) + " · PF " + (na(pf) ? "–" : str.tostring(pf, "0.00"))
    f_cell(10, "E[R] ± SE · t · PF", erTxt, na(avgR) ? C_MUTED : C_TXT, C_BG)
    int nCh = nPass + nFail
    f_cell(11, "Challenges pass / fail", str.tostring(nPass) + " / " + str.tostring(nFail) + (nCh > 0 ? "  (" + str.tostring(100.0 * nPass / nCh, "0") + "% pass)" : ""), C_TXT, C_BG)
    f_cell(12, "Gns. dage til pass", nPass > 0 ? str.tostring(sumDaysPass / nPass, "0") : "–", C_TXT, C_BG)
    float simPnl = simBal - acctSize
    f_cell(13, "Igangværende sim", (simPnl >= 0 ? "+$" : "-$") + str.tostring(math.abs(simPnl), "#,##0") + " · buffer $" + str.tostring(simBal - softFloor, "#,##0") + " · " + str.tostring((time - simStart) / 86400000.0, "0") + " d", C_TXT, C_BG)
    f_cell(14, "Seneste resultat", lastRes, C_TXT, C_BG)
    [mFw, seFw] = f_meanSe(nFw, sumFw, sumFw2)
    string fwTxt = str.tostring(nFw) + " handler" + (nFw > 0 ? " · " + (mFw >= 0 ? "+" : "") + str.tostring(mFw, "0.000") + "R" + (na(seFw) ? "" : " ± " + str.tostring(seFw, "0.000")) : "")
    f_cell(15, "FORWARD siden " + str.format_time(fwdStart, "dd-MM-yyyy", "UTC"), fwTxt, C_TXT, C_BG)
    f_cell(16, "Vol-kontekst (ATR, 1 år)", na(atrPct) ? "n/a" : "percentil " + str.tostring(atrPct, "0") + " · kun info", C_MUTED, C_BG)
`;
}

// ── FTMO-QS Scanner (alle par på én gang) ──────────────────────────────────
export function scannerScript(i: PineInput): string {
  const p = i.params;
  const a = i.account;
  const syms = i.symbols;
  const N = syms.length;
  const idx = syms.map((_, k) => k + 1);
  const head = header(i, `FTMO-QS Scanner · samme signal som FTMO-QS, for ${N} par på én gang`, [
    "· Én tabel med alle par (signal fra seneste LUKKEDE dag)",
    "· Backtest pr. par + portefølje med omkostning pr. par, swap pr. nat (onsdag ×3) og stop-slippage",
    "· Én alert dækker alle par: opret med \"Any alert() function call\"",
    "Læg den på et Daily-chart (fx OANDA:EURUSD, D). Tabellen vises i sit eget panel under chartet.",
  ]);
  const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - s.length));
  const symInputs = syms.map((s, k) => `${pad(`sym${k + 1}`, 5)} = input.symbol("OANDA:${s.sym}", "Par ${k + 1}", group = G_SYM)`).join("\n");
  const costCases = syms.map((s) => `        "${s.sym}" => ${fl(i.costPips[s.sym] ?? 0.8)}`).join("\n");
  const secLines = idx
    .map((k) => `[sg${k}, ps${k}, st${k}, zz${k}, rg${k}, c${k}, n${k}, w${k}, r${k}, gw${k}, gl${k}, vp${k}] = request.security(sym${k}, "D", f_engine(f_pip(sym${k}), f_costOf(sym${k})))`)
    .join("\n");
  const usdLines = idx.map((k) => `float u${k} = f_usd(sym${k})`).join("\n");
  // Ét request.currency_rate pr. valuta: N par + 7 opslag holder scanneren under TradingViews grænse på 40
  const quoteCcy = ["JPY", "CHF", "CAD", "GBP", "EUR", "AUD", "NZD"];
  const usdRateLines = quoteCcy.map((c) => `float usd${c} = request.currency_rate("${c}", "USD")`).join("\n");
  const usdCases = quoteCcy.map((c) => `        "${c}" => usd${c}`).join("\n");
  const msgExpr = idx.map((k) => `f_msg(sym${k}, sg${k}, st${k}, c${k}, u${k})`).join(" + ");
  const rowLines = idx
    .map((k) => `    f_row(${k}, sym${k}, sg${k}[k], ps${k}[k], st${k}[k], zz${k}[k], rg${k}[k], c${k}[k], u${k}[k], n${k}[k], w${k}[k], r${k}[k], gw${k}[k], gl${k}[k], vp${k}[k])`)
    .join("\n");
  const sum = (v: string, t: string) => `        ${t} ${pad(v + "All", 5)} = ${idx.map((k) => `${v}${k}[k]`).join(" + ")}`;
  const totalRow = N + 1;
  const bufferRow = N + 2;
  return String.raw`${head}
indicator("FTMO-QS Scanner", shorttitle = "FTMO-QS Scan", overlay = false)

// ─── Inputs ─────────────────────────────────────────────────────────────────────
G_SYM = "1 · Par (FX)"
${symInputs}

G_SIG = "2 · Signal (samme som FTMO-QS)"
lb1       = input.int(${int(p.lb1)},  "TSMOM-lookbacks", minval = 2, group = G_SIG, inline = "lb")
lb2       = input.int(${int(p.lb2)},  "",                minval = 2, group = G_SIG, inline = "lb")
lb3       = input.int(${int(p.lb3)}, "",                minval = 2, group = G_SIG, inline = "lb")
volLen    = input.int(${int(p.volLen)}, "Volatilitets-vindue", minval = 10, group = G_SIG)
regimeThr = input.float(${fl(p.regimeThr)}, "Regime-tærskel (0–1)", minval = 0.0, maxval = 1.0, step = 0.05, group = G_SIG)
meanLen   = input.int(${int(p.meanLen)}, "Middelværdi (SMA)", minval = 2, group = G_SIG)
zIn       = input.float(${fl(p.zIn)}, "Pullback-dybde (× ATR)", minval = 0.1, step = 0.25, group = G_SIG)
atrLen    = input.int(${int(p.atrLen)}, "ATR-længde", minval = 2, group = G_SIG)
stopAtr   = input.float(${fl(p.stopAtr)}, "Katastrofe-stop (× ATR)", minval = 0.5, step = 0.25, group = G_SIG)
exitLen   = input.int(${int(p.exitLen)}, "Exit: close krydser SMA", minval = 2, group = G_SIG)
maxBars   = input.int(${int(p.maxBars)}, "Tidsstop (bars)", minval = 1, group = G_SIG)

G_BT = "3 · Backtest"
showBt   = input.bool(true, "Vis backtest-kolonner", group = G_BT)
showVolP = input.bool(false, "Vis vol-percentil (ATR, 1 år · kun info)", group = G_BT, tooltip = "Ingen ekstra forespørgsler: beregnes i samme request.security som signalet. Påvirker ikke signaler.")
btStart  = input.time(timestamp("01 Jan 2004 00:00 +0000"), "Backtest fra", group = G_BT)
costPips = input.float(0.8, "Omkostning pr. side, ukendte par (pips)", minval = 0, step = 0.1, group = G_BT, tooltip = "Kendte par bruger terminalens omkostning pr. par.")
swapPips = input.float(${fl(i.swapPipsPerNight)}, "Swap pr. nat (pips, onsdag ×3)", minval = 0, step = 0.1, group = G_BT, tooltip = "Trækkes fra i begge retninger (konservativt).")
slipPips = input.float(${fl(i.stopSlipPips)}, "Ekstra slippage når stop rammes (pips)", minval = 0, step = 0.1, group = G_BT)

G_RK = "4 · Din konto & risiko"
liveBal    = input.float(${fl(+a.balance.toFixed(2))}, "Din balance nu ($)", group = G_RK, tooltip = "Opdatér efter hver lukket handel. En alert husker værdien fra da den blev oprettet.")
liveOpen   = input.float(0.0, "Risiko i åbne handler ($)", minval = 0, group = G_RK, tooltip = "Sum af $-tab til stop i dine åbne handler.")
acctSize   = input.float(${fl(a.acctSize)}, "Kontostørrelse ($)", minval = 100, group = G_RK)
maxLossPct = input.float(${fl(a.maxLossPct)}, "Max loss (%)", minval = 1, group = G_RK)
safetyUsd  = input.float(${fl(a.safetyUsd)}, "Sikkerhedsmargin over gulvet ($)", minval = 0, group = G_RK)
dayLossPct = input.float(${fl(a.dayLossPct)}, "Dagligt tabsloft (%)", minval = 1, group = G_RK, tooltip = "Samlet risiko holdes så lav, at alle åbne handler kan stoppe samme dag med 1R ekstra gap uden brud.")
kCush      = input.float(${fl(a.kCush * 100)}, "Risiko pr. handel (% af buffer)", minval = 1, maxval = 95, step = 1, group = G_RK) / 100.0
capPct     = input.float(${fl(a.capPct * 100)}, "Loft: maks risiko pr. handel (% af konto)", minval = 0.1, maxval = 5, step = 0.05, group = G_RK) / 100.0
useStress  = input.bool(${a.stressCap === false ? "false" : "true"}, "Gap-sikring: tål 1R gap ud over stop", group = G_RK)
fxLotUnits = input.float(${fl(a.lotUnits)}, "Enheder pr. lot", minval = 1, group = G_RK)
lotStep    = input.float(${fl(a.lotStep)}, "Lot-step", minval = 0.0001, group = G_RK)
dashPos    = input.string("Øverst højre", "Tabel-placering", options = ["Øverst højre", "Øverst venstre", "Nederst højre", "Nederst venstre"], group = G_RK)
txtPick    = input.string("${N > 12 ? "Lille" : "Normal"}", "Tekststørrelse", options = ["Normal", "Lille"], group = G_RK, tooltip = "Vælg Lille, hvis tabellen ikke kan være i panelet.")
txtSize    = txtPick == "Lille" ? size.tiny : size.small

// ─── Farver ─────────────────────────────────────────────────────────────────────
C_BG     = color.new(#0B1220, 0)
C_HEAD   = color.new(#1E293B, 0)
C_BORDER = #334155
C_TXT    = #E2E8F0
C_MUTED  = #94A3B8
C_UP     = #22C55E
C_DN     = #F43F5E
C_WARN   = #F59E0B
C_ACC    = #38BDF8

// ─── Signalmotor + backtest (kører i hvert pars egen daglige kontekst) ──────────
f_tanh(float x) =>
    float xc = math.max(math.min(x, 10.0), -10.0)
    float e2 = math.exp(2.0 * xc)
    (e2 - 1.0) / (e2 + 1.0)

// sig: 1 = køb, -1 = sælg, 2 = luk long, -2 = luk short, 0 = intet
f_engine(float pip, float costP) =>
    float cost  = costP * pip
    float swapC = swapPips * pip
    float slip  = slipPips * pip
    float r    = math.log(close / close[1])
    float vol  = ta.stdev(r, volLen)
    float t1   = f_tanh(math.log(close / close[lb1]) / (vol * math.sqrt(lb1)))
    float t2   = f_tanh(math.log(close / close[lb2]) / (vol * math.sqrt(lb2)))
    float t3   = f_tanh(math.log(close / close[lb3]) / (vol * math.sqrt(lb3)))
    float sc   = (t1 + t2 + t3) / 3.0
    float reg  = sc[1]
    float a    = ta.atr(atrLen)
    float m    = ta.sma(close, meanLen)
    float ex   = ta.sma(close, exitLen)
    float zz   = (close - m) / a
    float vp   = ta.percentrank(a, 252)
    bool  up   = not na(reg) and reg > regimeThr
    bool  dn   = not na(reg) and reg < -regimeThr
    bool  lS   = up and not na(zz) and zz < -zIn
    bool  sS   = dn and not na(zz) and zz > zIn
    var int   pos    = 0
    var int   fill   = 0
    var float stp    = na
    var float dist   = na
    var float entPx  = na
    var bool  cnt    = false
    var int   pendX  = 0
    var int   nights = 0
    var int   nT     = 0
    var int   nW     = 0
    var float sR     = 0.0
    var float gW     = 0.0
    var float gL     = 0.0
    int   sig    = 0
    bool  exited = false
    float rDone  = na
    // 1) Exit fra i går fyldes på dagens åbning
    if pendX != 0
        rDone := ((open - entPx) * pendX - 2.0 * cost - swapC * nights) / dist
        pendX := 0
    // 2) Entry fra i går fyldes på dagens åbning
    if pos != 0 and bar_index == fill
        entPx  := open
        cnt    := time >= btStart
        nights := 0
    // 3) Stop intradag, ellers exit-signal ved close
    if pos != 0 and bar_index >= fill
        bool hit = pos > 0 ? low <= stp : high >= stp
        if hit
            float px = pos > 0 ? math.min(open, stp) - slip : math.max(open, stp) + slip
            rDone := ((px - entPx) * pos - 2.0 * cost - swapC * nights) / dist
            pos   := 0
        else
            // Positionen holdes over dagens close: swap (onsdag tæller tre nætter)
            nights += dayofweek(time_close, "America/New_York") == dayofweek.wednesday ? 3 : 1
            bool mX = pos > 0 ? close > ex : close < ex
            bool tX = bar_index - fill >= maxBars
            if mX or tX
                sig    := pos > 0 ? 2 : -2
                exited := true
                pendX  := pos
                pos    := 0
    // 4) Nye signaler ved close
    if pos == 0 and not exited
        if lS
            pos  := 1
            fill := bar_index + 1
            dist := stopAtr * a
            stp  := close - dist
            sig  := 1
        else if sS
            pos  := -1
            fill := bar_index + 1
            dist := stopAtr * a
            stp  := close + dist
            sig  := -1
    // 5) Statistik
    if not na(rDone) and cnt
        nT += 1
        sR += rDone
        if rDone > 0
            nW += 1
            gW += rDone
        else
            gL -= rDone
    [sig, pos, stp, zz, reg, close, nT, nW, sR, gW, gL, vp]

f_pip(string sym) => str.contains(sym, "JPY") ? 0.01 : 0.0001

f_name(string sym) =>
    int p = str.pos(sym, ":")
    na(p) ? sym : str.substring(sym, p + 1)

// Omkostning pr. side (spread + kommission) pr. par — samme som terminalen
f_costOf(string sym) =>
    switch f_name(sym)
${costCases}
        => costPips

${secLines}

// ─── USD pr. prisenhed (quote-valuta → USD): ét opslag pr. valuta, uanset antal par ──
${usdRateLines}
f_usd(string sym) =>
    string q = str.substring(sym, str.length(sym) - 3)
    switch q
        "USD" => 1.0
${usdCases}
        => na

${usdLines}

// ─── Sizing (CPPI) ──────────────────────────────────────────────────────────────
float softFloor = acctSize - acctSize * maxLossPct / 100.0 + safetyUsd
float liveCush  = liveBal - softFloor - liveOpen
float stressHeat = useStress ? acctSize * (dayLossPct - ${STRESS_MARGIN_PCT}) / 100.0 / ${STRESS_STOP_R} : 1e15
float liveRisk  = math.max(0.0, math.min(kCush * liveCush, capPct * acctSize, stressHeat - liveOpen))

f_lots(float stp, float c, float usd) =>
    float rpl = math.abs(c - stp) * usd * fxLotUnits
    rpl > 0 ? math.floor(liveRisk / rpl / lotStep) * lotStep : na

// ─── Alert: én besked med alle signaler ved daglig close ────────────────────────
f_msg(string sym, int sg, float stp, float c, float usd) =>
    string nm      = f_name(sym)
    float  lots    = f_lots(stp, c, usd)
    string lotsTxt = not na(lots) and lots >= lotStep ? str.tostring(lots, "0.00") + " lot (risiko $" + str.tostring(lots * math.abs(c - stp) * usd * fxLotUnits, "0.00") + ")" : "buffer for lille: spring over"
    string out     = ""
    if sg == 1
        out := "▲ KØB " + nm + " · entry ≈ " + str.tostring(c, "#.#####") + " · STOP " + str.tostring(stp, "#.#####") + " · " + lotsTxt + "\n"
    else if sg == -1
        out := "▼ SÆLG " + nm + " · entry ≈ " + str.tostring(c, "#.#####") + " · STOP " + str.tostring(stp, "#.#####") + " · " + lotsTxt + "\n"
    else if sg == 2
        out := "✕ LUK LONG " + nm + "\n"
    else if sg == -2
        out := "✕ LUK SHORT " + nm + "\n"
    out

string msg = ${msgExpr}
if str.length(msg) > 0
    alert("FTMO-QS Scanner · balance $" + str.tostring(liveBal, "0.00") + " · maks ${a.maxOpen} åbne, én pr. valuta i samme retning\n" + msg, alert.freq_once_per_bar_close)

plot(close, "Close", display = display.none)

// ─── Tabel ──────────────────────────────────────────────────────────────────────
f_pos(string s) =>
    switch s
        "Øverst venstre"  => position.top_left
        "Nederst højre"   => position.bottom_right
        "Nederst venstre" => position.bottom_left
        => position.top_right

var table scan = table.new(f_pos(dashPos), 11, ${N + 3}, bgcolor = C_BG, frame_color = C_BORDER, frame_width = 1, border_color = C_BORDER, border_width = 1)

f_cell(int col, int row, string t, color tc, color bg) =>
    table.cell(scan, col, row, t, text_color = tc, text_size = txtSize, text_halign = col == 0 ? text.align_left : text.align_right, bgcolor = bg)

f_stats(int row, int n, int w, float sr, float gw, float gl, color bg) =>
    float er = n > 0 ? sr / n : na
    float pf = gl > 0 ? gw / gl : na
    f_cell(6, row, str.tostring(n), C_TXT, bg)
    f_cell(7, row, n > 0 ? str.tostring(100.0 * w / n, "0") + "%" : "–", C_TXT, bg)
    f_cell(8, row, na(er) ? "–" : (er >= 0 ? "+" : "") + str.tostring(er, "0.000") + "R", na(er) ? C_MUTED : er > 0 ? C_UP : C_DN, bg)
    f_cell(9, row, na(pf) ? "–" : str.tostring(pf, "0.00"), na(pf) ? C_MUTED : pf > 1 ? C_UP : C_DN, bg)

f_row(int row, string sym, int sg, int ps, float stp, float zz, float rg, float c, float usd, int n, int w, float sr, float gw, float gl, float vp) =>
    string trTxt = na(rg) ? "n/a" : rg > regimeThr ? "OP" : rg < -regimeThr ? "NED" : "neutral"
    color  trCol = na(rg) ? C_MUTED : rg > regimeThr ? C_UP : rg < -regimeThr ? C_DN : C_MUTED
    string sTxt  = sg == 1 ? "▲ KØB" : sg == -1 ? "▼ SÆLG" : sg == 2 ? "✕ LUK long" : sg == -2 ? "✕ LUK short" : ps > 0 ? "i long" : ps < 0 ? "i short" : "afvent"
    color  sCol  = sg == 1 ? C_UP : sg == -1 ? C_DN : sg == 2 or sg == -2 ? C_WARN : ps != 0 ? C_ACC : C_MUTED
    bool   isNew = sg == 1 or sg == -1
    float  lots  = isNew ? f_lots(stp, c, usd) : na
    float  rUsd  = isNew ? nz(lots) * math.abs(c - stp) * usd * fxLotUnits : na
    string lTxt  = isNew ? (not na(lots) and lots >= lotStep ? str.tostring(lots, "0.00") + " · $" + str.tostring(rUsd, "0.00") : "for lille") : "–"
    string stTxt = ps != 0 ? str.tostring(stp, "#.#####") : "–"
    f_cell(0, row, f_name(sym), C_TXT, C_BG)
    f_cell(1, row, trTxt, trCol, C_BG)
    f_cell(2, row, na(zz) ? "–" : str.tostring(zz, "0.00"), C_TXT, C_BG)
    f_cell(3, row, sTxt, sCol, C_BG)
    f_cell(4, row, stTxt, C_TXT, C_BG)
    f_cell(5, row, lTxt, isNew ? C_TXT : C_MUTED, C_BG)
    if showBt
        f_stats(row, n, w, sr, gw, gl, C_BG)
    if showVolP
        f_cell(10, row, na(vp) ? "–" : str.tostring(vp, "0"), vp > 90 ? C_WARN : C_MUTED, C_BG)

if barstate.islast
    // Vis seneste LUKKEDE dag: det er dén, signalerne handles på
    int k = barstate.isconfirmed ? 0 : 1
    f_cell(0, 0, "Par", C_ACC, C_HEAD)
    f_cell(1, 0, "Trend", C_ACC, C_HEAD)
    f_cell(2, 0, "z", C_ACC, C_HEAD)
    f_cell(3, 0, "Signal", C_ACC, C_HEAD)
    f_cell(4, 0, "Stop", C_ACC, C_HEAD)
    f_cell(5, 0, "Lots · risiko", C_ACC, C_HEAD)
    if showBt
        f_cell(6, 0, "Handler", C_ACC, C_HEAD)
        f_cell(7, 0, "Win", C_ACC, C_HEAD)
        f_cell(8, 0, "E[R]", C_ACC, C_HEAD)
        f_cell(9, 0, "PF", C_ACC, C_HEAD)
    if showVolP
        f_cell(10, 0, "Vol-pct", C_ACC, C_HEAD)
${rowLines}
    if showBt
${sum("n", "int  ")}
${sum("w", "int  ")}
${sum("r", "float")}
${sum("gw", "float")}
${sum("gl", "float")}
        f_cell(0, ${totalRow}, "PORTEFØLJE", C_ACC, C_HEAD)
        f_cell(1, ${totalRow}, "", C_TXT, C_HEAD)
        f_cell(2, ${totalRow}, "", C_TXT, C_HEAD)
        f_cell(3, ${totalRow}, "", C_TXT, C_HEAD)
        f_cell(4, ${totalRow}, "", C_TXT, C_HEAD)
        f_cell(5, ${totalRow}, "", C_TXT, C_HEAD)
        f_stats(${totalRow}, nAll, wAll, rAll, gwAll, glAll, C_HEAD)
    f_cell(0, ${bufferRow}, "Buffer", C_MUTED, C_HEAD)
    f_cell(1, ${bufferRow}, "$" + str.tostring(liveCush, "#,##0.00"), liveCush > 0 ? C_TXT : C_DN, C_HEAD)
    f_cell(2, ${bufferRow}, "Risiko", C_MUTED, C_HEAD)
    f_cell(3, ${bufferRow}, "$" + str.tostring(liveRisk, "#,##0.00"), C_TXT, C_HEAD)
    f_cell(4, ${bufferRow}, "Balance", C_MUTED, C_HEAD)
    f_cell(5, ${bufferRow}, "$" + str.tostring(liveBal, "#,##0"), C_TXT, C_HEAD)
    f_cell(6, ${bufferRow}, "Version", C_MUTED, C_HEAD)
    f_cell(7, ${bufferRow}, "${pineVersion(i)}", C_MUTED, C_HEAD)
`;
}

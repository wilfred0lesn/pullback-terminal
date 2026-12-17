//+------------------------------------------------------------------+
//| FTMO-QS.mq5                                                      |
//| One expert, many pairs. Port of FTMO-QS / FTMO-QS Scanner        |
//| v2.5-13zsk (Pine v6, generated 2026-12-08).                      |
//|                                                                  |
//| Rounds 1-5 found no proven edge. Do not treat a backtest as one. |
//| Default mode is SIGNAL_ONLY. In that mode the order wrappers     |
//| never call Buy, Sell, PositionModify or PositionClose.           |
//| AUTO on a live account is refused unless AllowLive is set.       |
//|                                                                  |
//| The daily decision uses the bar that closed at 17:00 New York    |
//| and is sent on the first tick at or after 18:00 New York.        |
//| Nothing is sent during 17:00-18:00 New York, including a         |
//| loss-guard flatten.                                              |
//|                                                                  |
//| Design: one chart scans the symbol list. Portfolio rules (max    |
//| open trades, one currency-direction) need a single decision.     |
//| A second instance on the same account stands down.               |
//+------------------------------------------------------------------+
#property copyright   "FTMO-QS"
#property version     "1.10"
#property description "FTMO-QS C1 trend-pullback. Default is SIGNAL_ONLY: no orders."
#property description "Rounds 1-5 found no proven edge. Hard stop goes with every live order."
#property description "Decides after 18:00 New York. Sends nothing from 17:00 to 18:00."

#include "Engine.mqh"
#include "Sizing.mqh"
#include "Guard.mqh"
#include "Symbols.mqh"
#include "Session.mqh"
#include <Trade/Trade.mqh>

enum ENUM_QS_MODE
{
   QS_SIGNAL_ONLY = 0, // SIGNAL_ONLY
   QS_CONFIRM     = 1, // CONFIRM
   QS_AUTO        = 2  // AUTO
};

input group "1. Signal (C1, trend-pullback)"
input int    InpLb1        = 20;    // TSMOM lookback 1
input int    InpLb2        = 60;    // TSMOM lookback 2
input int    InpLb3        = 120;   // TSMOM lookback 3
input int    InpVolLen     = 60;    // Volatility window
input double InpRegimeThr  = 0.3;   // Regime threshold (0-1)
input int    InpMeanLen    = 10;    // Pullback SMA
input double InpZIn        = 1.5;   // Pullback depth (x ATR)
input int    InpAtrLen     = 20;    // ATR length
input double InpStopAtr    = 2.0;   // Catastrophe stop (x ATR)
input int    InpExitLen    = 7;     // Exit when close crosses SMA
input int    InpMaxBars    = 10;    // Time stop (bars)

input group "2. Risk and sizing (CPPI)"
input double InpAcctSize          = 10000.0; // Account size ($)
input double InpTargetPct         = 5.0;     // Profit target (%, 0 disables)
input double InpMaxLossPct        = 10.0;    // Max loss (% of account size)
input double InpDayLossPct        = 5.0;     // Max daily loss (% of account size)
input double InpSafetyUsd         = 15.0;    // Safety margin above the floor ($)
input double InpTpBufferUsd       = 5.0;     // Target buffer ($)
input double InpKCushPct          = 67.0;    // Risk per trade (% of buffer)
input double InpCapPct            = 3.0;     // Cap (% of account size)
input bool   InpUseStress         = false;   // Gap stress cap (Pine useStress)
input double InpMaxLeverage       = 10.0;    // Max notional / equity
input double InpLotStep           = 0.01;    // Lot step (broker step wins if coarser)
input int    InpMaxOpen           = 1;       // Max open trades
input bool   InpOnePerCurrency    = true;    // One open trade per currency per direction
input bool   InpUsePassTarget     = true;    // Attach the verification target as a TP
input bool   InpCloseOnPass       = true;    // Close when equity reaches the target
input bool   InpReduceLotsOnGap   = true;    // Shrink lots if the fill is farther from the stop
input double InpBalanceOverride   = 0.0;     // Sizing balance (0 = use the account)
input double InpDayStartOverride  = 0.0;     // Day-start balance (0 = reconstruct)
input double InpDefaultCostPips   = 0.8;     // Cost/side for pairs not in the table

input group "3. FTMO guard"
input bool   InpFlattenOnGuard = true;  // Flatten before a daily or max-loss breach
input bool   InpFlattenAll     = false; // Also flatten positions this EA did not open

input group "4. Execution"
input ENUM_QS_MODE InpMode              = QS_SIGNAL_ONLY; // Mode
input bool         InpAllowLive         = false;          // Allow AUTO on a non-demo account
input int          InpMagic             = 20261208;       // Magic number
input int          InpDeviationPoints   = 30;             // Max slippage (points)
input int          InpMaxEntryDelayMin  = 120;            // Send entries only this long after 18:00 New York
input int          InpConfirmTimeoutMin = 30;             // CONFIRM button timeout (minutes)
input int          InpTimerSec          = 10;             // Guard timer (seconds)
input int          InpHistoryBars       = 8000;           // New York daily bars to replay (built from H1)
input bool         InpFileLog           = true;           // Write MQL5/Files/FTMO-QS.log

input group "5. Symbols"
input string InpSymbols =
   "EURUSD,GBPUSD,USDJPY,AUDUSD,USDCAD,USDCHF,NZDUSD,EURJPY,GBPJPY,EURGBP,EURCHF,EURAUD,EURCAD,GBPCHF,GBPAUD,AUDNZD,AUDJPY,CADJPY,CHFJPY,NZDJPY"; // Pairs
input string InpSuffix           = "";    // Broker suffix, e.g. .m or +
input bool   InpChartSymbolOnly  = false; // Ignore the list and use this chart only

struct Sym
{
   string base;
   string name;
};

struct Cand
{
   int      index;
   string   base;
   string   name;
   int      dir;
   double   stop;
   double   dist;
   double   signalClose;
   double   costR;
   datetime barTime;
};

struct Expo
{
   int    count;
   double balRisk;
   double eqRisk;
};

struct SizeOut
{
   bool   ok;
   double lots;
   double entry;
   double sl;
   double tp;
   double risk;
   string why;
};

struct Pending
{
   bool     active;
   string   name;
   string   base;
   int      dir;
   double   stop;
   double   signalClose;
   datetime barTime;
   datetime expires;
};

CTrade   g_trade;
Sym      g_syms[];
int      g_nsym = 0;
string   g_ref;
ENUM_QS_MODE g_mode = QS_SIGNAL_ONLY;
bool     g_owner = false;
bool     g_refused = false;
int      g_lastClosedYmd = 0;
bool     g_waitLogged = false;
bool     g_rollLogged = false;
int      g_dayYmd = 0;
double   g_dayStart = -1.0;
int      g_overrideYmd = 0;
datetime g_lastGuard = 0;
datetime g_lastFlatten = 0;
bool     g_guardLatched = false;
bool     g_passed = false;
ulong    g_nakedTicket = 0;
datetime g_nakedTry = 0;
Pending  g_pend;
string   g_status = "starting";

string Gv(const string tail)
{
   return StringFormat("FTMOQS.%I64d.%s", (long)AccountInfoInteger(ACCOUNT_LOGIN), tail);
}

string ModeName(const ENUM_QS_MODE mode)
{
   if(mode == QS_AUTO) return "AUTO";
   if(mode == QS_CONFIRM) return "CONFIRM";
   return "SIGNAL_ONLY";
}

bool IsDemoAccount()
{
   long m = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   return (m == ACCOUNT_TRADE_MODE_DEMO || m == ACCOUNT_TRADE_MODE_CONTEST);
}

bool TradingMode()
{
   return (g_mode == QS_AUTO || g_mode == QS_CONFIRM);
}

// Last line of defence. SIGNAL_ONLY and the New York rollover hour never reach CTrade.
bool MayTouchOrder(const string what)
{
   if(g_mode == QS_SIGNAL_ONLY)
   {
      LogLine("SIGNAL_ONLY: " + what + " not sent.");
      return false;
   }
   if(g_mode != QS_AUTO && g_mode != QS_CONFIRM)
   {
      LogLine(what + " not sent.");
      return false;
   }
   if(NyRollover(NowUtc()))
   {
      LogLine("17:00-18:00 New York: " + what + " not sent.");
      return false;
   }
   return true;
}

void LogLine(const string msg)
{
   Print("FTMO-QS ", msg);
   if(!InpFileLog)
      return;
   int h = FileOpen("FTMO-QS.log", FILE_READ | FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
   if(h == INVALID_HANDLE)
      return;
   FileSeek(h, 0, SEEK_END);
   FileWriteString(h, TimeToString(TimeCurrent(), TIME_DATE | TIME_SECONDS) + "  " + msg + "\r\n");
   FileClose(h);
}

void Notify(const string msg)
{
   LogLine(msg);
   Alert(msg);
   string push = msg;
   if(StringLen(push) > 240)
      push = StringSubstr(push, 0, 240);
   SendNotification(push);
}

string Px(const string sym, const double price)
{
   return DoubleToString(price, (int)SymbolInfoInteger(sym, SYMBOL_DIGITS));
}

void ResolveMode()
{
   g_mode = InpMode;
   if(g_mode == QS_CONFIRM && MQLInfoInteger(MQL_TESTER))
   {
      g_mode = QS_SIGNAL_ONLY;
      LogLine("CONFIRM has no click in the tester. Running SIGNAL_ONLY.");
   }
   if(g_mode == QS_AUTO && !IsDemoAccount() && !InpAllowLive)
   {
      g_mode = QS_SIGNAL_ONLY;
      if(!g_refused)
      {
         g_refused = true;
         Notify("FTMO-QS AUTO refused: this is not a demo account and AllowLive is false.");
      }
   }
}

void RefreshOwnership()
{
   string key = Gv("lock");
   string hb = Gv("hb");
   double owner = GlobalVariableCheck(key) ? GlobalVariableGet(key) : 0.0;
   datetime beat = GlobalVariableCheck(hb) ? (datetime)GlobalVariableGet(hb) : 0;
   bool foreign = (owner != 0.0 && MathAbs(owner - (double)ChartID()) > 0.5 && (TimeCurrent() - beat) < 90);
   if(foreign)
   {
      if(g_owner)
         LogLine("Another chart holds this account. This instance will not trade or alert.");
      g_owner = false;
      g_status = "standing down; another instance is active";
      return;
   }
   GlobalVariableSet(key, (double)ChartID());
   GlobalVariableSet(hb, (double)TimeCurrent());
   g_owner = true;
}

string GuessBase(const string sym)
{
   string known[];
   int n = SplitBases("EURUSD,GBPUSD,USDJPY,AUDUSD,USDCAD,USDCHF,NZDUSD,EURJPY,GBPJPY,EURGBP,EURCHF,EURAUD,EURCAD,GBPCHF,GBPAUD,AUDNZD,AUDJPY,CADJPY,CHFJPY,NZDJPY", known);
   string up = sym;
   StringToUpper(up);
   for(int i = 0; i < n; i++)
   {
      if(StringFind(up, known[i]) == 0)
         return known[i];
   }
   string letters = "";
   int len = StringLen(up);
   for(int i = 0; i < len && StringLen(letters) < 6; i++)
   {
      ushort ch = StringGetCharacter(up, i);
      if(ch >= 'A' && ch <= 'Z')
         letters += CharToString((uchar)ch);
      else if(StringLen(letters) > 0)
         break;
   }
   return letters;
}

string BaseOf(const string sym)
{
   for(int i = 0; i < g_nsym; i++)
   {
      if(g_syms[i].name == sym)
         return g_syms[i].base;
   }
   string up = sym;
   StringToUpper(up);
   for(int i = 0; i < g_nsym; i++)
   {
      if(StringFind(up, g_syms[i].base) == 0)
         return g_syms[i].base;
   }
   return GuessBase(sym);
}

bool LoadSymbols()
{
   string bases[];
   int n = 0;
   if(InpChartSymbolOnly)
   {
      string b = GuessBase(_Symbol);
      if(StringLen(b) < 6)
      {
         LogLine("Cannot read a 6-letter pair from the chart symbol " + _Symbol);
         return false;
      }
      ArrayResize(bases, 1);
      bases[0] = b;
      n = 1;
   }
   else
      n = SplitBases(InpSymbols, bases);

   ArrayResize(g_syms, n);
   g_nsym = 0;
   for(int i = 0; i < n; i++)
   {
      string resolved = "";
      if(InpChartSymbolOnly)
         resolved = _Symbol;
      else
         resolved = ResolveSymbol(bases[i], InpSuffix);
      if(resolved == "")
      {
         LogLine("No broker symbol for " + bases[i] + ". It will not be scanned.");
         continue;
      }
      g_syms[g_nsym].base = bases[i];
      g_syms[g_nsym].name = resolved;
      g_nsym++;
      LogLine("Symbol " + bases[i] + " -> " + resolved);
   }
   ArrayResize(g_syms, g_nsym);
   if(g_nsym < 1)
      return false;
   g_ref = g_syms[0].name;
   for(int i = 0; i < g_nsym; i++)
   {
      if(g_syms[i].name == _Symbol)
      {
         g_ref = _Symbol;
         break;
      }
   }
   return true;
}

double SizingBalance()
{
   if(InpBalanceOverride > 0.0)
      return InpBalanceOverride;
   return AccountInfoDouble(ACCOUNT_BALANCE);
}

double ReconstructDayStart()
{
   datetime nowUtc = NowUtc();
   datetime from = UtcToServer(PragueMidnightUtc(nowUtc));
   if(from > TimeCurrent())
      from = TimeCurrent();
   if(!HistorySelect(from, TimeCurrent()))
      return -1.0;
   double delta = 0.0;
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0)
         continue;
      delta += HistoryDealGetDouble(ticket, DEAL_PROFIT);
      delta += HistoryDealGetDouble(ticket, DEAL_SWAP);
      delta += HistoryDealGetDouble(ticket, DEAL_COMMISSION);
   }
   return AccountInfoDouble(ACCOUNT_BALANCE) - delta;
}

void EnsureDayStart()
{
   int ymd = PragueYmd(NowUtc());
   if(ymd == g_dayYmd && g_dayStart > 0.0)
      return;
   double start = -1.0;
   if(InpDayStartOverride > 0.0 && g_overrideYmd == ymd)
      start = InpDayStartOverride;
   else
      start = ReconstructDayStart();
   g_dayYmd = ymd;
   if(start <= 0.0)
   {
      g_dayStart = -1.0;
      LogLine("Day-start balance is unknown. New entries stay blocked.");
      return;
   }
   g_dayStart = start;
   GlobalVariableSet(Gv("daystart"), start);
   GlobalVariableSet(Gv("dayymd"), (double)ymd);
   datetime reset = UtcToServer(PragueMidnightUtc(NowUtc()));
   LogLine(StringFormat("Prague day %d start balance %.2f. Daily reset %s server.",
                        ymd, start, TimeToString(reset, TIME_DATE | TIME_MINUTES)));
}

void EngineInputs(EngineParams &p)
{
   p.lb1 = InpLb1;
   p.lb2 = InpLb2;
   p.lb3 = InpLb3;
   p.volLen = InpVolLen;
   p.meanLen = InpMeanLen;
   p.atrLen = InpAtrLen;
   p.exitLen = InpExitLen;
   p.maxBars = InpMaxBars;
   p.regimeThr = InpRegimeThr;
   p.zIn = InpZIn;
   p.stopAtr = InpStopAtr;
}

bool CcyHas(const string &arr[], const int n, const string v)
{
   for(int i = 0; i < n; i++)
   {
      if(arr[i] == v)
         return true;
   }
   return false;
}

void AddCcy(string &arr[], int &n, const string v)
{
   if(v == "" || CcyHas(arr, n, v))
      return;
   ArrayResize(arr, n + 1);
   arr[n] = v;
   n++;
}

ulong FindOur(const string sym, double &sl, double &vol, long &ptype)
{
   sl = 0.0;
   vol = 0.0;
   ptype = -1;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk))
         continue;
      if(PositionGetString(POSITION_SYMBOL) != sym)
         continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != (ulong)InpMagic)
         continue;
      sl = PositionGetDouble(POSITION_SL);
      vol = PositionGetDouble(POSITION_VOLUME);
      ptype = PositionGetInteger(POSITION_TYPE);
      return tk;
   }
   return 0;
}

int CountOur()
{
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk))
         continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) == (ulong)InpMagic)
         n++;
   }
   return n;
}

void ScanExpo(Expo &ex, string &longs[], int &nLong, string &shorts[], int &nShort)
{
   ex.count = 0;
   ex.balRisk = 0.0;
   ex.eqRisk = 0.0;
   ArrayResize(longs, 0);
   ArrayResize(shorts, 0);
   nLong = 0;
   nShort = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk))
         continue;
      ex.count++;
      string sym = PositionGetString(POSITION_SYMBOL);
      long ptype = PositionGetInteger(POSITION_TYPE);
      int dir = (ptype == POSITION_TYPE_BUY ? 1 : -1);
      string bought, sold;
      CurrencyLegs(BaseOf(sym), dir, bought, sold);
      AddCcy(longs, nLong, bought);
      AddCcy(shorts, nShort, sold);

      double sl = PositionGetDouble(POSITION_SL);
      double vol = PositionGetDouble(POSITION_VOLUME);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);
      if(sl <= 0.0 || vol <= 0.0)
      {
         ex.balRisk += 1.0e12;
         ex.eqRisk += 1.0e12;
         continue;
      }
      ENUM_ORDER_TYPE otype = (dir > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
      double cur = (dir > 0 ? SymbolInfoDouble(sym, SYMBOL_BID) : SymbolInfoDouble(sym, SYMBOL_ASK));
      double pBal = 0.0;
      double pEq = 0.0;
      if(OrderCalcProfit(otype, sym, vol, openPx, sl, pBal) && pBal < 0.0)
         ex.balRisk += -pBal;
      if(cur > 0.0 && OrderCalcProfit(otype, sym, vol, cur, sl, pEq) && pEq < 0.0)
         ex.eqRisk += -pEq;
   }
}

double LotStepOf(const string sym)
{
   double symStep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   double step = InpLotStep;
   if(step <= 0.0)
      step = symStep;
   if(symStep > step)
      step = symStep;
   if(step <= 0.0)
      step = 0.01;
   return step;
}

int VolDigits(const double step)
{
   int d = 0;
   double x = step;
   while(d < 8 && MathAbs(x - MathRound(x)) > 1.0e-8)
   {
      x *= 10.0;
      d++;
   }
   return d;
}

double NormPx(const string sym, const double price)
{
   double tick = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   if(tick <= 0.0)
      return NormalizeDouble(price, digits);
   return NormalizeDouble(MathRound(price / tick) * tick, digits);
}

ENUM_ORDER_TYPE_FILLING FillByIndex(const string sym, const int index, int &count)
{
   long mask = SymbolInfoInteger(sym, SYMBOL_FILLING_MODE);
   ENUM_ORDER_TYPE_FILLING prefs[3];
   int n = 0;
   if((mask & SYMBOL_FILLING_IOC) == SYMBOL_FILLING_IOC)
      prefs[n++] = ORDER_FILLING_IOC;
   if((mask & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK)
      prefs[n++] = ORDER_FILLING_FOK;
   prefs[n++] = ORDER_FILLING_RETURN;
   count = n;
   if(index < 0 || index >= n)
      return ORDER_FILLING_RETURN;
   return prefs[index];
}

void PrepTrade(const string sym)
{
   g_trade.SetExpertMagicNumber((ulong)InpMagic);
   g_trade.SetDeviationInPoints(InpDeviationPoints);
   g_trade.SetAsyncMode(false);
   int count = 0;
   g_trade.SetTypeFilling(FillByIndex(sym, 0, count));
}

bool GuardOn()
{
   if(g_passed)
      return true;
   if(g_dayStart <= 0.0)
      return true;
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   return GuardBlocks(equity, g_dayStart, InpAcctSize, InpMaxLossPct, InpDayLossPct, InpSafetyUsd);
}

bool SizeEntry(const string sym, const int dir, const double signalClose, const double stop,
               const double openBal, const double openEq, SizeOut &o)
{
   o.ok = false;
   o.lots = 0.0;
   o.entry = 0.0;
   o.sl = 0.0;
   o.tp = 0.0;
   o.risk = 0.0;
   o.why = "";

   bool isBuy = (dir > 0);
   double bid = SymbolInfoDouble(sym, SYMBOL_BID);
   double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0)
   {
      o.why = "no quote";
      return false;
   }
   long tradeMode = SymbolInfoInteger(sym, SYMBOL_TRADE_MODE);
   if(tradeMode != SYMBOL_TRADE_MODE_FULL)
   {
      o.why = "market is not open for a new order";
      return false;
   }

   double entry = isBuy ? ask : bid;
   double planned = MathAbs(signalClose - stop);
   double actual = isBuy ? (entry - stop) : (stop - entry);
   if(planned <= 0.0)
   {
      o.why = "stop distance is zero";
      return false;
   }
   if(actual <= 0.0)
   {
      o.why = "price is already through the stop";
      return false;
   }
   double eff = planned;
   if(InpReduceLotsOnGap && actual > planned)
      eff = actual;

   int stops = (int)SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL);
   int freeze = (int)SymbolInfoInteger(sym, SYMBOL_TRADE_FREEZE_LEVEL);
   double point = SymbolInfoDouble(sym, SYMBOL_POINT);
   if(point <= 0.0)
      point = 0.0;
   double minDist = (double)(stops > freeze ? stops : freeze) * point;
   if(minDist > 0.0 && actual + point * 0.5 < minDist)
   {
      o.why = "stop is inside the broker minimum distance";
      return false;
   }

   ENUM_ORDER_TYPE otype = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   double stepPx = 0.01;
   if(entry < 0.05)
      stepPx = entry * 0.1;
   double target = isBuy ? entry + stepPx : entry - stepPx;
   double profit = 0.0;
   if(!OrderCalcProfit(otype, sym, 1.0, entry, target, profit) || profit == 0.0)
   {
      o.why = "cannot convert the stop into account currency";
      return false;
   }
   double usdPer = MathAbs(profit) / stepPx;
   double notional = entry * usdPer;
   if(usdPer <= 0.0 || notional <= 0.0)
   {
      o.why = "cannot convert the stop into account currency";
      return false;
   }

   if(g_dayStart <= 0.0)
   {
      o.why = "day-start balance is unknown";
      return false;
   }
   double balance = SizingBalance();
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double pine = RiskUsd(balance, g_dayStart, openBal, InpAcctSize, InpMaxLossPct, InpDayLossPct,
                          InpSafetyUsd, InpKCushPct / 100.0, InpCapPct / 100.0, InpUseStress);
   double room = EquityRiskRoom(equity, openEq, g_dayStart, InpAcctSize, InpMaxLossPct,
                                 InpDayLossPct, InpSafetyUsd);
   double risk = pine;
   if(room < risk)
      risk = room;
   if(risk <= 0.0)
   {
      o.why = "risk budget is zero";
      return false;
   }

   double raw = risk / (eff * usdPer);
   double lev = InpMaxLeverage * MathMax(equity, 0.0) / notional;
   double step = LotStepOf(sym);
   double lots = FloorLots(raw, lev, step);
   double maxLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   if(maxLot > 0.0 && lots > maxLot)
      lots = FloorLots(maxLot, maxLot, step);
   lots = NormalizeDouble(lots, VolDigits(step));
   double minLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   if(lots <= 0.0 || lots + 1.0e-8 < minLot)
   {
      o.why = "buffer is below the minimum lot";
      return false;
   }

   double margin = 0.0;
   if(!OrderCalcMargin(otype, sym, lots, entry, margin))
   {
      o.why = "cannot calculate margin";
      return false;
   }
   if(margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE))
   {
      o.why = "not enough free margin";
      return false;
   }

   double sl = NormPx(sym, stop);
   if(isBuy && sl >= bid)
   {
      o.why = "stop is not below the bid";
      return false;
   }
   if(!isBuy && sl <= ask)
   {
      o.why = "stop is not above the ask";
      return false;
   }
   double mktGap = isBuy ? (bid - sl) : (sl - ask);
   if(minDist > 0.0 && mktGap < minDist)
   {
      o.why = "stop is inside the broker minimum distance";
      return false;
   }
   double riskDist = isBuy ? (entry - sl) : (sl - entry);
   if(riskDist <= 0.0)
   {
      o.why = "stop is not beyond the fill price";
      return false;
   }

   double tp = 0.0;
   if(InpUsePassTarget && InpTargetPct > 0.0)
   {
      double need = InpAcctSize * (1.0 + InpTargetPct / 100.0) + InpTpBufferUsd - balance;
      double usdPerPx = usdPer * lots;
      if(need > 0.0 && usdPerPx > 0.0)
      {
         double tpDist = need / usdPerPx;
         tp = NormPx(sym, isBuy ? entry + tpDist : entry - tpDist);
         double tpGap = isBuy ? (tp - ask) : (bid - tp);
         if(tpGap <= minDist)
            tp = 0.0;
      }
   }

   o.ok = true;
   o.lots = lots;
   o.entry = entry;
   o.sl = sl;
   o.tp = tp;
   o.risk = lots * riskDist * usdPer;
   return true;
}

string Ticket(const string sym, const string side, const SizeOut &o, const string note)
{
   string tp = (o.tp > 0.0 ? (" TP " + Px(sym, o.tp)) : "");
   return StringFormat("FTMO-QS %s %s lots %s entry %s SL %s%s risk $%.2f [%s]",
                        side, sym, DoubleToString(o.lots, 2), Px(sym, o.entry), Px(sym, o.sl),
                        tp, o.risk, note);
}

bool SendMarket(const bool isBuy, const string sym, const double lots, const double sl, const double tp)
{
   if(!MayTouchOrder(isBuy ? "Buy" : "Sell"))
      return false;
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
   {
      LogLine("Algo Trading is off. No order sent.");
      return false;
   }
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
   {
      LogLine("This account is not allowed to trade.");
      return false;
   }
   g_trade.SetExpertMagicNumber((ulong)InpMagic);
   g_trade.SetDeviationInPoints(InpDeviationPoints);
   g_trade.SetAsyncMode(false);
   int count = 0;
   FillByIndex(sym, 0, count);
   for(int i = 0; i < count; i++)
   {
      g_trade.SetTypeFilling(FillByIndex(sym, i, count));
      ResetLastError();
      bool ok = false;
      if(isBuy)
         ok = g_trade.Buy(lots, sym, 0.0, sl, tp, "FTMO-QS");
      else
         ok = g_trade.Sell(lots, sym, 0.0, sl, tp, "FTMO-QS");
      if(ok)
         return true;
      uint rc = g_trade.ResultRetcode();
      LogLine(StringFormat("Rejected %s %s %u %s", sym, isBuy ? "BUY" : "SELL",
                           rc, g_trade.ResultRetcodeDescription()));
      if(rc != TRADE_RETCODE_INVALID_FILL)
         return false;
   }
   return false;
}

bool CloseTicket(const string sym, const ulong ticket)
{
   if(!MayTouchOrder("Close"))
      return false;
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
   {
      LogLine("Algo Trading is off. Close not sent.");
      return false;
   }
   g_trade.SetExpertMagicNumber((ulong)InpMagic);
   g_trade.SetDeviationInPoints(InpDeviationPoints);
   g_trade.SetAsyncMode(false);
   int count = 0;
   FillByIndex(sym, 0, count);
   for(int attempt = 0; attempt < count; attempt++)
   {
      int n = 0;
      g_trade.SetTypeFilling(FillByIndex(sym, attempt, n));
      if(g_trade.PositionClose(ticket))
         return true;
      uint rc = g_trade.ResultRetcode();
      if(rc != TRADE_RETCODE_INVALID_FILL)
         break;
   }
   LogLine("Close failed " + sym + " " + g_trade.ResultRetcodeDescription());
   return false;
}

bool EnsureStop(const string sym, const double sl, const double tp)
{
   double curSl = 0.0, vol = 0.0;
   long ptype = -1;
   ulong tk = FindOur(sym, curSl, vol, ptype);
   if(tk == 0)
   {
      LogLine(sym + " filled but the position is not visible.");
      return false;
   }
   if(curSl != 0.0)
      return true;
   if(!MayTouchOrder("PositionModify"))
      return false;
   PrepTrade(sym);
   if(!g_trade.PositionModify(tk, sl, tp))
      LogLine(sym + " stop modify failed: " + g_trade.ResultRetcodeDescription());
   tk = FindOur(sym, curSl, vol, ptype);
   if(tk != 0 && curSl == 0.0)
   {
      LogLine(sym + " has no stop after the modify. Closing it.");
      CloseTicket(sym, tk);
      return false;
   }
   return (tk != 0 && curSl != 0.0);
}

bool PlaceEntry(const string sym, const int dir, const SizeOut &o)
{
   double sl = 0.0, vol = 0.0;
   long ptype = -1;
   if(FindOur(sym, sl, vol, ptype) != 0)
   {
      LogLine(sym + " already has a position. Not adding.");
      return false;
   }
   if(o.sl <= 0.0 || o.lots <= 0.0)
   {
      LogLine(sym + " refused: the order would have no stop.");
      return false;
   }
   bool isBuy = (dir > 0);
   if(!SendMarket(isBuy, sym, o.lots, o.sl, o.tp))
      return false;
   return EnsureStop(sym, o.sl, o.tp);
}

void Flatten(const bool all)
{
   if(!MayTouchOrder("Flatten"))
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk))
         continue;
      if(!all && (ulong)PositionGetInteger(POSITION_MAGIC) != (ulong)InpMagic)
         continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      if(CloseTicket(sym, tk))
         LogLine("Closed " + sym);
   }
}

void EnsureChronological(MqlRates &rates[], const int n)
{
   if(n < 2)
      return;
   if(rates[0].time <= rates[n - 1].time)
      return;
   for(int i = 0; i < n / 2; i++)
   {
      MqlRates tmp = rates[i];
      rates[i] = rates[n - 1 - i];
      rates[n - 1 - i] = tmp;
   }
}

void SortCands(Cand &c[], const int n)
{
   for(int i = 1; i < n; i++)
   {
      Cand key = c[i];
      int j = i - 1;
      while(j >= 0)
      {
         bool higher = (c[j].costR > key.costR);
         if(!higher && c[j].costR == key.costR && c[j].index > key.index)
            higher = true;
         if(!higher)
            break;
         c[j + 1] = c[j];
         j--;
      }
      c[j + 1] = key;
   }
}

void DeleteButtons()
{
   ObjectDelete(0, "FTMOQS_OK");
   ObjectDelete(0, "FTMOQS_SKIP");
}

void ClearPending()
{
   g_pend.active = false;
   DeleteButtons();
   int h = FileOpen("FTMO-QS-pending.csv", FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h != INVALID_HANDLE)
   {
      FileWriteString(h, "");
      FileClose(h);
   }
}

void ShowButtons(const string text)
{
   DeleteButtons();
   if(ObjectFind(0, "FTMOQS_OK") < 0)
      ObjectCreate(0, "FTMOQS_OK", OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_XDISTANCE, 8);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_YDISTANCE, 118);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_XSIZE, 220);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_YSIZE, 28);
   ObjectSetString(0, "FTMOQS_OK", OBJPROP_TEXT, "Approve  " + text);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_BGCOLOR, clrSeaGreen);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_COLOR, clrWhite);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_FONTSIZE, 10);
   ObjectSetInteger(0, "FTMOQS_OK", OBJPROP_SELECTABLE, false);

   if(ObjectFind(0, "FTMOQS_SKIP") < 0)
      ObjectCreate(0, "FTMOQS_SKIP", OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_XDISTANCE, 236);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_YDISTANCE, 118);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_XSIZE, 120);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_YSIZE, 28);
   ObjectSetString(0, "FTMOQS_SKIP", OBJPROP_TEXT, "Skip");
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_BGCOLOR, clrFireBrick);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_COLOR, clrWhite);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_FONTSIZE, 10);
   ObjectSetInteger(0, "FTMOQS_SKIP", OBJPROP_SELECTABLE, false);
   ChartRedraw(0);
}

void SavePending()
{
   int h = FileOpen("FTMO-QS-pending.csv", FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   FileWriteString(h, StringFormat("%s|%s|%d|%.10f|%.10f|%I64d|%I64d",
                                   g_pend.name, g_pend.base, g_pend.dir, g_pend.stop,
                                   g_pend.signalClose, (long)g_pend.barTime, (long)g_pend.expires));
   FileClose(h);
}

void ArmPending(const Cand &c)
{
   g_pend.active = true;
   g_pend.name = c.name;
   g_pend.base = c.base;
   g_pend.dir = c.dir;
   g_pend.stop = c.stop;
   g_pend.signalClose = c.signalClose;
   g_pend.barTime = c.barTime;
   g_pend.expires = TimeCurrent() + (datetime)(InpConfirmTimeoutMin * 60);
   SavePending();
   string side = (c.dir > 0 ? "BUY" : "SELL");
   ShowButtons(side + " " + c.base);
   g_status = "waiting for approval: " + side + " " + c.base;
}

void LoadPending()
{
   g_pend.active = false;
   int h = FileOpen("FTMO-QS-pending.csv", FILE_READ | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   string line = FileReadString(h);
   FileClose(h);
   string p[];
   if(StringSplit(line, '|', p) < 7)
      return;
   g_pend.name = p[0];
   g_pend.base = p[1];
   g_pend.dir = (int)StringToInteger(p[2]);
   g_pend.stop = StringToDouble(p[3]);
   g_pend.signalClose = StringToDouble(p[4]);
   g_pend.barTime = (datetime)StringToInteger(p[5]);
   g_pend.expires = (datetime)StringToInteger(p[6]);
   if(g_pend.expires <= TimeCurrent() || g_pend.dir == 0)
   {
      ClearPending();
      return;
   }
   g_pend.active = true;
   ShowButtons((g_pend.dir > 0 ? "BUY " : "SELL ") + g_pend.base);
}

void Label(const string name, const int y, const string text, const color c)
{
   if(ObjectFind(0, name) < 0)
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, 16);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, name, OBJPROP_COLOR, c);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, 9);
   ObjectSetString(0, name, OBJPROP_FONT, "Consolas");
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, name, OBJPROP_BACK, false);
}

void UpdatePanel()
{
   if(ObjectFind(0, "FTMOQS_BG") < 0)
      ObjectCreate(0, "FTMOQS_BG", OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_XDISTANCE, 8);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_YDISTANCE, 18);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_XSIZE, 460);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_YSIZE, g_pend.active ? 128 : 96);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_BGCOLOR, clrMidnightBlue);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_COLOR, clrDimGray);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_BACK, false);
   ObjectSetInteger(0, "FTMOQS_BG", OBJPROP_SELECTABLE, false);

   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   string guard = "guard ok";
   color gc = clrSilver;
   if(!g_owner)
   {
      guard = "passive";
      gc = clrOrange;
   }
   else if(GuardOn())
   {
      guard = "BLOCKED";
      gc = clrTomato;
   }
   Label("FTMOQS_L1", 26, "FTMO-QS v2.5-13zsk   " + ModeName(g_mode), clrDeepSkyBlue);
   Label("FTMOQS_L2", 44, StringFormat("Equity %.2f   day start %.2f   %s", equity, g_dayStart, guard), gc);
   Label("FTMOQS_L3", 62, g_status, clrWhite);
   string trig = "";
   if(g_nsym > 0)
      trig = "Scanning " + IntegerToString(g_nsym) + "  magic " + IntegerToString(InpMagic);
   Label("FTMOQS_L4", 80, trig, clrSilver);
   ChartRedraw(0);
}

void Approve()
{
   if(!g_pend.active)
      return;
   if(NyRollover(NowUtc()))
   {
      Notify("FTMO-QS approval waits: 17:00-18:00 New York sends nothing.");
      return;
   }
   if(!g_owner || !TradingMode())
   {
      Notify("FTMO-QS approval ignored in this mode.");
      ClearPending();
      return;
   }
   if(TimeCurrent() > g_pend.expires)
   {
      Notify("FTMO-QS confirm expired. Nothing sent.");
      ClearPending();
      return;
   }
   EnsureDayStart();
   if(GuardOn())
   {
      Notify("FTMO-QS confirm blocked: equity is inside the FTMO safety margin.");
      ClearPending();
      return;
   }
   Pending p = g_pend;
   ClearPending();

   Expo ex;
   string longs[], shorts[];
   int nLong = 0, nShort = 0;
   ScanExpo(ex, longs, nLong, shorts, nShort);
   if(ex.count >= InpMaxOpen)
   {
      Notify("FTMO-QS confirm skipped: max open trades already filled.");
      return;
   }
   string bought, sold;
   CurrencyLegs(p.base, p.dir, bought, sold);
   if(InpOnePerCurrency && (CcyHas(longs, nLong, bought) || CcyHas(shorts, nShort, sold)))
   {
      Notify("FTMO-QS confirm skipped: currency exposure.");
      return;
   }
   SizeOut sz;
   if(!SizeEntry(p.name, p.dir, p.signalClose, p.stop, ex.balRisk, ex.eqRisk, sz))
   {
      Notify("FTMO-QS confirm not sent: " + sz.why);
      return;
   }
   string side = (p.dir > 0 ? "BUY" : "SELL");
   Notify(Ticket(p.name, side, sz, "CONFIRM approved"));
   if(!PlaceEntry(p.name, p.dir, sz))
      Notify("FTMO-QS order failed. See the Experts log.");
   else
      g_status = "approved " + side + " " + p.base;
   UpdatePanel();
}

void HandleExit(const string base, const string name, const EngineBar &bar)
{
   double sl = 0.0, vol = 0.0;
   long ptype = -1;
   ulong tk = FindOur(name, sl, vol, ptype);
   if(tk == 0)
   {
      if(bar.sig == 2 || bar.sig == -2)
         LogLine(base + " exit (" + bar.reason + ") with no open position.");
      return;
   }
   if(bar.sig == 2 && ptype != POSITION_TYPE_BUY)
   {
      LogLine(base + " long-exit signal but the open position is short. Left alone.");
      return;
   }
   if(bar.sig == -2 && ptype != POSITION_TYPE_SELL)
   {
      LogLine(base + " short-exit signal but the open position is long. Left alone.");
      return;
   }
   string side = (ptype == POSITION_TYPE_BUY ? "LONG" : "SHORT");
   string why = bar.reason;
   if(bar.stopHit && bar.sig != 2 && bar.sig != -2)
      why = "D1 bar traded through the stop and the position is still open";
   Notify(StringFormat("FTMO-QS EXIT %s %s (%s)", side, name, why));
   if(!TradingMode())
      return;
   CloseTicket(name, tk);
}

void RunDaily(const string closedDay, const int ageSec)
{
   EnsureDayStart();
   bool fresh = (InpMaxEntryDelayMin <= 0) ? (ageSec <= 5) : (ageSec >= 0 && ageSec <= InpMaxEntryDelayMin * 60);
   LogLine(StringFormat("Closed New York day %s. Age %d min after 18:00. Mode %s. %s.",
                        closedDay, ageSec / 60, ModeName(g_mode),
                        fresh ? "Entry window open" : "Entry window closed"));

   if(TradingMode() && InpCloseOnPass && PassReached(AccountInfoDouble(ACCOUNT_EQUITY), InpAcctSize, InpTargetPct, InpTpBufferUsd))
   {
      if(!g_passed)
      {
         g_passed = true;
         Notify("FTMO-QS target reached. Closing our positions. No new trades.");
         Flatten(false);
      }
   }

   Cand entries[];
   int nEnt = 0;
   EngineParams ep;
   EngineInputs(ep);

   for(int i = 0; i < g_nsym; i++)
   {
      MqlRates rates[];
      ArraySetAsSeries(rates, false);
      int got = 0;
      bool hasHour = false;
      if(!BuildNyDays(g_syms[i].name, closedDay, InpHistoryBars, rates, got, hasHour))
      {
         LogLine(g_syms[i].base + " has no H1 history for New York days.");
         continue;
      }
      if(got < 1 || DayOfCloseUtc(rates[got - 1].time) != closedDay)
      {
         LogLine(g_syms[i].base + " has no closed New York day " + closedDay + ".");
         continue;
      }
      if(!hasHour)
         LogLine(g_syms[i].base + " is missing the 16:00-17:00 New York hour. Using the hours that are there.");
      if(got < 200)
      {
         LogLine(g_syms[i].base + " has " + IntegerToString(got) + " New York days. Need at least 200.");
         continue;
      }
      EngineBar bar;
      if(!EngineReplay(rates, got, ep, bar))
         continue;

      string ztxt = EngineValid(bar.z) ? DoubleToString(bar.z, 2) : "n/a";
      string rtxt = EngineValid(bar.regime) ? DoubleToString(bar.regime, 2) : "n/a";
      LogLine(StringFormat("%s  regime %s  z %s  sig %d %s  close %s  stop %s",
                           g_syms[i].base, rtxt, ztxt, bar.sig, bar.reason,
                           Px(g_syms[i].name, bar.closePx),
                           // The replay keeps the last trade's stop after the model goes flat.
                           // Print it only while the model holds a position, or it reads as a live stop.
                           (bar.pos != 0 && bar.stop > 0.0 ? Px(g_syms[i].name, bar.stop) : "-")));

      bool closing = (bar.sig == 2 || bar.sig == -2 || bar.stopHit);
      if(closing)
         HandleExit(g_syms[i].base, g_syms[i].name, bar);

      double heldSl = 0.0, heldVol = 0.0;
      long heldType = -1;
      ulong held = FindOur(g_syms[i].name, heldSl, heldVol, heldType);
      // The model is flat and this bar is not a new entry. A position we still
      // hold has missed its exit (the EA was off, or the broker stop did not fill).
      if(held != 0 && bar.pos == 0 && bar.sig != 1 && bar.sig != -1 && !closing)
      {
         Notify("FTMO-QS EXIT " + g_syms[i].name + " (model is flat; the trade has ended)");
         if(TradingMode())
            CloseTicket(g_syms[i].name, held);
         held = 0;
      }

      if(bar.sig == 1 || bar.sig == -1)
      {
         if(held != 0)
         {
            LogLine(g_syms[i].base + " entry skipped: our position on it is still open.");
            continue;
         }
         if(bar.dist <= 0.0 || bar.stop <= 0.0)
            continue;
         Cand c;
         c.index = i;
         c.base = g_syms[i].base;
         c.name = g_syms[i].name;
         c.dir = bar.sig;
         c.stop = bar.stop;
         c.dist = bar.dist;
         c.signalClose = bar.closePx;
         c.costR = RoundTripCostR(c.base, c.dist, InpDefaultCostPips);
         c.barTime = bar.time;
         ArrayResize(entries, nEnt + 1);
         entries[nEnt] = c;
         nEnt++;
      }
   }

   Expo ex;
   string longs[], shorts[];
   int nLong = 0, nShort = 0;
   ScanExpo(ex, longs, nLong, shorts, nShort);
   SortCands(entries, nEnt);

   int slots = InpMaxOpen - ex.count;
   if(slots < 0)
      slots = 0;
   double openBal = ex.balRisk;
   double openEq = ex.eqRisk;
   int taken = 0;
   bool guard = GuardOn();

   for(int i = 0; i < nEnt; i++)
   {
      if(taken >= slots)
      {
         LogLine(entries[i].base + " not taken: max open trades.");
         continue;
      }
      string bought, sold;
      CurrencyLegs(entries[i].base, entries[i].dir, bought, sold);
      if(InpOnePerCurrency && (CcyHas(longs, nLong, bought) || CcyHas(shorts, nShort, sold)))
      {
         LogLine(entries[i].base + " not taken: " + bought + "/" + sold + " already used in that direction.");
         continue;
      }
      SizeOut sz;
      if(!SizeEntry(entries[i].name, entries[i].dir, entries[i].signalClose, entries[i].stop,
                    openBal, openEq, sz))
      {
         LogLine(entries[i].base + " not taken: " + sz.why);
         continue;
      }

      string side = (entries[i].dir > 0 ? "BUY" : "SELL");
      string note = ModeName(g_mode);
      if(guard)
         note += " BLOCKED by FTMO guard";
      else if(!fresh)
         note += " missed the 18:00 New York window";
      Notify(Ticket(entries[i].name, side, sz, note));

      bool reserved = true;
      if(!guard && fresh && g_mode == QS_AUTO)
         reserved = PlaceEntry(entries[i].name, entries[i].dir, sz);
      else if(!guard && fresh && g_mode == QS_CONFIRM && !g_pend.active)
         ArmPending(entries[i]);
      if(!reserved)
      {
         LogLine(entries[i].base + " order was not filled. Next ranked signal is considered.");
         continue;
      }

      taken++;
      AddCcy(longs, nLong, bought);
      AddCcy(shorts, nShort, sold);
      openBal += sz.risk;
      openEq += sz.risk;
      if(g_mode == QS_CONFIRM)
         break;
   }

   g_status = StringFormat("%s  signals %d  taken %d  %s",
                           closedDay, nEnt, taken,
                           guard ? "GUARD" : "ok");
   UpdatePanel();
}

void MaybeDaily()
{
   if(!g_owner || g_nsym < 1)
      return;
   datetime nowUtc = NowUtc();
   if(nowUtc <= 0)
      return;
   if(NyRollover(nowUtc))
      return;

   string closed = ReadyClosedDay(nowUtc);
   int ymd = YmdPack(closed);
   if(ymd == 0 || ymd == g_lastClosedYmd)
      return;

   int year, mon, day;
   if(!ParseYmd(closed, year, mon, day))
      return;
   datetime closeUtc = NyCivilToUtc(year, mon, day, 17);
   datetime actUtc = NyCivilToUtc(year, mon, day, 18);
   bool grace = (nowUtc >= closeUtc + 6 * 3600);
   int ready = 0;
   for(int i = 0; i < g_nsym; i++)
   {
      int status = NyDayStatus(g_syms[i].name, closed);
      if(status == 2 || (grace && status == 1))
         ready++;
   }
   if(ready < g_nsym && !grace)
   {
      if(!g_waitLogged)
      {
         LogLine(StringFormat("Waiting for the 16:00 New York hour (%d/%d) of %s.", ready, g_nsym, closed));
         g_waitLogged = true;
      }
      return;
   }
   g_waitLogged = false;
   int age = (int)(nowUtc - actUtc);
   RunDaily(closed, age);
   g_lastClosedYmd = ymd;
   GlobalVariableSet(Gv("lastday"), (double)ymd);
}

void SweepNaked()
{
   if(!TradingMode())
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk))
         continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != (ulong)InpMagic)
         continue;
      if(PositionGetDouble(POSITION_SL) != 0.0)
         continue;
      if(tk == g_nakedTicket && (TimeCurrent() - g_nakedTry) < 60)
         return;
      g_nakedTicket = tk;
      g_nakedTry = TimeCurrent();
      string sym = PositionGetString(POSITION_SYMBOL);
      Notify("FTMO-QS " + sym + " has no stop-loss. Closing it.");
      CloseTicket(sym, tk);
      return;
   }
}

void RunGuard()
{
   if(!g_owner)
      return;
   g_lastGuard = TimeCurrent();
   EnsureDayStart();
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   bool unknownDay = (g_dayStart <= 0.0);
   bool softBreach = (!unknownDay && GuardBlocks(equity, g_dayStart, InpAcctSize, InpMaxLossPct, InpDayLossPct, InpSafetyUsd));
   bool block = unknownDay || softBreach || g_passed;
   bool rollover = NyRollover(NowUtc());
   if(block && !g_guardLatched)
   {
      g_guardLatched = true;
      string extra = "";
      if(softBreach && InpFlattenOnGuard && TradingMode())
         extra = (rollover ? " Flatten waits until 18:00 New York." : " Flattening.");
      string why = "equity is inside the safety margin";
      if(g_passed)
         why = "the profit target is reached";
      else if(unknownDay)
         why = "the day-start balance is unknown";
      Notify(StringFormat("FTMO-QS GUARD equity %.2f: %s. New trades blocked.%s", equity, why, extra));
   }
   if(!block)
      g_guardLatched = false;

   // The loss-guard flatten is not an exception to the rollover hour.
   // A market close during 17:00-18:00 New York pays the spread spike.
   if(rollover)
   {
      if(!g_rollLogged && TradingMode() && (softBreach || g_passed))
      {
         g_rollLogged = true;
         LogLine("17:00-18:00 New York: flatten stays off, including the loss guard and the pass target.");
      }
   }
   else
   {
      g_rollLogged = false;
      if(softBreach && InpFlattenOnGuard && TradingMode() && (TimeCurrent() - g_lastFlatten) >= 60)
      {
         bool something = (CountOur() > 0) || (InpFlattenAll && PositionsTotal() > 0);
         if(something)
         {
            g_lastFlatten = TimeCurrent();
            Flatten(InpFlattenAll);
         }
      }

      if(InpCloseOnPass && TradingMode() &&
         PassReached(equity, InpAcctSize, InpTargetPct, InpTpBufferUsd))
      {
         if(!g_passed)
         {
            g_passed = true;
            Notify(StringFormat("FTMO-QS target reached at equity %.2f. Closing our positions.", equity));
         }
         if(CountOur() > 0 && (TimeCurrent() - g_lastFlatten) >= 60)
         {
            g_lastFlatten = TimeCurrent();
            Flatten(false);
         }
      }
   }

   if(g_pend.active && TimeCurrent() > g_pend.expires)
   {
      Notify("FTMO-QS confirm expired. Nothing sent.");
      ClearPending();
   }
   if(!rollover)
      SweepNaked();
   UpdatePanel();
}

int OnInit()
{
   if(InpLb1 < 2 || InpLb2 < 2 || InpLb3 < 2 || InpVolLen < 10 || InpMeanLen < 2 ||
      InpAtrLen < 2 || InpExitLen < 2 || InpMaxBars < 1 || InpZIn <= 0.0 || InpStopAtr <= 0.0 ||
      InpRegimeThr < 0.0 || InpKCushPct < 1.0 || InpCapPct <= 0.0 || InpAcctSize <= 0.0 ||
      InpMaxOpen < 1 || InpMaxLeverage < 1.0 || InpHistoryBars < 300)
   {
      Print("FTMO-QS inputs are out of range.");
      return INIT_PARAMETERS_INCORRECT;
   }

   int timer = InpTimerSec;
   if(timer < 1)
      timer = 10;
   EventSetTimer(timer);

   if(!LoadSymbols())
   {
      Print("FTMO-QS found none of the configured symbols.");
      return INIT_FAILED;
   }

   if(GlobalVariableCheck(Gv("lastday")))
   {
      double stored = GlobalVariableGet(Gv("lastday"));
      if(stored >= 20000101.0 && stored <= 21000101.0)
         g_lastClosedYmd = (int)stored;
   }

   int ymd = PragueYmd(NowUtc());
   g_overrideYmd = (InpDayStartOverride > 0.0 ? ymd : 0);
   if(InpDayStartOverride > 0.0)
   {
      g_dayYmd = ymd;
      g_dayStart = InpDayStartOverride;
      LogLine(StringFormat("Using day-start override %.2f for Prague day %d.", InpDayStartOverride, ymd));
   }
   else if(GlobalVariableCheck(Gv("dayymd")) && (int)GlobalVariableGet(Gv("dayymd")) == ymd &&
           GlobalVariableCheck(Gv("daystart")))
   {
      g_dayYmd = ymd;
      g_dayStart = GlobalVariableGet(Gv("daystart"));
   }
   else
      EnsureDayStart();

   RefreshOwnership();
   ResolveMode();
   if(g_mode == QS_CONFIRM)
      LoadPending();

   LogLine(StringFormat("Started on %s. Mode %s. Demo %s. AllowLive %s. Pairs %d. Magic %d.",
                        _Symbol, ModeName(g_mode), IsDemoAccount() ? "yes" : "no",
                        InpAllowLive ? "yes" : "no", g_nsym, InpMagic));
   LogLine("Model C1: TSMOM 20/60/120, regime 0.3, pullback z 1.5, stop 2 x ATR(20), exit SMA7, time stop 10, max 1 open.");
   LogLine("Rounds 1-5 found no proven edge. SIGNAL_ONLY sends no orders. Decisions run after 18:00 New York.");
   if(MQLInfoInteger(MQL_TESTER))
      LogLine("Strategy Tester: needs a tick at or after 18:00 New York, so run on H1 or lower. Daily bars are built from H1.");
   else
   {
      int liveOff = (int)MathRound((double)(TimeTradeServer() - TimeGMT()) / 3600.0);
      int modelOff = FtmoOffsetForUtc(TimeGMT()) / 3600;
      LogLine(StringFormat("Server offset %d h. Daily bars use the FTMO GMT+2/+3 model (%d h now) and the 17:00 New York cut.",
                           liveOff, modelOff));
   }
   g_status = "attached, " + ModeName(g_mode);
   UpdatePanel();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   if(g_owner)
   {
      GlobalVariableDel(Gv("lock"));
      GlobalVariableDel(Gv("hb"));
   }
   ObjectsDeleteAll(0, "FTMOQS_");
}

void OnTick()
{
   if(!g_owner)
      RefreshOwnership();
   if(!g_owner)
      return;
   MaybeDaily();
   if(TimeCurrent() - g_lastGuard >= InpTimerSec)
      RunGuard();
}

void OnTimer()
{
   RefreshOwnership();
   if(!g_owner)
   {
      UpdatePanel();
      return;
   }
   GlobalVariableSet(Gv("hb"), (double)TimeCurrent());
   MaybeDaily();
   RunGuard();
}

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
{
   if(id != CHARTEVENT_OBJECT_CLICK)
      return;
   if(sparam != "FTMOQS_OK" && sparam != "FTMOQS_SKIP")
      return;
   ObjectSetInteger(0, sparam, OBJPROP_STATE, false);
   if(sparam == "FTMOQS_OK")
      Approve();
   else
   {
      Notify("FTMO-QS confirm skipped. No further pair is taken from this bar.");
      ClearPending();
      g_status = "confirm skipped";
      UpdatePanel();
   }
}

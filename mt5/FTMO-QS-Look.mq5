//+------------------------------------------------------------------+
//| FTMO-QS Look: gives a MetaTrader 5 chart the Mac app's look.      |
//| Display only. It never sends, changes or closes an order, and it  |
//| never touches the expert on the chart. Removing it puts the old   |
//| colours back.                                                     |
//| Do NOT use a chart template (.tpl) for this: loading a template   |
//| removes the expert from the chart.                                |
//+------------------------------------------------------------------+
#property copyright "FTMO-QS"
#property version   "1.00"
#property indicator_chart_window
#property indicator_buffers 2
#property indicator_plots   2
#property indicator_label1  "Exit average"
#property indicator_type1   DRAW_LINE
#property indicator_color1  C'138,142,149'
#property indicator_label2  "10-day average"
#property indicator_type2   DRAW_LINE
#property indicator_color2  C'101,109,122'
#property indicator_style2  STYLE_DASH

input int InpExitLen = 7;   // Exit average (days, daily charts only)
input int InpMeanLen = 10;  // Pullback average (days, daily charts only)

// The app's inks (apple/Shared/Theme/Theme.swift)
#define QS_PANEL  C'10,12,16'
#define QS_RAISED C'20,24,32'
#define QS_RULE   C'29,31,35'
#define QS_EDGE   C'46,48,52'
#define QS_BONE   C'240,243,247'
#define QS_STEEL  C'102,112,128'
#define QS_DIM    C'124,133,148'
#define QS_DEPTH  C'58,66,78'
#define QS_UP     C'43,184,132'
#define QS_DOWN   C'217,75,87'
#define QS_AMBER  C'200,146,50'

#define PRE "QSLOOK_"
#define ROWS 4                 // Open trades listed in the panel

const ENUM_CHART_PROPERTY_INTEGER PROPS[] =
  {
   CHART_COLOR_BACKGROUND, CHART_COLOR_FOREGROUND, CHART_COLOR_GRID, CHART_COLOR_VOLUME,
   CHART_COLOR_CHART_UP, CHART_COLOR_CHART_DOWN, CHART_COLOR_CHART_LINE, CHART_COLOR_CANDLE_BULL,
   CHART_COLOR_CANDLE_BEAR, CHART_COLOR_BID, CHART_COLOR_ASK, CHART_COLOR_LAST, CHART_COLOR_STOP_LEVEL,
   CHART_MODE, CHART_SHOW_GRID, CHART_SHOW_PERIOD_SEP
  };
const long LOOK[] =
  {
   QS_PANEL, QS_DIM, QS_RULE, QS_DEPTH,
   QS_BONE, QS_STEEL, QS_BONE, QS_BONE,
   QS_STEEL, QS_DIM, QS_DEPTH, QS_DIM, QS_BONE,
   CHART_CANDLES, 0, 1
  };

double g_exit[], g_mean[];

string Saved(const int i) { return PRE + IntegerToString(ChartID()) + "_" + IntegerToString(i); }

int OnInit()
  {
   if(InpExitLen < 1 || InpMeanLen < 1)
      return INIT_PARAMETERS_INCORRECT;
   SetIndexBuffer(0, g_exit, INDICATOR_DATA);
   SetIndexBuffer(1, g_mean, INDICATOR_DATA);
   PlotIndexSetDouble(0, PLOT_EMPTY_VALUE, EMPTY_VALUE);
   PlotIndexSetDouble(1, PLOT_EMPTY_VALUE, EMPTY_VALUE);
   IndicatorSetString(INDICATOR_SHORTNAME, "FTMO-QS Look");
   // Remember the old look once, so a new timeframe does not save our own colours
   for(int i = 0; i < ArraySize(PROPS); i++)
     {
      if(!GlobalVariableCheck(Saved(i)))
         GlobalVariableSet(Saved(i), (double)ChartGetInteger(0, PROPS[i]));
      ChartSetInteger(0, PROPS[i], LOOK[i]);
     }
   EventSetTimer(1);
   Draw();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   ObjectsDeleteAll(0, PRE);
   if(reason == REASON_REMOVE)
      for(int i = 0; i < ArraySize(PROPS); i++)
         if(GlobalVariableCheck(Saved(i)))
            ChartSetInteger(0, PROPS[i], (long)GlobalVariableGet(Saved(i)));
   if(reason == REASON_REMOVE || reason == REASON_CHARTCLOSE)
      for(int i = 0; i < ArraySize(PROPS); i++)
         GlobalVariableDel(Saved(i));
   ChartRedraw(0);
  }

int OnCalculate(const int total, const int prev, const datetime &time[], const double &open[], const double &high[],
                const double &low[], const double &close[], const long &tick_volume[], const long &volume[], const int &spread[])
  {
   for(int i = MathMax(0, prev - 1); i < total; i++)
     {
      g_exit[i] = Average(close, i, InpExitLen);
      g_mean[i] = Average(close, i, InpMeanLen);
     }
   return total;
  }

// The averages are in days, so other timeframes leave them out
double Average(const double &close[], const int i, const int n)
  {
   if(_Period != PERIOD_D1 || i < n - 1)
      return EMPTY_VALUE;
   double sum = 0;
   for(int k = 0; k < n; k++)
      sum += close[i - k];
   return sum / n;
  }

void OnTimer() { Draw(); }

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
  {
   if(id == CHARTEVENT_CHART_CHANGE)
      Draw();
  }

//--- Drawing --------------------------------------------------------------------

void Box(const string id, const int x, const int y, const int w, const int h, const color fill, const color edge)
  {
   const string n = PRE + id;
   if(ObjectFind(0, n) < 0)
     {
      ObjectCreate(0, n, OBJ_RECTANGLE_LABEL, 0, 0, 0);
      ObjectSetInteger(0, n, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, n, OBJPROP_BORDER_TYPE, BORDER_FLAT);
      ObjectSetInteger(0, n, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, n, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, n, OBJPROP_BACK, false);
     }
   ObjectSetInteger(0, n, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, n, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, n, OBJPROP_XSIZE, w);
   ObjectSetInteger(0, n, OBJPROP_YSIZE, h);
   ObjectSetInteger(0, n, OBJPROP_BGCOLOR, fill);
   ObjectSetInteger(0, n, OBJPROP_COLOR, edge);
  }

void Text(const string id, const int x, const int y, const string s, const color c, const bool right = false)
  {
   const string n = PRE + id;
   if(ObjectFind(0, n) < 0)
     {
      ObjectCreate(0, n, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, n, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, n, OBJPROP_FONTSIZE, 9);
      ObjectSetString(0, n, OBJPROP_FONT, "Consolas");
      ObjectSetInteger(0, n, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, n, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, n, OBJPROP_BACK, false);
     }
   ObjectSetInteger(0, n, OBJPROP_ANCHOR, right ? ANCHOR_RIGHT_UPPER : ANCHOR_LEFT_UPPER);
   ObjectSetInteger(0, n, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, n, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, n, OBJPROP_COLOR, c);
   ObjectSetString(0, n, OBJPROP_TEXT, s == "" ? " " : s);   // An empty text would show the word "Label"
  }

void Draw()
  {
   Panel();
   Levels();
   ChartRedraw(0);
  }

// The expert redraws its own blue panel every few seconds. Ours lies on top with the same words, so nothing it says is lost.
void Panel()
  {
   const bool expert = ObjectFind(0, "FTMOQS_BG") >= 0;
   if(expert && ObjectFind(0, PRE + "bg") >= 0 && ObjectGetInteger(0, "FTMOQS_BG", OBJPROP_CREATETIME) >= ObjectGetInteger(0, PRE + "bg", OBJPROP_CREATETIME))
     {
      // The expert restarted and drew over us: go back on top
      ObjectDelete(0, PRE + "bg");
      for(int i = 1; i <= 4; i++)
         ObjectDelete(0, PRE + "l" + IntegerToString(i));
     }
   if(expert)
     {
      Box("bg", 8, 18, 460, 96, QS_PANEL, QS_EDGE);
      for(int i = 1; i <= 4; i++)
        {
         const string from = "FTMOQS_L" + IntegerToString(i);
         const color was = (color)ObjectGetInteger(0, from, OBJPROP_COLOR);
         color ink = i == 1 || i == 3 ? QS_BONE : QS_DIM;
         if(was == clrOrange)
            ink = QS_AMBER;
         if(was == clrTomato)
            ink = QS_DOWN;
         Text("l" + IntegerToString(i), 16, 8 + 18 * i, ObjectGetString(0, from, OBJPROP_TEXT), ink);
        }
     }
   else
     {
      ObjectDelete(0, PRE + "bg");
      for(int i = 1; i <= 4; i++)
         ObjectDelete(0, PRE + "l" + IntegerToString(i));
     }
   // Open trades below. The expert's Approve and Skip buttons sit in the same place and always win.
   const bool buttons = ObjectFind(0, "FTMOQS_OK") >= 0;
   const int n = buttons ? 0 : MathMin(ROWS, PositionsTotal());
   const int top = expert ? 113 : 18;
   if(n > 0)
      Box("tbg", 8, top, 460, 14 + 18 * n, QS_PANEL, QS_EDGE);
   else
      ObjectDelete(0, PRE + "tbg");
   for(int i = 0; i < ROWS; i++)
     {
      const string k = IntegerToString(i);
      const ulong ticket = i < n ? PositionGetTicket(i) : 0;
      if(ticket == 0)
        {
         ObjectDelete(0, PRE + "t" + k);
         ObjectDelete(0, PRE + "p" + k);
         continue;
        }
      const string sym = PositionGetString(POSITION_SYMBOL);
      const int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      const double sl = PositionGetDouble(POSITION_SL), pl = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      const string more = i == ROWS - 1 && PositionsTotal() > ROWS ? "  +" + IntegerToString(PositionsTotal() - ROWS) + " more" : "";
      Text("t" + k, 16, top + 7 + 18 * i,
           StringFormat("%s  %s %.2f  at %s  stop %s%s", sym, PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "Bought" : "Sold", PositionGetDouble(POSITION_VOLUME),
                        DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), dg), sl > 0 ? DoubleToString(sl, dg) : "none", more), sl > 0 ? QS_BONE : QS_AMBER);
      Text("p" + k, 460, top + 7 + 18 * i, StringFormat("%s%.2f", pl > 0 ? "+" : "", pl), pl > 0 ? QS_UP : pl < 0 ? QS_DOWN : QS_BONE, true);
     }
  }

// Entry, Stop and Now as tags at the right edge. MetaTrader draws the lines itself, unless its trade levels are off.
void Levels()
  {
   const string names[3] = {"Entry", "Stop", "Now"};
   double price[3] = {0, 0, 0};
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(PositionGetTicket(i) > 0 && PositionGetString(POSITION_SYMBOL) == _Symbol)
        {
         price[0] = PositionGetDouble(POSITION_PRICE_OPEN);
         price[1] = PositionGetDouble(POSITION_SL);
         price[2] = PositionGetDouble(POSITION_PRICE_CURRENT);
         break;
        }
   const double hi = ChartGetDouble(0, CHART_PRICE_MAX, 0), lo = ChartGetDouble(0, CHART_PRICE_MIN, 0);
   const int h = (int)ChartGetInteger(0, CHART_HEIGHT_IN_PIXELS, 0), w = (int)ChartGetInteger(0, CHART_WIDTH_IN_PIXELS);
   const bool lines = !(bool)ChartGetInteger(0, CHART_SHOW_TRADE_LEVELS);
   int order[3] = {0, 1, 2}, y[3];
   bool on[3];
   for(int i = 0; i < 3; i++)
     {
      on[i] = price[i] > 0 && hi > lo && price[i] <= hi && price[i] >= lo;
      y[i] = on[i] ? (int)MathRound((hi - price[i]) / (hi - lo) * h) - 10 : 0;
     }
   for(int a = 0; a < 2; a++)
      for(int b = 0; b < 2 - a; b++)
         if(price[order[b]] < price[order[b + 1]])
           {
            const int t = order[b];
            order[b] = order[b + 1];
            order[b + 1] = t;
           }
   // Tags close together move down, and the whole stack moves up if it would leave the chart
   int last = -100, over = 0;
   for(int a = 0; a < 3; a++)
      if(on[order[a]])
        {
         y[order[a]] = MathMax(MathMax(2, y[order[a]]), last + 22);
         last = y[order[a]];
         over = MathMax(0, last + 22 - h);
        }
   for(int i = 0; i < 3; i++)
     {
      const string line = PRE + "line" + names[i];
      if(!on[i])
        {
         ObjectDelete(0, PRE + "tag" + names[i]);
         ObjectDelete(0, PRE + "name" + names[i]);
         ObjectDelete(0, PRE + "price" + names[i]);
         ObjectDelete(0, line);
         continue;
        }
      const bool strong = i < 2;
      Box("tag" + names[i], w - 142, y[i] - over, 138, 20, strong ? QS_BONE : QS_RAISED, strong ? QS_BONE : QS_EDGE);
      Text("name" + names[i], w - 136, y[i] - over + 3, names[i], strong ? QS_PANEL : QS_BONE);
      Text("price" + names[i], w - 10, y[i] - over + 3, DoubleToString(price[i], _Digits), strong ? QS_PANEL : QS_BONE, true);
      if(!lines || i == 2)
         ObjectDelete(0, line);
      else
        {
         if(ObjectFind(0, line) < 0)
            ObjectCreate(0, line, OBJ_HLINE, 0, 0, price[i]);
         ObjectSetDouble(0, line, OBJPROP_PRICE, price[i]);
         ObjectSetInteger(0, line, OBJPROP_COLOR, i == 1 ? QS_BONE : QS_DIM);
         ObjectSetInteger(0, line, OBJPROP_SELECTABLE, false);
         ObjectSetInteger(0, line, OBJPROP_HIDDEN, true);
         ObjectSetInteger(0, line, OBJPROP_BACK, true);
        }
     }
  }

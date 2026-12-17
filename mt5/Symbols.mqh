//+------------------------------------------------------------------+
//| Symbols.mqh                                                      |
//| Broker suffix resolution, pip size, and the scanner cost table.  |
//+------------------------------------------------------------------+
#ifndef FTMO_QS_SYMBOLS_MQH
#define FTMO_QS_SYMBOLS_MQH

bool IsKnownCcy(const string code)
{
   return (code == "EUR" || code == "GBP" || code == "USD" || code == "JPY" ||
           code == "AUD" || code == "CAD" || code == "CHF" || code == "NZD");
}

// A broker suffix may be ".pro", "_i", "m", "+". It must not be another
// currency code, or EURUSD would also match a symbol named EURUSDCAD.
bool SuffixOk(const string extra)
{
   if(extra == "")
      return true;
   if(IsKnownCcy(extra))
      return false;
   string core = extra;
   while(StringLen(core) > 0)
   {
      ushort ch = StringGetCharacter(core, 0);
      if(ch == '.' || ch == '_' || ch == '#' || ch == '+' || ch == '-')
         core = StringSubstr(core, 1);
      else
         break;
   }
   if(IsKnownCcy(core))
      return false;
   return true;
}

bool BrokerSymbolExists(const string name)
{
   if(StringLen(name) == 0)
      return false;
   ResetLastError();
   bool exists = ((bool)SymbolInfoInteger(name, SYMBOL_EXIST));
   if(!exists)
      return false;
   SymbolSelect(name, true);
   return true;
}

// suffix empty: exact base, then the shortest broker symbol that starts with
// the base and whose remainder is a suffix. suffix set: try base+suffix first,
// then the same fallback so a stale suffix does not disable the EA.
string ResolveSymbol(const string base, const string suffix)
{
   if(StringLen(suffix) > 0 && BrokerSymbolExists(base + suffix))
      return base + suffix;
   if(BrokerSymbolExists(base))
      return base;

   string best = "";
   int bestLen = 100000;
   int total = SymbolsTotal(false);
   for(int i = 0; i < total; i++)
   {
      string sym = SymbolName(i, false);
      if(StringFind(sym, base) != 0)
         continue;
      string extra = StringSubstr(sym, StringLen(base));
      if(!SuffixOk(extra))
         continue;
      if(StringLen(sym) < bestLen)
      {
         best = sym;
         bestLen = StringLen(sym);
      }
   }
   if(best != "" && BrokerSymbolExists(best))
      return best;
   return "";
}

int SplitBases(const string list, string &out[])
{
   string parts[];
   int n = StringSplit(list, ',', parts);
   ArrayResize(out, n);
   int w = 0;
   for(int i = 0; i < n; i++)
   {
      string s = parts[i];
      StringTrimLeft(s);
      StringTrimRight(s);
      StringToUpper(s);
      if(StringLen(s) < 6)
         continue;
      out[w++] = s;
   }
   ArrayResize(out, w);
   return w;
}

double PipSizeOf(const string base)
{
   if(StringFind(base, "JPY") >= 0)
      return 0.01;
   return 0.0001;
}

// Scanner f_costOf. Unknown pairs use the caller's fallback (Pine default 0.8).
double CostPipsOf(const string base, const double fallback)
{
   if(base == "EURUSD") return 0.6;
   if(base == "GBPUSD") return 0.8;
   if(base == "USDJPY") return 0.6;
   if(base == "AUDUSD") return 0.8;
   if(base == "USDCAD") return 0.8;
   if(base == "USDCHF") return 0.8;
   if(base == "NZDUSD") return 0.8;
   if(base == "EURJPY") return 0.9;
   if(base == "GBPJPY") return 1.2;
   if(base == "EURGBP") return 0.9;
   if(base == "EURCHF") return 1.0;
   if(base == "EURAUD") return 1.2;
   if(base == "EURCAD") return 1.2;
   if(base == "GBPCHF") return 1.4;
   if(base == "GBPAUD") return 1.6;
   if(base == "AUDNZD") return 1.4;
   if(base == "AUDJPY") return 1.0;
   if(base == "CADJPY") return 1.2;
   if(base == "CHFJPY") return 1.4;
   if(base == "NZDJPY") return 1.2;
   return fallback;
}

double RoundTripCostR(const string base, const double stopDist, const double fallbackCost)
{
   if(stopDist <= 0.0)
      return 1.0e15;
   return (2.0 * CostPipsOf(base, fallbackCost) * PipSizeOf(base)) / stopDist;
}

void CurrencyLegs(const string base, const int dir, string &bought, string &sold)
{
   string b = StringSubstr(base, 0, 3);
   string q = StringSubstr(base, 3, 3);
   if(dir > 0)
   {
      bought = b;
      sold = q;
   }
   else
   {
      bought = q;
      sold = b;
   }
}

#endif

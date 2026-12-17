//+------------------------------------------------------------------+
//| Session.mqh                                                      |
//| New York 17:00 trading days, independent of the server clock.    |
//|                                                                  |
//| datetime packing matches Guard.mqh: TimeToStruct / StructToTime  |
//| only split and join the counter. They do not apply a timezone.  |
//|                                                                  |
//| Live "now" is TimeGMT(). The Strategy Tester does not promise    |
//| that TimeGMT() follows the test clock, so the tester converts   |
//| TimeTradeServer() with the FTMO GMT+2/+3 rule instead.          |
//|                                                                  |
//| H1 bar opens are server time. FTMO stamps them GMT+2 in EU       |
//| standard time and GMT+3 in EU daylight time. That conversion is  |
//| applied to every historical bar, including weeks when the US     |
//| and Europe change clocks on different Sundays. The daily cut is  |
//| then 17:00 America/New_York, the same cut engine.ts consumes.    |
//+------------------------------------------------------------------+
#ifndef FTMO_QS_SESSION_MQH
#define FTMO_QS_SESSION_MQH

struct NyClock
{
   int    year;
   int    mon;
   int    day;
   int    hour;
   int    min;
   int    dow;
   string ymd;
};

datetime PackCivil(const int year, const int mon, const int day, const int hour, const int min = 0)
{
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = year;
   dt.mon = mon;
   dt.day = day;
   dt.hour = hour;
   dt.min = min;
   return StructToTime(dt);
}

int DaysInMonth(const int year, const int month)
{
   int dim[13] = {0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
   int d = dim[month];
   bool leap = ((year % 400) == 0) || (((year % 4) == 0) && ((year % 100) != 0));
   if(month == 2 && leap)
      d = 29;
   return d;
}

int LastSunday(const int year, const int month)
{
   int dim = DaysInMonth(year, month);
   datetime t = PackCivil(year, month, dim, 12);
   MqlDateTime dt;
   TimeToStruct(t, dt);
   return dim - dt.day_of_week;
}

int NthSunday(const int year, const int month, const int n)
{
   datetime t = PackCivil(year, month, 1, 12);
   MqlDateTime dt;
   TimeToStruct(t, dt);
   int first = 1 + (dt.day_of_week == 0 ? 0 : 7 - dt.day_of_week);
   return first + (n - 1) * 7;
}

void AddCivilDay(MqlDateTime &dt)
{
   dt.hour = 12;
   dt.min = 0;
   dt.sec = 0;
   datetime t = StructToTime(dt) + 86400;
   TimeToStruct(t, dt);
}

string FormatYmd(const int year, const int mon, const int day)
{
   return StringFormat("%04d-%02d-%02d", year, mon, day);
}

bool ParseYmd(const string ymd, int &year, int &mon, int &day)
{
   year = 0;
   mon = 0;
   day = 0;
   if(StringLen(ymd) < 10)
      return false;
   year = (int)StringToInteger(StringSubstr(ymd, 0, 4));
   mon = (int)StringToInteger(StringSubstr(ymd, 5, 2));
   day = (int)StringToInteger(StringSubstr(ymd, 8, 2));
   return (year >= 1970 && mon >= 1 && mon <= 12 && day >= 1 && day <= 31);
}

int YmdPack(const string ymd)
{
   int year, mon, day;
   if(!ParseYmd(ymd, year, mon, day))
      return 0;
   return year * 10000 + mon * 100 + day;
}

// EU DST: last Sunday of March 01:00 UTC through last Sunday of October 01:00 UTC.
bool EuDst(const datetime utc)
{
   MqlDateTime dt;
   TimeToStruct(utc, dt);
   datetime start = PackCivil(dt.year, 3, LastSunday(dt.year, 3), 1);
   datetime endat = PackCivil(dt.year, 10, LastSunday(dt.year, 10), 1);
   return (utc >= start && utc < endat);
}

// US DST since 2007: second Sunday of March 07:00 UTC through first Sunday of November 06:00 UTC.
bool UsDst(const datetime utc)
{
   MqlDateTime dt;
   TimeToStruct(utc, dt);
   datetime start = PackCivil(dt.year, 3, NthSunday(dt.year, 3, 2), 7);
   datetime endat = PackCivil(dt.year, 11, NthSunday(dt.year, 11, 1), 6);
   return (utc >= start && utc < endat);
}

int NyOffsetSeconds(const datetime utc)
{
   return (UsDst(utc) ? -4 * 3600 : -5 * 3600);
}

// FTMO server: GMT+2, GMT+3 while Europe is on daylight time.
int FtmoOffsetForUtc(const datetime utc)
{
   return (EuDst(utc) ? 3 * 3600 : 2 * 3600);
}

int FtmoOffsetForServer(const datetime serverTime)
{
   int winter = 2 * 3600;
   datetime guess = serverTime - winter;
   if(!EuDst(guess))
      return winter;
   int summer = 3 * 3600;
   datetime utc = serverTime - summer;
   if(EuDst(utc))
      return summer;
   return winter;
}

datetime ServerToUtc(const datetime serverTime)
{
   return serverTime - FtmoOffsetForServer(serverTime);
}

datetime UtcToServer(const datetime utc)
{
   return utc + FtmoOffsetForUtc(utc);
}

datetime NowUtc()
{
   if(MQLInfoInteger(MQL_TESTER) || MQLInfoInteger(MQL_OPTIMIZATION))
      return ServerToUtc(TimeTradeServer());
   datetime gmt = TimeGMT();
   if(gmt <= 0)
      return ServerToUtc(TimeTradeServer());
   return gmt;
}

bool NyClockOf(const datetime utc, NyClock &out)
{
   datetime local = utc + NyOffsetSeconds(utc);
   MqlDateTime dt;
   TimeToStruct(local, dt);
   out.year = dt.year;
   out.mon = dt.mon;
   out.day = dt.day;
   out.hour = dt.hour;
   out.min = dt.min;
   out.dow = dt.day_of_week;
   out.ymd = FormatYmd(dt.year, dt.mon, dt.day);
   return true;
}

bool NyRollover(const datetime utc)
{
   NyClock c;
   NyClockOf(utc, c);
   return (c.hour == 17);
}

datetime NyCivilToUtc(const int year, const int mon, const int day, const int hour)
{
   datetime packed = PackCivil(year, mon, day, hour, 0);
   int offs[2];
   offs[0] = -4 * 3600;
   offs[1] = -5 * 3600;
   for(int i = 0; i < 2; i++)
   {
      datetime utc = packed - offs[i];
      if(NyOffsetSeconds(utc) == offs[i])
         return utc;
   }
   return packed - offs[1];
}

string ShiftedLabel(const datetime utc)
{
   NyClock c;
   NyClockOf(utc, c);
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = c.year;
   dt.mon = c.mon;
   dt.day = c.day;
   dt.hour = 12;
   if(c.hour >= 17)
      AddCivilDay(dt);
   return FormatYmd(dt.year, dt.mon, dt.day);
}

string PrevWeekday(const string ymd)
{
   int year, mon, day;
   if(!ParseYmd(ymd, year, mon, day))
      return "";
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = year;
   dt.mon = mon;
   dt.day = day;
   dt.hour = 12;
   for(int i = 0; i < 6; i++)
   {
      datetime t = StructToTime(dt) - 86400;
      TimeToStruct(t, dt);
      if(dt.day_of_week != 0 && dt.day_of_week != 6)
         return FormatYmd(dt.year, dt.mon, dt.day);
   }
   return "";
}

// Trading day (YYYY-MM-DD) or "" on a weekend. Sunday 17:00 New York belongs to Monday.
string TradingDayOf(const datetime utc)
{
   string label = ShiftedLabel(utc);
   int year, mon, day;
   if(!ParseYmd(label, year, mon, day))
      return "";
   datetime t = PackCivil(year, mon, day, 12);
   MqlDateTime dt;
   TimeToStruct(t, dt);
   if(dt.day_of_week == 0 || dt.day_of_week == 6)
      return "";
   return label;
}

// Day that closed at 17:00 New York and may be acted on.
// Empty during 17:00–18:00, and before 18:00 while a weekday session is still forming.
string ReadyClosedDay(const datetime utc)
{
   if(NyRollover(utc))
      return "";
   NyClock c;
   NyClockOf(utc, c);
   string trading = TradingDayOf(utc);
   if(trading != "")
   {
      if(c.hour < 18)
         return "";
      return PrevWeekday(trading);
   }
   return PrevWeekday(ShiftedLabel(utc));
}

string DayOfCloseUtc(const datetime closeUtc)
{
   if(closeUtc <= 60)
      return "";
   return TradingDayOf(closeUtc - 60);
}

bool BarStillForming(const datetime serverOpen)
{
   return (serverOpen + 3600 > TimeTradeServer() + 2);
}

// 2 = the 16:00 New York hour of `day` is present, 1 = some earlier hour only, 0 = absent.
int NyDayStatus(const string symbol, const string day)
{
   MqlRates hours[];
   ArraySetAsSeries(hours, true);
   int got = CopyRates(symbol, PERIOD_H1, 0, 80, hours);
   if(got < 1)
      return 0;
   int status = 0;
   for(int i = 0; i < got; i++)
   {
      if(BarStillForming(hours[i].time))
         continue;
      datetime utc = ServerToUtc(hours[i].time);
      string slot = TradingDayOf(utc);
      if(slot != day)
         continue;
      NyClock c;
      NyClockOf(utc, c);
      if(c.hour == 16)
         return 2;
      status = 1;
   }
   return status;
}

// Closed New York days, oldest first, forming day excluded.
// Rollover-hour wicks (17:00–18:00 New York) contribute only their body,
// matching aggregateDays() in src/lib/data/aggregate.ts.
// rates[i].time is 17:00 New York on that trading day, in UTC.
bool BuildNyDays(const string symbol, const string throughDay, const int maxDays,
                 MqlRates &dst[], int &count, bool &hasCloseHour)
{
   count = 0;
   hasCloseHour = false;
   if(maxDays < 1 || StringLen(throughDay) < 10)
      return false;
   SymbolSelect(symbol, true);
   int want = maxDays * 24 + 72;
   if(want < 500)
      want = 500;
   if(want > 200000)
      want = 200000;
   MqlRates hours[];
   ArraySetAsSeries(hours, false);
   int got = CopyRates(symbol, PERIOD_H1, 0, want, hours);
   if(got < 24)
      return false;
   if(hours[0].time > hours[got - 1].time)
   {
      for(int i = 0; i < got / 2; i++)
      {
         MqlRates tmp = hours[i];
         hours[i] = hours[got - 1 - i];
         hours[got - 1 - i] = tmp;
      }
   }
   if(BarStillForming(hours[got - 1].time))
      got--;
   if(got < 24)
      return false;

   ArrayResize(dst, 0);
   string cur = "";
   datetime lastUtc = 0;
   bool hourSeen = false;
   for(int i = 0; i < got; i++)
   {
      double o = hours[i].open;
      double h = hours[i].high;
      double l = hours[i].low;
      double c = hours[i].close;
      if(!(o > 0.0 && h > 0.0 && l > 0.0 && c > 0.0))
         continue;
      datetime utc = ServerToUtc(hours[i].time);
      if(utc <= lastUtc)
         continue;
      lastUtc = utc;
      string slot = TradingDayOf(utc);
      if(slot == "" || slot > throughDay)
         continue;
      NyClock clk;
      NyClockOf(utc, clk);
      bool roll = (clk.hour == 17);
      double hi = (roll ? MathMax(o, c) : h);
      double lo = (roll ? MathMin(o, c) : l);
      if(slot != cur)
      {
         int n = ArraySize(dst);
         ArrayResize(dst, n + 1);
         int y, m, d;
         ParseYmd(slot, y, m, d);
         dst[n].time = NyCivilToUtc(y, m, d, 17);
         dst[n].open = o;
         dst[n].high = hi;
         dst[n].low = lo;
         dst[n].close = c;
         dst[n].tick_volume = 1;
         dst[n].spread = 0;
         dst[n].real_volume = 0;
         cur = slot;
      }
      else
      {
         int n = ArraySize(dst) - 1;
         if(hi > dst[n].high)
            dst[n].high = hi;
         if(lo < dst[n].low)
            dst[n].low = lo;
         dst[n].close = c;
         dst[n].tick_volume++;
      }
      if(slot == throughDay && clk.hour == 16)
         hourSeen = true;
   }
   count = ArraySize(dst);
   if(count > maxDays)
   {
      int drop = count - maxDays;
      for(int k = 0; k < maxDays; k++)
         dst[k] = dst[k + drop];
      ArrayResize(dst, maxDays);
      count = maxDays;
   }
   if(count < 1 || DayOfCloseUtc(dst[count - 1].time) != throughDay)
      hasCloseHour = false;
   else
      hasCloseHour = hourSeen;
   return (count > 0);
}

#endif

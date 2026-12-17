//+------------------------------------------------------------------+
//| Guard.mqh                                                        |
//| Europe/Prague clock for the FTMO daily-loss reset.               |
//|                                                                  |
//| Same rules as prague_date() in tests/pine_reference.py:          |
//| EU DST starts last Sunday of March 01:00 UTC and ends last       |
//| Sunday of October 01:00 UTC. Prague is UTC+2 in DST, else UTC+1. |
//|                                                                  |
//| datetime here is an absolute count. TimeToStruct / StructToTime  |
//| only pack and unpack that count; they do not apply a timezone.   |
//+------------------------------------------------------------------+
#ifndef FTMO_QS_GUARD_MQH
#define FTMO_QS_GUARD_MQH

bool PragueLeap(const int year)
{
   if(year % 400 == 0) return true;
   if(year % 100 == 0) return false;
   return (year % 4 == 0);
}

int PragueLastSunday(const int year, const int month)
{
   int dim[13] = {0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
   int d = dim[month];
   if(month == 2 && PragueLeap(year))
      d = 29;
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = year;
   dt.mon = month;
   dt.day = d;
   datetime t = StructToTime(dt);
   TimeToStruct(t, dt);
   // day_of_week: 0 = Sunday.
   return d - dt.day_of_week;
}

datetime PraguePack(const int year, const int month, const int day, const int hour)
{
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = year;
   dt.mon = month;
   dt.day = day;
   dt.hour = hour;
   return StructToTime(dt);
}

// utc is a real UTC datetime (TimeGMT), not the server clock.
bool PragueIsEuDst(const datetime utc)
{
   MqlDateTime dt;
   TimeToStruct(utc, dt);
   datetime start = PraguePack(dt.year, 3, PragueLastSunday(dt.year, 3), 1);
   datetime enddt = PraguePack(dt.year, 10, PragueLastSunday(dt.year, 10), 1);
   return (utc >= start && utc < enddt);
}

int PragueOffsetHours(const datetime utc)
{
   return (PragueIsEuDst(utc) ? 2 : 1);
}

int PragueYmd(const datetime utc)
{
   int off = PragueOffsetHours(utc);
   datetime local = utc + (datetime)(off * 3600);
   MqlDateTime dt;
   TimeToStruct(local, dt);
   return dt.year * 10000 + dt.mon * 100 + dt.day;
}

// Most recent Europe/Prague midnight, as a UTC datetime.
datetime PragueMidnightUtc(const datetime utc)
{
   int off = PragueOffsetHours(utc);
   datetime local = utc + (datetime)(off * 3600);
   MqlDateTime dt;
   TimeToStruct(local, dt);
   dt.hour = 0;
   dt.min = 0;
   dt.sec = 0;
   datetime shifted = StructToTime(dt);
   datetime midnight = shifted - (datetime)(off * 3600);
   int off2 = PragueOffsetHours(midnight);
   if(off2 != off)
      midnight = shifted - (datetime)(off2 * 3600);
   return midnight;
}

// Server-clock seconds ahead of UTC, rounded to the hour (FTMO is GMT+2/+3).
int ServerOffsetSeconds()
{
   int diff = (int)(TimeTradeServer() - TimeGMT());
   return (int)MathRound((double)diff / 3600.0) * 3600;
}

#endif

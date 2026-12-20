//+------------------------------------------------------------------+
//| Engine.mqh                                                       |
//| FTMO-QS v2.5-13zsk signal engine.                                |
//|                                                                  |
//| Direct port of Scanner f_engine and of src/lib/quant/engine.ts. |
//| Pine na is EMPTY_VALUE. ta.stdev is the population estimator.    |
//| Caller passes closed New York 17:00 days, oldest first.         |
//| ta.atr is Wilder RMA of true range, seeded with an SMA.         |
//| Regime is the previous bar's TSMOM score (the [1] in f_regime). |
//+------------------------------------------------------------------+
#ifndef FTMO_QS_ENGINE_MQH
#define FTMO_QS_ENGINE_MQH

struct EngineParams
{
   int    lb1;
   int    lb2;
   int    lb3;
   int    volLen;
   int    meanLen;
   int    atrLen;
   int    exitLen;
   int    maxBars;
   double regimeThr;
   double zIn;
   double stopAtr;
};

struct EngineBar
{
   int      sig;          // 1 buy, -1 sell, 2 close long, -2 close short, 0 none
   int      pos;          // position AFTER this closed bar
   int      fill;
   double   stop;
   double   dist;
   bool     stopHit;      // this bar traded through the stop
   string   reason;       // long, short, stop, mean, time, or empty
   double   z;
   double   regime;
   double   atr;
   double   closePx;
   double   exitMa;
   double   nextLong;     // display only, same formula as the strategy
   double   nextShort;
   datetime time;
   bool     warmed;
};

double EngineTanh(const double x)
{
   double xc = x;
   if(xc > 10.0) xc = 10.0;
   if(xc < -10.0) xc = -10.0;
   double e2 = MathExp(2.0 * xc);
   return (e2 - 1.0) / (e2 + 1.0);
}

bool EngineValid(const double v)
{
   return (v != EMPTY_VALUE && MathIsValidNumber(v));
}

double EngineTrueRange(const double h, const double l, const double prevClose)
{
   double a = h - l;
   double b = MathAbs(h - prevClose);
   double c = MathAbs(l - prevClose);
   double m = a;
   if(b > m) m = b;
   if(c > m) m = c;
   return m;
}

// Population standard deviation. Any EMPTY_VALUE in the window yields EMPTY_VALUE.
double EngineStdev(const double &ret[], const int i, const int length)
{
   if(length < 1 || i < length)
      return EMPTY_VALUE;
   int from = i - length + 1;
   double sum = 0.0;
   for(int k = from; k <= i; k++)
   {
      if(!EngineValid(ret[k]))
         return EMPTY_VALUE;
      sum += ret[k];
   }
   double mean = sum / length;
   double acc = 0.0;
   for(int k = from; k <= i; k++)
   {
      double d = ret[k] - mean;
      acc += d * d;
   }
   double var = acc / length;
   if(var < 0.0) var = 0.0;
   return MathSqrt(var);
}

double EngineComponent(const double &close[], const int i, const int lookback, const double vol)
{
   if(i < lookback || !EngineValid(vol) || vol <= 0.0)
      return EMPTY_VALUE;
   if(close[i] <= 0.0 || close[i - lookback] <= 0.0)
      return EMPTY_VALUE;
   double x = MathLog(close[i] / close[i - lookback]) / (vol * MathSqrt((double)lookback));
   return EngineTanh(x);
}

// Replay closed bars only. rates[0] is the oldest bar, rates[n-1] the newest
// closed bar. The forming bar must not be included.
bool EngineReplay(const MqlRates &rates[], const int n, const EngineParams &p, EngineBar &last)
{
   last.sig = 0;
   last.pos = 0;
   last.fill = -1;
   last.stop = 0.0;
   last.dist = 0.0;
   last.stopHit = false;
   last.reason = "";
   last.z = EMPTY_VALUE;
   last.regime = EMPTY_VALUE;
   last.atr = EMPTY_VALUE;
   last.closePx = 0.0;
   last.exitMa = EMPTY_VALUE;
   last.nextLong = 0.0;
   last.nextShort = 0.0;
   last.time = 0;
   last.warmed = false;
   if(n < 3)
      return false;

   double high[];
   double low[];
   double close[];
   double ret[];
   double atr[];
   double mean[];
   double exitMa[];
   double z[];
   double score[];
   double regime[];
   ArrayResize(high, n);
   ArrayResize(low, n);
   ArrayResize(close, n);
   ArrayResize(ret, n);
   ArrayResize(atr, n);
   ArrayResize(mean, n);
   ArrayResize(exitMa, n);
   ArrayResize(z, n);
   ArrayResize(score, n);
   ArrayResize(regime, n);
   ArrayInitialize(atr, EMPTY_VALUE);
   ArrayInitialize(mean, EMPTY_VALUE);
   ArrayInitialize(exitMa, EMPTY_VALUE);
   ArrayInitialize(z, EMPTY_VALUE);
   ArrayInitialize(score, EMPTY_VALUE);
   ArrayInitialize(regime, EMPTY_VALUE);

   for(int i = 0; i < n; i++)
   {
      high[i] = rates[i].high;
      low[i] = rates[i].low;
      close[i] = rates[i].close;
      ret[i] = EMPTY_VALUE;
      if(i > 0)
      {
         if(close[i] > 0.0 && close[i - 1] > 0.0)
            ret[i] = MathLog(close[i] / close[i - 1]);
      }
   }

   // Wilder ATR. The seed at index len-1 is the SMA of the first len true ranges.
   int len = p.atrLen;
   if(len >= 1 && n >= len)
   {
      double tr = high[0] - low[0];
      double seed = tr;
      for(int i = 1; i < len; i++)
      {
         tr = EngineTrueRange(high[i], low[i], close[i - 1]);
         seed += tr;
      }
      double prev = seed / len;
      atr[len - 1] = prev;
      for(int i = len; i < n; i++)
      {
         tr = EngineTrueRange(high[i], low[i], close[i - 1]);
         prev = (prev * (len - 1) + tr) / len;
         atr[i] = prev;
      }
   }

   if(p.meanLen >= 1 && n >= p.meanLen)
   {
      double sum = 0.0;
      for(int i = 0; i < n; i++)
      {
         sum += close[i];
         if(i >= p.meanLen)
            sum -= close[i - p.meanLen];
         if(i >= p.meanLen - 1)
            mean[i] = sum / p.meanLen;
      }
   }
   if(p.exitLen >= 1 && n >= p.exitLen)
   {
      double sum = 0.0;
      for(int i = 0; i < n; i++)
      {
         sum += close[i];
         if(i >= p.exitLen)
            sum -= close[i - p.exitLen];
         if(i >= p.exitLen - 1)
            exitMa[i] = sum / p.exitLen;
      }
   }

   for(int i = 0; i < n; i++)
   {
      double vol = EngineStdev(ret, i, p.volLen);
      double c1 = EngineComponent(close, i, p.lb1, vol);
      double c2 = EngineComponent(close, i, p.lb2, vol);
      double c3 = EngineComponent(close, i, p.lb3, vol);
      if(EngineValid(c1) && EngineValid(c2) && EngineValid(c3))
         score[i] = (c1 + c2 + c3) / 3.0;
      if(i > 0)
      {
         if(EngineValid(score[i - 1]))
            regime[i] = score[i - 1];
      }
      if(EngineValid(mean[i]) && EngineValid(atr[i]) && atr[i] > 0.0)
         z[i] = (close[i] - mean[i]) / atr[i];
   }

   // f_engine state. Stop is checked before the close exit. A stop does not
   // set exited, so a new signal may fire on that same close. A mean or time
   // exit does set exited, and blocks a new signal on that bar.
   int    pos = 0;
   int    fill = -1;
   double stop = 0.0;
   double dist = 0.0;
   for(int i = 0; i < n; i++)
   {
      int  sig = 0;
      bool exited = false;
      bool stopHit = false;
      string reason = "";

      if(pos != 0 && i >= fill)
      {
         bool hit = false;
         if(pos > 0)
            hit = (low[i] <= stop);
         else
            hit = (high[i] >= stop);
         if(hit)
         {
            stopHit = true;
            pos = 0;
            reason = "stop";
         }
         else
         {
            bool meanX = false;
            if(EngineValid(exitMa[i]))
            {
               if(pos > 0)
                  meanX = (close[i] > exitMa[i]);
               else
                  meanX = (close[i] < exitMa[i]);
            }
            bool timeX = (i - fill >= p.maxBars);
            if(meanX || timeX)
            {
               sig = (pos > 0 ? 2 : -2);
               exited = true;
               reason = (meanX ? "mean" : "time");
               pos = 0;
            }
         }
      }

      bool longSig = false;
      bool shortSig = false;
      if(EngineValid(regime[i]) && EngineValid(z[i]) && EngineValid(atr[i]) && atr[i] > 0.0)
      {
         if(regime[i] > p.regimeThr && z[i] < -p.zIn)
            longSig = true;
         else if(regime[i] < -p.regimeThr && z[i] > p.zIn)
            shortSig = true;
      }

      if(pos == 0 && !exited)
      {
         if(longSig)
         {
            pos = 1;
            fill = i + 1;
            dist = p.stopAtr * atr[i];
            stop = close[i] - dist;
            sig = 1;
            reason = "long";
         }
         else if(shortSig)
         {
            pos = -1;
            fill = i + 1;
            dist = p.stopAtr * atr[i];
            stop = close[i] + dist;
            sig = -1;
            reason = "short";
         }
      }

      if(i == n - 1)
      {
         last.sig = sig;
         last.pos = pos;
         last.fill = fill;
         last.stop = stop;
         last.dist = dist;
         last.stopHit = stopHit;
         last.reason = reason;
         last.z = z[i];
         last.regime = regime[i];
         last.atr = atr[i];
         last.closePx = close[i];
         last.exitMa = exitMa[i];
         last.time = rates[i].time;
         last.warmed = EngineValid(regime[i]);
         if(EngineValid(atr[i]) && p.meanLen >= 2 && n >= p.meanLen - 1)
         {
            double sumPrev = 0.0;
            int from = n - (p.meanLen - 1);
            for(int k = from; k < n; k++)
               sumPrev += close[k];
            double denom = 1.0 - 1.0 / p.meanLen;
            double base = sumPrev / p.meanLen;
            last.nextLong = (base - p.zIn * atr[i]) / denom;
            last.nextShort = (base + p.zIn * atr[i]) / denom;
         }
      }
   }
   return true;
}

#endif

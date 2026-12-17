//+------------------------------------------------------------------+
//| Sizing.mqh                                                       |
//| CPPI sizing from FTMO-QS.pine strategy.entry.                    |
//|                                                                  |
//| risk = max(0, min(kCush * cushion, cap, day room, stress)).      |
//| The alert formula in the same Pine file omits day room and the   |
//| leverage cap. This is the formula that places the order.         |
//| At openRisk = 0 it matches the Pine entry path, which only runs  |
//| when the strategy is flat. Open risk is subtracted so MaxOpen>1  |
//| cannot stack a full budget on top of a trade that is already on. |
//+------------------------------------------------------------------+
#ifndef FTMO_QS_SIZING_MQH
#define FTMO_QS_SIZING_MQH

double SoftFloor(const double acctSize, const double maxLossPct, const double safetyUsd)
{
   return acctSize - acctSize * maxLossPct / 100.0 + safetyUsd;
}

double RiskUsd(const double balance,
               const double dayStart,
               const double openRisk,
               const double acctSize,
               const double maxLossPct,
               const double dayLossPct,
               const double safetyUsd,
               const double kCush,
               const double capPct,
               const bool   useStress)
{
   double cushion = balance - SoftFloor(acctSize, maxLossPct, safetyUsd) - openRisk;
   double dayLoss = acctSize * dayLossPct / 100.0;
   double dayRoom = balance - (dayStart - dayLoss) - safetyUsd - openRisk;
   double stress;
   if(useStress)
      stress = acctSize * (dayLossPct - 0.15) / 100.0 / 2.2 - openRisk;
   else
      stress = 1.0e15;
   double risk = kCush * cushion;
   double cap = capPct * acctSize;
   if(cap < risk) risk = cap;
   if(dayRoom < risk) risk = dayRoom;
   if(stress < risk) risk = stress;
   if(risk < 0.0) risk = 0.0;
   return risk;
}

// Largest new loss that still leaves equity above both soft floors.
// Existing risk is the equity drop if current stops fill (from the current price).
double EquityRiskRoom(const double equity,
                      const double openRiskFromNow,
                      const double dayStart,
                      const double acctSize,
                      const double maxLossPct,
                      const double dayLossPct,
                      const double safetyUsd)
{
   double dailyBlock = dayStart - acctSize * dayLossPct / 100.0 + safetyUsd;
   double maxBlock = SoftFloor(acctSize, maxLossPct, safetyUsd);
   double roomDaily = equity - openRiskFromNow - dailyBlock;
   double roomMax = equity - openRiskFromNow - maxBlock;
   return MathMax(0.0, MathMin(roomDaily, roomMax));
}

// Pine: floor(min(rawUnits, levUnits) / step) * step.
double FloorLots(const double rawLots, const double levLots, const double lotStep)
{
   if(lotStep <= 0.0 || rawLots <= 0.0 || levLots <= 0.0)
      return 0.0;
   double steps = MathFloor(MathMin(rawLots, levLots) / lotStep + 1.0e-12);
   if(steps < 1.0)
      return 0.0;
   return steps * lotStep;
}

bool GuardBlocks(const double equity,
                 const double dayStart,
                 const double acctSize,
                 const double maxLossPct,
                 const double dayLossPct,
                 const double safetyUsd)
{
   if(dayStart <= 0.0)
      return true;
   double dailyFloor = dayStart - acctSize * dayLossPct / 100.0;
   double hardFloor = acctSize - acctSize * maxLossPct / 100.0;
   return (equity <= dailyFloor + safetyUsd || equity <= hardFloor + safetyUsd);
}

bool PassReached(const double equity, const double acctSize, const double targetPct, const double tpBuffer)
{
   if(targetPct <= 0.0)
      return false;
   return (equity >= acctSize * (1.0 + targetPct / 100.0) + tpBuffer);
}

#endif

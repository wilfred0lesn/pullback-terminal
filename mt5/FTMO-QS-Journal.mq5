//+------------------------------------------------------------------+
//| FTMO-QS-Journal.mq5                                              |
//| Service: skriver positioner og lukkede handler til en JSON-fil.  |
//| Læser kun. Sender, ændrer og lukker aldrig ordrer.               |
//| Forudsætter hedging-konto i USD.                                 |
//|                                                                  |
//| Fil: MQL5/Files/FTMO-QS-journal.json                             |
//| Hellere en gammel fil end en forkert: er positioner og historik  |
//| ikke enige, skrives der ikke, og "at" bliver stående.            |
//+------------------------------------------------------------------+
#property service
#property copyright   "FTMO-QS"
#property version     "1.10"
#property description "FTMO-QS journal export. Read-only: never sends orders."

#define JOURNAL_FILE    "FTMO-QS-journal.json"
#define JOURNAL_TMP     "FTMO-QS-journal.tmp"
#define HEARTBEAT_MS    60000
#define FOLLOWUP_MS     10000
#define STABLE_SECONDS  5
#define CLOSED_DAYS     30
#define VOLUME_EPS      0.0000001

// Alle handler (deals) for én position lagt sammen.
struct TradeSum
{
   long     id;
   string   symbol;
   int      side;
   double   inLots;
   double   outLots;
   double   inValue;
   double   outValue;
   double   sl;
   double   pnl;
   datetime openedServer;
   datetime closedServer;
   long     closeReason;
   long     magic;
};

// Risikoen gemmes, ellers flytter valutakursen tallet hele tiden.
string g_riskKey[];
double g_riskUsd[];

string g_state = "";

// Logger kun, når status skifter.
void LogState(const string state)
{
   if(state == g_state)
      return;
   g_state = state;
   Print("FTMO-QS-Journal: ", state);
}

//+------------------------------------------------------------------+
//| Tid. Serveren er New York + 7 timer, så den følger USA's skift   |
//| (set i serverens egen kurshistorik), ikke Europas som i EA'en.   |
//+------------------------------------------------------------------+
datetime NthSundayUtc(const int year, const int month, const int nth, const int hour)
{
   MqlDateTime dt;
   ZeroMemory(dt);
   dt.year = year;
   dt.mon = month;
   dt.day = 1;
   dt.hour = hour;
   datetime first = StructToTime(dt);
   TimeToStruct(first, dt);
   return first + ((7 - dt.day_of_week) % 7 + 7 * (nth - 1)) * 86400;
}

// USA: 2. søndag i marts 07:00 UTC til 1. søndag i november 06:00 UTC.
bool UsDst(const datetime utc)
{
   MqlDateTime dt;
   TimeToStruct(utc, dt);
   return (utc >= NthSundayUtc(dt.year, 3, 2, 7) && utc < NthSundayUtc(dt.year, 11, 1, 6));
}

// GMT+3 i sommertid, ellers GMT+2, ud fra tidspunktet selv.
datetime ServerToUtc(const datetime serverTime)
{
   datetime winter = serverTime - 2 * 3600;
   datetime summer = serverTime - 3 * 3600;
   if(UsDst(winter) && UsDst(summer))
      return summer;
   return winter;
}

//+------------------------------------------------------------------+
//| JSON                                                             |
//+------------------------------------------------------------------+
string JsonString(const string text)
{
   string out = "\"";
   int len = StringLen(text);
   for(int i = 0; i < len; i++)
   {
      int c = (int)StringGetCharacter(text, i);
      if(c < 32 || c > 126 || c == 34 || c == 92)
         out += StringFormat("\\u%04x", c);
      else
         out += StringSubstr(text, i, 1);
   }
   return out + "\"";
}

string JsonNumber(const double value, const int digits)
{
   double v = NormalizeDouble(value, digits);
   if(v == 0.0)
      v = 0.0; // undgår -0.00
   return DoubleToString(v, digits);
}

string JsonPrice(const double value, const int digits)
{
   return (value > 0.0 ? JsonNumber(value, digits) : "0");
}

string JsonTime(const datetime serverTime)
{
   return IntegerToString((long)ServerToUtc(serverTime));
}

int PriceDigits(const string symbol)
{
   long digits = 0;
   if(!SymbolInfoInteger(symbol, SYMBOL_DIGITS, digits))
      return 8;
   return (int)digits;
}

//+------------------------------------------------------------------+
//| Risiko i USD ved det første stop. "null" når den ikke kan regnes.|
//+------------------------------------------------------------------+
string JsonRisk(const long id, const string symbol, const int side,
                const double lots, const double entry, const double sl)
{
   if(sl <= 0.0 || entry <= 0.0 || lots <= 0.0)
      return "null";

   string key = IntegerToString(id) + "|" + DoubleToString(lots, 8) + "|" +
                DoubleToString(entry, 8) + "|" + DoubleToString(sl, 8);
   int n = ArraySize(g_riskKey);
   for(int i = 0; i < n; i++)
   {
      if(g_riskKey[i] == key)
         return JsonNumber(g_riskUsd[i], 2);
   }

   if(SymbolInfoInteger(symbol, SYMBOL_SELECT) == 0 && !SymbolSelect(symbol, true))
      return "null";
   double profit = 0.0;
   ENUM_ORDER_TYPE type = (side > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   if(!OrderCalcProfit(type, symbol, lots, entry, sl, profit))
      return "null";
   if(!MathIsValidNumber(profit) || profit == 0.0)
      return "null";

   if(ArrayResize(g_riskKey, n + 1) == n + 1 && ArrayResize(g_riskUsd, n + 1) == n + 1)
   {
      g_riskKey[n] = key;
      g_riskUsd[n] = MathAbs(profit);
   }
   return JsonNumber(MathAbs(profit), 2);
}

string ReasonText(const long reason)
{
   if(reason == (long)DEAL_REASON_SL)
      return "sl";
   if(reason == (long)DEAL_REASON_TP)
      return "tp";
   if(reason == (long)DEAL_REASON_SO)
      return "so";
   if(reason == (long)DEAL_REASON_EXPERT)
      return "expert";
   if(reason == (long)DEAL_REASON_CLIENT || reason == (long)DEAL_REASON_MOBILE ||
      reason == (long)DEAL_REASON_WEB)
      return "manual";
   return "other";
}

//+------------------------------------------------------------------+
//| Historik                                                         |
//+------------------------------------------------------------------+
// Hele historikken, så gamle IN-deals altid er med.
bool SelectHistory()
{
   return HistorySelect(0, TimeGMT() + 2 * 86400);
}

int FindTrade(const TradeSum &trades[], const long id)
{
   for(int i = ArraySize(trades) - 1; i >= 0; i--)
   {
      if(trades[i].id == id)
         return i;
   }
   return -1;
}

// Det første stop: fra åbningsordren, ellers fra selve IN-dealen.
double InitialStop(const ulong deal)
{
   ulong order = (ulong)HistoryDealGetInteger(deal, DEAL_ORDER);
   double sl = 0.0;
   if(order != 0 && HistoryOrderGetDouble(order, ORDER_SL, sl) && sl > 0.0)
      return sl;
   sl = HistoryDealGetDouble(deal, DEAL_SL);
   return (sl > 0.0 ? sl : 0.0);
}

// Kræver at SelectHistory() lige er kaldt.
bool CollectTrades(TradeSum &trades[])
{
   ArrayResize(trades, 0);
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         return false;
      long id = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(id == 0)
         continue; // saldo, kredit og lignende
      long type = HistoryDealGetInteger(deal, DEAL_TYPE);
      bool isTrade = (type == (long)DEAL_TYPE_BUY || type == (long)DEAL_TYPE_SELL);
      int k = FindTrade(trades, id);
      if(k < 0)
      {
         if(!isTrade)
            continue;
         k = ArraySize(trades);
         if(ArrayResize(trades, k + 1, 64) != k + 1)
            return false;
         trades[k].id = id;
         trades[k].symbol = HistoryDealGetString(deal, DEAL_SYMBOL);
         trades[k].side = 0;
         trades[k].inLots = 0.0;
         trades[k].outLots = 0.0;
         trades[k].inValue = 0.0;
         trades[k].outValue = 0.0;
         trades[k].sl = 0.0;
         trades[k].pnl = 0.0;
         trades[k].openedServer = 0;
         trades[k].closedServer = 0;
         trades[k].closeReason = -1;
         trades[k].magic = 0;
      }

      trades[k].pnl += HistoryDealGetDouble(deal, DEAL_PROFIT)
                     + HistoryDealGetDouble(deal, DEAL_SWAP)
                     + HistoryDealGetDouble(deal, DEAL_COMMISSION)
                     + HistoryDealGetDouble(deal, DEAL_FEE);
      if(!isTrade)
         continue;

      long entryKind = HistoryDealGetInteger(deal, DEAL_ENTRY);
      double lots = HistoryDealGetDouble(deal, DEAL_VOLUME);
      double price = HistoryDealGetDouble(deal, DEAL_PRICE);
      datetime when = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
      if(entryKind == (long)DEAL_ENTRY_IN)
      {
         if(trades[k].side == 0)
         {
            trades[k].side = (type == (long)DEAL_TYPE_BUY ? 1 : -1);
            trades[k].openedServer = when;
            trades[k].magic = HistoryDealGetInteger(deal, DEAL_MAGIC);
            trades[k].sl = InitialStop(deal);
         }
         trades[k].inLots += lots;
         trades[k].inValue += lots * price;
      }
      else if(entryKind == (long)DEAL_ENTRY_OUT || entryKind == (long)DEAL_ENTRY_OUT_BY)
      {
         trades[k].outLots += lots;
         trades[k].outValue += lots * price;
         if(when >= trades[k].closedServer)
         {
            trades[k].closedServer = when;
            trades[k].closeReason = HistoryDealGetInteger(deal, DEAL_REASON);
         }
      }
   }
   return true;
}

//+------------------------------------------------------------------+
//| Indhold                                                          |
//+------------------------------------------------------------------+
// Kort tekst, der ændrer sig, når der er noget nyt at skrive.
bool ReadSignature(string &signature)
{
   if(!SelectHistory())
      return false;
   signature = IntegerToString(HistoryDealsTotal()) + "|" +
               DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2);
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
   {
      if(PositionGetTicket(i) == 0)
         return false;
      signature += "|" + IntegerToString(PositionGetInteger(POSITION_IDENTIFIER)) +
                   "," + DoubleToString(PositionGetDouble(POSITION_VOLUME), 8) +
                   "," + DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), 8) +
                   "," + DoubleToString(PositionGetDouble(POSITION_SL), 8) +
                   "," + DoubleToString(PositionGetDouble(POSITION_TP), 8);
   }
   return true;
}

// Bygger alt efter "at". False betyder: skriv ikke, prøv igen.
bool BuildBody(string &body, string &problem)
{
   problem = "waiting: history not ready";
   if(!SelectHistory())
      return false;
   // En konto med saldo har mindst én indbetaling i historikken.
   if(HistoryDealsTotal() < 1)
      return false;
   TradeSum trades[];
   if(!CollectTrades(trades))
      return false;

   problem = "waiting: positions not ready";
   long openIds[];
   string openJson = "";
   int total = PositionsTotal();
   if(ArrayResize(openIds, total) != total)
      return false;
   for(int i = 0; i < total; i++)
   {
      if(PositionGetTicket(i) == 0)
         return false;
      long id = PositionGetInteger(POSITION_IDENTIFIER);
      string symbol = PositionGetString(POSITION_SYMBOL);
      int side = (PositionGetInteger(POSITION_TYPE) == (long)POSITION_TYPE_BUY ? 1 : -1);
      double lots = PositionGetDouble(POSITION_VOLUME);
      double entry = PositionGetDouble(POSITION_PRICE_OPEN);
      double stop = PositionGetDouble(POSITION_SL);
      double target = PositionGetDouble(POSITION_TP);
      datetime opened = (datetime)PositionGetInteger(POSITION_TIME);
      long magic = PositionGetInteger(POSITION_MAGIC);
      openIds[i] = id;

      int k = FindTrade(trades, id);
      if(k < 0 || trades[k].side == 0)
      {
         problem = "waiting: open position " + IntegerToString(id) + " has no IN deal yet";
         return false;
      }
      if(trades[k].sl > 0.0)
         stop = trades[k].sl;

      int digits = PriceDigits(symbol);
      if(i > 0)
         openJson += ",";
      openJson += "{\"id\":" + IntegerToString(id) +
                  ",\"symbol\":" + JsonString(symbol) +
                  ",\"side\":" + IntegerToString(side) +
                  ",\"lots\":" + JsonNumber(lots, 2) +
                  ",\"entry\":" + JsonNumber(entry, digits) +
                  ",\"sl\":" + JsonPrice(stop, digits) +
                  ",\"tp\":" + JsonPrice(target, digits) +
                  ",\"riskUsd\":" + JsonRisk(id, symbol, side, lots, entry, stop) +
                  ",\"openedAt\":" + JsonTime(opened) +
                  ",\"magic\":" + IntegerToString(magic) + "}";
   }

   string closedJson = "";
   datetime cutoff = TimeGMT() - CLOSED_DAYS * 86400;
   int count = ArraySize(trades);
   for(int i = 0; i < count; i++)
   {
      bool isOpen = false;
      for(int j = 0; j < total; j++)
      {
         if(openIds[j] == trades[i].id)
         {
            isOpen = true;
            break;
         }
      }
      if(isOpen)
         continue;
      // Væk fra positionerne, men ikke lukket i historikken: vent.
      if(trades[i].inLots <= 0.0 || MathAbs(trades[i].inLots - trades[i].outLots) > VOLUME_EPS)
      {
         problem = "waiting: position " + IntegerToString(trades[i].id) +
                   " is not open, but its deals do not add up";
         return false;
      }
      if(ServerToUtc(trades[i].closedServer) < cutoff)
         continue;

      string symbol = trades[i].symbol;
      int digits = PriceDigits(symbol);
      double entry = NormalizeDouble(trades[i].inValue / trades[i].inLots, digits);
      double exitPrice = trades[i].outValue / trades[i].outLots;
      if(closedJson != "")
         closedJson += ",";
      closedJson += "{\"id\":" + IntegerToString(trades[i].id) +
                    ",\"symbol\":" + JsonString(symbol) +
                    ",\"side\":" + IntegerToString(trades[i].side) +
                    ",\"lots\":" + JsonNumber(trades[i].inLots, 2) +
                    ",\"entry\":" + JsonNumber(entry, digits) +
                    ",\"sl\":" + JsonPrice(trades[i].sl, digits) +
                    ",\"riskUsd\":" + JsonRisk(trades[i].id, symbol, trades[i].side,
                                               trades[i].inLots, entry, trades[i].sl) +
                    ",\"openedAt\":" + JsonTime(trades[i].openedServer) +
                    ",\"exit\":" + JsonNumber(exitPrice, digits) +
                    ",\"closedAt\":" + JsonTime(trades[i].closedServer) +
                    ",\"pnlUsd\":" + JsonNumber(trades[i].pnl, 2) +
                    ",\"reason\":\"" + ReasonText(trades[i].closeReason) + "\"" +
                    ",\"magic\":" + IntegerToString(trades[i].magic) + "}";
   }

   body = ",\"balance\":" + JsonNumber(AccountInfoDouble(ACCOUNT_BALANCE), 2) +
          ",\"positions\":[" + openJson + "],\"closed\":[" + closedJson + "]}";
   problem = "";
   return true;
}

// Skriver til .tmp og omdøber, så ingen læser en halv fil.
bool WriteJournal(const string text)
{
   int h = FileOpen(JOURNAL_TMP, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return false;
   int written = (int)FileWriteString(h, text);
   FileClose(h);
   if(written < StringLen(text))
      return false;
   return FileMove(JOURNAL_TMP, 0, JOURNAL_FILE, FILE_REWRITE);
}

// Kurs og urealiseret resultat (inkl. swap) for åbne positioner, som MT5 selv viser dem.
// Holdes ude af body: tallene flytter sig hele tiden og må ikke tælle som en ændring.
string LiveJson()
{
   string json = "";
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
   {
      if(PositionGetTicket(i) == 0)
         continue;
      double px = PositionGetDouble(POSITION_PRICE_CURRENT);
      if(px <= 0.0)
         continue;
      if(json != "")
         json += ",";
      json += "{\"id\":" + IntegerToString(PositionGetInteger(POSITION_IDENTIFIER)) +
              ",\"px\":" + JsonNumber(px, PriceDigits(PositionGetString(POSITION_SYMBOL))) +
              ",\"pnlUsd\":" + JsonNumber(PositionGetDouble(POSITION_PROFIT) +
                                          PositionGetDouble(POSITION_SWAP), 2) + "}";
   }
   return "[" + json + "]";
}

bool AccountOnline(const long login)
{
   return (TerminalInfoInteger(TERMINAL_CONNECTED) != 0 && login != 0 &&
           AccountInfoInteger(ACCOUNT_LOGIN) == login);
}

void OnStart()
{
   long     login = 0;
   int      stableCount = 0;
   int      lastTotal = -1;
   string   lastSignature = "";
   string   lastBody = "";
   ulong    lastWrite = 0;
   bool     followUp = false;

   LogState("started, read-only");
   while(!IsStopped())
   {
      Sleep(1000);
      if(IsStopped())
         break;

      long current = AccountInfoInteger(ACCOUNT_LOGIN);
      if(current != login)
      {
         login = current;
         stableCount = 0;
         lastTotal = -1;
         lastSignature = "";
         lastBody = "";
         ArrayResize(g_riskKey, 0);
         ArrayResize(g_riskUsd, 0);
      }
      if(!AccountOnline(login) || AccountInfoDouble(ACCOUNT_BALANCE) <= 0.0)
      {
         stableCount = 0;
         lastTotal = -1;
         LogState("waiting: not connected");
         continue;
      }
      if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) != (long)ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      {
         LogState("waiting: account is not hedging");
         continue;
      }

      // Efter ny forbindelse skal antallet af positioner stå stille lidt.
      if(stableCount < STABLE_SECONDS)
      {
         int total = PositionsTotal();
         stableCount = (total == lastTotal ? stableCount + 1 : 0);
         lastTotal = total;
         continue;
      }

      // Skriv ved ændring, én gang til efter 10 s, ellers hvert minut (kurs og gevinst).
      string signature = "";
      if(!ReadSignature(signature))
         continue;
      ulong wait = (ulong)(followUp ? FOLLOWUP_MS : HEARTBEAT_MS);
      bool due = (lastBody == "" || GetTickCount64() - lastWrite >= wait);
      if(signature == lastSignature && !due)
         continue;

      string body = "";
      string problem = "";
      if(!BuildBody(body, problem))
      {
         LogState(problem);
         continue;
      }
      // Skiftede konto eller forbindelse undervejs, kasseres resultatet.
      if(!AccountOnline(login))
         continue;
      bool changed = (body != lastBody);
      if(!changed && !due)
      {
         lastSignature = signature;
         continue;
      }

      string text = "{\"v\":1,\"login\":" + IntegerToString(login) +
                    ",\"at\":" + IntegerToString((long)TimeGMT()) +
                    ",\"live\":" + LiveJson() + body;
      if(!WriteJournal(text))
      {
         LogState("could not write " + JOURNAL_FILE + ", error " + IntegerToString(GetLastError()));
         ResetLastError();
         continue;
      }
      lastSignature = signature;
      lastBody = body;
      lastWrite = GetTickCount64();
      followUp = changed;
      LogState("writing");
   }
   Print("FTMO-QS-Journal: stopped");
}

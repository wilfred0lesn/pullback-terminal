// KIRKEGÅRDEN: alt, projektet har testet med regler, der var låst på forhånd. Tallene er afskrevet fra rapporterne i research.
export interface Grave {
  d: string;
  name: string;
  idea: string;
  res: string;
  why: string;
}
export const GRAVES: Grave[] = [
  { d: "2026-12-20", name: "Turn of the month in stocks", idea: "Large funds must buy or sell stocks at the end of the month", res: "+36 bp 1997–2023, −13 bp since", why: "Worked for 25 years, but not in the 43 months after the researchers' data" },
  { d: "2026-12-20", name: "58 hourly rules in currencies", idea: "Working hours, weekend gaps, shocks, breakouts and currency strength", res: "0 of 58 met the requirement", why: "The strongest pattern gave 1.1 bp and cost 1.3 bp to trade" },
  { d: "2026-12-20", name: "Gotobi", idea: "USDJPY rises towards the Tokyo fix on Japanese payment days", res: "+1.6 bp per trade, p 0.14", why: "Can be luck, and it has lost since 2021" },
  { d: "2026-12-20", name: "London fix at month end", idea: "The price reverses after the 16:00 fix", res: "−0.8 bp per trade", why: "Loses after costs" },
  { d: "2026-11-18", name: "Round 4: trend, carry and momentum", idea: "The known currency factors, 23 variants", res: "0 of 23 met the requirement", why: "None could be told from luck when all 23 tries are counted" },
  { d: "2026-11-14", name: "The model on eight new cross pairs", idea: "The same rules on pairs it had never seen", res: "−0.02 R per trade, 106 trades", why: "That is why the eight pairs are not traded" },
  { d: "2026-11-14", name: "The first model", idea: "The original settings from the script", res: "−0.03 R per trade, 439 trades", why: "Lost on prices it was not built on, and was replaced" },
];

// Funktionskoder til kommandolinjen (Bloomberg-stil: KODE <GO>, evt. med et par foran: EURUSD HP <GO>).
// Én liste bruges til forslag mens man skriver, hjælpeskærmen og funktionspanelet.

export type FnId =
  | "FXC"
  | "WCRS"
  | "ECO"
  | "CORR"
  | "FWD"
  | "PASS"
  | "VOL"
  | "LAB"
  | "HP"
  | "GP"
  | "AKT"
  | "KANT"
  | "IMAP"
  | "EQS"
  | "SECT"
  | "MOV"
  | "DES"
  | "BTST"
  | "PORT"
  | "FASE"
  | "TOP"
  | "TV"
  | "BLP"
  | "ALRT"
  | "PINE"
  | "LOT"
  | "TOK"
  | "BLIND"
  | "TID"
  | "HELD"
  | "CRYPTO"
  | "BAL"
  | "NY"
  | "SET"
  | "OPDATER"
  | "HELP"
  | "LOGUD";

export interface Fn {
  code: FnId;
  /** Andre stavemåder der også virker */
  alias: string[];
  name: string;
  /** Det gamle danske navn: findes stadig, når man skriver det, men vises aldrig */
  da?: string;
  desc: string;
  /** Nøgle. Navnet på skærmen står i FN_GROUPS */
  group: "Marked" | "Aktier" | "Analyse" | "Konto" | "System";
  /** Kan tage et par foran eller bagefter (EURUSD HP) */
  takesSym?: boolean;
}

/** Grupperne i den rækkefølge, de vises: nøgle og navn */
export const FN_GROUPS: [Fn["group"], string][] = [
  ["Marked", "Market"],
  ["Aktier", "Stocks"],
  ["Analyse", "Analysis"],
  ["Konto", "Account"],
  ["System", "System"],
];
export const fnGroup = (g: Fn["group"]): string => FN_GROUPS.find(([id]) => id === g)?.[1] ?? g;

export const FUNCTIONS: Fn[] = [
  { code: "FXC", alias: ["CROSS", "KRYDS"], name: "Cross rates", da: "Krydskurser", desc: "All 8 currencies against each other, with change and heat map", group: "Marked" },
  { code: "WCRS", alias: ["RANK", "WCR"], name: "Ranked returns", da: "Rangerede afkast", desc: "Currencies ranked by return over the period", group: "Marked" },
  { code: "ECO", alias: ["KALENDER", "CAL", "WECO", "CALENDAR"], name: "Economic calendar", da: "Økonomisk kalender", desc: "This week's key figures in Copenhagen time", group: "Marked" },
  { code: "TOP", alias: ["N", "NEWS", "NYHEDER"], name: "News", da: "Nyheder", desc: "Headlines from Bloomberg, ForexLive, FXStreet, CNBC, the Fed and the ECB", group: "Marked" },
  { code: "TV", alias: ["LIVE", "VIDEO"], name: "Live TV", da: "Live-TV", desc: "Bloomberg TV and other news channels live", group: "Marked" },
  { code: "AKT", alias: ["EQ", "AKTIESIDE", "EQUITIES"], name: "Stocks page", da: "Aktiesiden", desc: "Separate stock screen: favourites, heat map, screener and stock analyses", group: "Aktier" },
  { code: "KANT", alias: ["MINKANT", "EDGE", "EGEN", "MYEDGE"], name: "My Edge", da: "Min kant", desc: "Your own manual trading from the FTMO journal: E[R], warnings and chance to pass (separate from C1)", group: "Konto" },
  { code: "CRYPTO", alias: ["KRYPTO", "COIN", "PHANTOM"], name: "Crypto", desc: "Five robots trade crypto on live prices with play money", group: "Marked" },
  { code: "IMAP", alias: ["HEATMAP", "VARMEKORT", "MAP"], name: "Stock heat map", da: "Aktie-varmekort", desc: "All stocks as tiles by market value, shaded by return and grouped by sector", group: "Aktier" },
  { code: "EQS", alias: ["SCREENER", "AKTIER", "STOCKS"], name: "Stock screener", da: "Aktie-screener", desc: "Sort and filter stocks by sector, return, RSI, volume and 52 weeks", group: "Aktier" },
  { code: "SECT", alias: ["SEKTOR", "SEKTORER", "BRANCHER", "BI", "SECTOR", "SECTORS"], name: "Sectors", da: "Brancher", desc: "Sectors ranked by return over every period", group: "Aktier" },
  { code: "MOV", alias: ["MOVERS", "MOST"], name: "Movers today", da: "Dagens bevægelser", desc: "Largest rises and falls, unusual volume and 52-week extremes", group: "Aktier" },
  { code: "DES", alias: ["AKTIE", "STOCK"], name: "Stock", da: "Aktie", desc: "DES AAPL shows chart, key figures and return against the sector", group: "Aktier" },
  { code: "GP", alias: ["CHART", "GPC"], name: "Price chart", da: "Kurschart", desc: "Show the pair in the chart", group: "Analyse", takesSym: true },
  { code: "HP", alias: ["HIST", "HISTORY"], name: "Price history", da: "Kurshistorik", desc: "Daily prices as a table, can be saved as CSV", group: "Analyse", takesSym: true },
  { code: "FWD", alias: ["FORWARD", "MONITOR"], name: "Forward monitor", da: "Forward-monitor", desc: "Does the model still work? Forward trades against the backtest (information only)", group: "Analyse" },
  { code: "PASS", alias: ["KELLY", "PASSCHANCE"], name: "Chance to pass and Kelly", da: "Pass-chance og Kelly", desc: "Chance to pass against the uncertainty in the edge, and Kelly as a reference (information only)", group: "Analyse" },
  { code: "VOL", alias: ["VOLA", "GARCH", "VOLATILITY"], name: "Volatility per pair", da: "Volatilitet pr. par", desc: "Conditional vol now, 21-day forecast and percentile per pair (information only)", group: "Analyse" },
  { code: "LAB", alias: ["KANDIDATER", "SKYGGE", "SHADOW", "CANDIDATES"], name: "Lab", desc: "Own page: candidates in shadow trading, 3D surfaces, time to a decision and round 4 (information only)", group: "Analyse" },
  { code: "BLIND", alias: ["BLINDT", "VETO", "BLINDTEST"], name: "Blind Test", da: "Blindtest", desc: "Hidden signals: take or skip, and see if your no is worth anything", group: "Analyse" },
  { code: "TID", alias: ["TIDSMASKINE", "TIMEMACHINE", "TIME"], name: "Time Machine", da: "Tidsmaskinen", desc: "What would have happened if the account had been opened in another month since 2013?", group: "Analyse" },
  { code: "HELD", alias: ["LUCK", "HELDMASKINE", "LUCKMACHINE"], name: "Luck Machine", da: "Heldmaskinen", desc: "Try thousands of random strategies, and check if a result is just luck", group: "Analyse" },
  { code: "CORR", alias: ["KORR", "CORRELATION"], name: "Correlation matrix", da: "Korrelationsmatrix", desc: "60-day correlation between all pairs", group: "Analyse", takesSym: true },
  { code: "BTST", alias: ["BACKTEST", "TRADES"], name: "Backtest trades", da: "Backtest-handler", desc: "All the model's trades with filter and CSV", group: "Analyse", takesSym: true },
  { code: "PORT", alias: ["RESULTAT", "BTCA", "RESULT", "RESULTS"], name: "Result against the model", da: "Resultat mod model", desc: "Your trades per pair and month, and against the model's", group: "Konto" },
  { code: "FASE", alias: ["PHASE"], name: "Change phase", da: "Skift fase", desc: "Challenge → Verification → Funded, with the risk rules of the phase", group: "Konto" },
  { code: "LOT", alias: ["LOTS", "BEREGNER", "CALC", "CALCULATOR"], name: "Lot Calculator", da: "Lotberegner", desc: "Lots and risk from stop, balance and FTMO's loss limits", group: "Konto", takesSym: true },
  { code: "TOK", alias: ["TOKENS", "TOKEN", "FORBRUG", "USAGE"], name: "Token usage", da: "Tokenforbrug", desc: "Tokens used on the project in total, per week and per day, against the period before", group: "Konto" },
  { code: "BAL", alias: ["BALANCE"], name: "Set balance", da: "Sæt balance", desc: "BAL 9150.20 sets the balance on the chosen account", group: "Konto" },
  { code: "NY", alias: ["NYKONTO", "NEW", "NEWACCOUNT"], name: "New account", da: "Ny konto", desc: "Create an account (10k, 100k …)", group: "Konto" },
  { code: "SET", alias: ["INDSTIL", "KONTO", "SETTINGS", "ACCOUNT"], name: "Settings", da: "Indstillinger", desc: "The account's rules and risk", group: "Konto" },
  { code: "BLP", alias: ["LAUNCHPAD", "PAD", "LAYOUT"], name: "Launchpad", desc: "Your own screens: choose boxes, sizes and several windows", group: "System" },
  { code: "ALRT", alias: ["ALERT", "NOTIF", "ALERTS", "NOTIFICATIONS"], name: "Notifications", da: "Notifikationer", desc: "A message at the daily close when there is something to do", group: "System" },
  { code: "PINE", alias: ["SCRIPT", "SCRIPTS"], name: "Pine scripts", da: "Pine-scripts", desc: "Copy the latest TradingView scripts", group: "System" },
  { code: "OPDATER", alias: ["REFRESH", "R", "UPDATE"], name: "Load prices", da: "Hent kurser", desc: "Update prices and signals now", group: "System" },
  { code: "HELP", alias: ["HJÆLP", "HJAELP", "?", "H"], name: "Help", da: "Hjælp", desc: "Daily routine, strategy and all functions", group: "System" },
  { code: "LOGUD", alias: ["LOGOUT", "EXIT", "SIGNOUT"], name: "Log out", da: "Log ud", desc: "End the session", group: "System" },
];

/** Er ordet en kode eller et alias? */
export const isFnWord = (w: string) => BY_WORD.has(w.trim().toUpperCase());

const BY_WORD = new Map<string, Fn>(FUNCTIONS.flatMap((f) => [[f.code, f] as [string, Fn], ...f.alias.map((a) => [a, f] as [string, Fn])]));

const BY_NAME = new Map<string, Fn>(FUNCTIONS.map((f) => [f.name.toUpperCase(), f]));

/** Navne på blade, hvor et af ordene også er en kode for noget andet (BTST, EQS, LOT). Står navnet alene, er det bladet. */
const SHEET_NAMES = new Set(["TRADES", "STOCKS", "LOT CALCULATOR"]);

export interface Parsed {
  fn: Fn | null;
  /** Par nævnt i kommandoen (findes i terminalen) */
  sym: string | null;
  /** Resten af ordene (fx beløbet efter BAL) */
  args: string[];
  /** Den rensede tekst */
  text: string;
}

/** Fortolk en kommandolinje: "EURUSD HP <GO>", "hp eurusd", "BAL 9150.20", "FXC". */
export function parseCommand(raw: string, syms: string[]): Parsed {
  const text = raw
    .trim()
    .toUpperCase()
    .replace(/<GO>|\bGO\b/g, "")
    .trim();
  const words = text.split(/\s+/).filter(Boolean);
  const symSet = new Set(syms);
  const norm = (w: string) => w.replace(/[^A-Z]/g, "");
  let fn: Fn | null = null;
  let sym: string | null = null;
  const args: string[] = [];
  // "TRADES" og "TRADES SHEET" er bladet Trades. "EURUSD TRADES" er stadig funktionen BTST
  const whole = words.join(" ");
  if (SHEET_NAMES.has(whole) || (words.length > 1 && words[words.length - 1] === "SHEET")) return { fn, sym, args: words, text };
  // Hele navnet på en funktion, som det står i listen: "Stocks page" er AKT og ikke EQS
  const named = BY_NAME.get(whole);
  if (named) return { fn: named, sym, args, text };
  for (const w of words) {
    const f = BY_WORD.get(w);
    if (!fn && f) fn = f;
    else if (!sym && symSet.has(norm(w))) sym = norm(w);
    else args.push(w);
  }
  // "EUR/USD" eller "EUR USD" skrevet i to ord
  if (!sym) {
    const joined = norm(text).slice(0, 6);
    if (!fn && symSet.has(joined)) sym = joined;
  }
  return { fn, sym, args, text };
}

export interface Suggestion {
  /** Teksten der køres, hvis forslaget vælges */
  run: string;
  code: string;
  name: string;
  kind: "fn" | "sym";
}

/** Forslag mens man skriver: funktioner og par der matcher det sidste ord. */
export function suggest(raw: string, syms: string[], max = 7): Suggestion[] {
  const text = raw.trim().toUpperCase();
  if (!text) return [];
  const words = text.split(/\s+/);
  const last = words[words.length - 1];
  const head = words.slice(0, -1);
  const headSym = head.find((w) => syms.includes(w.replace(/[^A-Z]/g, ""))) ?? null;
  const out: Suggestion[] = [];
  const fnScore = (f: Fn) =>
    f.code === last ? 0 : f.code.startsWith(last) ? 1 : f.alias.some((a) => a.startsWith(last)) ? 2 : last.length >= 3 && (f.name.toUpperCase().includes(last) || f.da?.toUpperCase().includes(last)) ? 3 : 9;
  for (const f of [...FUNCTIONS].sort((a, b) => fnScore(a) - fnScore(b))) {
    if (fnScore(f) === 9) continue;
    if (headSym && !f.takesSym) continue;
    out.push({ run: headSym ? `${headSym} ${f.code}` : f.code, code: headSym ? `${headSym} ${f.code}` : f.code, name: f.name, kind: "fn" });
  }
  if (!headSym) {
    const key = last.replace(/[^A-Z]/g, "");
    if (key) for (const s of syms) if (s.startsWith(key) || (key.length >= 3 && s.includes(key))) out.push({ run: s, code: s, name: "Show in chart", kind: "sym" });
  }
  return out.slice(0, max);
}

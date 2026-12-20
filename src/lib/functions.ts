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
  desc: string;
  group: "MARKED" | "AKTIER" | "ANALYSE" | "KONTO" | "SYSTEM";
  /** Kan tage et par foran eller bagefter (EURUSD HP) */
  takesSym?: boolean;
}

export const FUNCTIONS: Fn[] = [
  { code: "FXC", alias: ["CROSS", "KRYDS"], name: "Krydskurser", desc: "Alle 8 valutaer mod hinanden, med ændring og varmekort", group: "MARKED" },
  { code: "WCRS", alias: ["RANK", "WCR"], name: "Rangerede afkast", desc: "Valutaer rangeret efter afkast i perioden", group: "MARKED" },
  { code: "ECO", alias: ["KALENDER", "CAL", "WECO"], name: "Økonomisk kalender", desc: "Ugens nøgletal i dansk tid", group: "MARKED" },
  { code: "TOP", alias: ["N", "NEWS", "NYHEDER"], name: "Nyheder", desc: "Overskrifter fra Bloomberg, ForexLive, FXStreet, CNBC, Fed og ECB", group: "MARKED" },
  { code: "TV", alias: ["LIVE", "VIDEO"], name: "Live-TV", desc: "Bloomberg TV og andre nyhedskanaler live", group: "MARKED" },
  { code: "AKT", alias: ["EQ", "AKTIESIDE"], name: "Aktiesiden", desc: "Separat aktieskærm: favoritter, varmekort, screener og aktieanalyser", group: "AKTIER" },
  { code: "KANT", alias: ["MINKANT", "EDGE", "EGEN"], name: "Min kant", desc: "Din egen manuelle handel fra FTMO-journalen: E[R], advarsler og pass-chance (adskilt fra C1)", group: "KONTO" },
  { code: "CRYPTO", alias: ["KRYPTO", "COIN", "PHANTOM"], name: "Crypto", desc: "Fem robotter handler crypto på livekurser med legetøjspenge", group: "MARKED" },
  { code: "IMAP", alias: ["HEATMAP", "VARMEKORT", "MAP"], name: "Aktie-varmekort", desc: "Alle aktier som felter efter markedsværdi, farvet efter afkast og samlet pr. branche", group: "AKTIER" },
  { code: "EQS", alias: ["SCREENER", "AKTIER", "STOCKS"], name: "Aktie-screener", desc: "Sortér og filtrér aktier efter branche, afkast, RSI, volumen og 52 uger", group: "AKTIER" },
  { code: "SECT", alias: ["SEKTOR", "SEKTORER", "BRANCHER", "BI"], name: "Brancher", desc: "Brancher rangeret efter afkast i alle perioder", group: "AKTIER" },
  { code: "MOV", alias: ["MOVERS", "MOST"], name: "Dagens bevægelser", desc: "Største stigninger og fald, usædvanlig volumen og 52-ugers yderpunkter", group: "AKTIER" },
  { code: "DES", alias: ["AKTIE", "STOCK"], name: "Aktie", desc: "DES AAPL viser chart, nøgletal og afkast mod branchen", group: "AKTIER" },
  { code: "GP", alias: ["CHART", "GPC"], name: "Kurschart", desc: "Vis parret i chartet", group: "ANALYSE", takesSym: true },
  { code: "HP", alias: ["HIST"], name: "Kurshistorik", desc: "Dagskurser som tabel, kan hentes som CSV", group: "ANALYSE", takesSym: true },
  { code: "FWD", alias: ["FORWARD", "MONITOR"], name: "Forward-monitor", desc: "Virker modellen stadig? Forward-handler mod backtesten (kun info)", group: "ANALYSE" },
  { code: "PASS", alias: ["KELLY", "PASSCHANCE"], name: "Pass-chance og Kelly", desc: "Pass-chance mod usikkerheden i edge, og Kelly som reference (kun info)", group: "ANALYSE" },
  { code: "VOL", alias: ["VOLA", "GARCH"], name: "Volatilitet pr. par", desc: "Betinget vol nu, 21-dages prognose og percentil pr. par (kun info)", group: "ANALYSE" },
  { code: "LAB", alias: ["KANDIDATER", "SKYGGE", "SHADOW"], name: "Lab", desc: "Egen side: kandidater i skyggedrift, 3D-overflader, beslutningstid og runde 4 (kun info)", group: "ANALYSE" },
  { code: "BLIND", alias: ["BLINDT", "VETO"], name: "Blindtest", desc: "Skjulte signaler: tag eller spring over, og se om dit nej er noget værd", group: "ANALYSE" },
  { code: "TID", alias: ["TIDSMASKINE", "TIMEMACHINE"], name: "Tidsmaskinen", desc: "Hvad var der sket, hvis kontoen var åbnet en anden måned siden 2013?", group: "ANALYSE" },
  { code: "HELD", alias: ["LUCK", "HELDMASKINE"], name: "Heldmaskinen", desc: "Prøv tusindvis af tilfældige strategier, og tjek om et resultat bare er held", group: "ANALYSE" },
  { code: "CORR", alias: ["KORR"], name: "Korrelationsmatrix", desc: "60 dages korrelation mellem alle par", group: "ANALYSE", takesSym: true },
  { code: "BTST", alias: ["BACKTEST", "TRADES"], name: "Backtest-handler", desc: "Alle modellens handler med filter og CSV", group: "ANALYSE", takesSym: true },
  { code: "PORT", alias: ["RESULTAT", "BTCA"], name: "Resultat mod model", desc: "Dine handler pr. par og måned, og mod modellens", group: "KONTO" },
  { code: "FASE", alias: ["PHASE"], name: "Skift fase", desc: "Challenge → Verification → Funded, med fasens risikoregler", group: "KONTO" },
  { code: "LOT", alias: ["LOTS", "BEREGNER", "CALC"], name: "Lotberegner", desc: "Lots og risiko ud fra stop, balance og FTMO's tabslofter", group: "KONTO", takesSym: true },
  { code: "TOK", alias: ["TOKENS", "TOKEN", "FORBRUG"], name: "Tokenforbrug", desc: "Tokens brugt på projektet i alt, pr. uge og pr. dag, mod perioden før", group: "KONTO" },
  { code: "BAL", alias: ["BALANCE"], name: "Sæt balance", desc: "BAL 9150.20 sætter balancen på den valgte konto", group: "KONTO" },
  { code: "NY", alias: ["NYKONTO", "NEW"], name: "Ny konto", desc: "Opret en konto (10k, 100k …)", group: "KONTO" },
  { code: "SET", alias: ["INDSTIL", "KONTO"], name: "Indstillinger", desc: "Kontoens regler og risiko", group: "KONTO" },
  { code: "BLP", alias: ["LAUNCHPAD", "PAD", "LAYOUT"], name: "Launchpad", desc: "Dine egne skærmbilleder: vælg bokse, størrelser og flere vinduer", group: "SYSTEM" },
  { code: "ALRT", alias: ["ALERT", "NOTIF"], name: "Notifikationer", desc: "Besked ved daglig close, når der er noget at gøre", group: "SYSTEM" },
  { code: "PINE", alias: ["SCRIPT", "SCRIPTS"], name: "Pine-scripts", desc: "Kopiér de seneste TradingView-scripts", group: "SYSTEM" },
  { code: "OPDATER", alias: ["REFRESH", "R"], name: "Hent kurser", desc: "Opdatér kurser og signaler nu", group: "SYSTEM" },
  { code: "HELP", alias: ["HJÆLP", "HJAELP", "?", "H"], name: "Hjælp", desc: "Daglig rutine, strategi og alle funktioner", group: "SYSTEM" },
  { code: "LOGUD", alias: ["LOGOUT", "EXIT"], name: "Log ud", desc: "Afslut sessionen", group: "SYSTEM" },
];

const BY_WORD = new Map<string, Fn>(FUNCTIONS.flatMap((f) => [[f.code, f] as [string, Fn], ...f.alias.map((a) => [a, f] as [string, Fn])]));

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
    f.code === last ? 0 : f.code.startsWith(last) ? 1 : f.alias.some((a) => a.startsWith(last)) ? 2 : last.length >= 3 && f.name.toUpperCase().includes(last) ? 3 : 9;
  for (const f of [...FUNCTIONS].sort((a, b) => fnScore(a) - fnScore(b))) {
    if (fnScore(f) === 9) continue;
    if (headSym && !f.takesSym) continue;
    out.push({ run: headSym ? `${headSym} ${f.code}` : f.code, code: headSym ? `${headSym} ${f.code}` : f.code, name: f.name, kind: "fn" });
  }
  if (!headSym) {
    const key = last.replace(/[^A-Z]/g, "");
    if (key) for (const s of syms) if (s.startsWith(key) || (key.length >= 3 && s.includes(key))) out.push({ run: s, code: s, name: "Vis i chart", kind: "sym" });
  }
  return out.slice(0, max);
}

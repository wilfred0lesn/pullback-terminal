// Visningerne på Terminal og siderne. Ren data, så serveren, menuen, paletten og testene bruger det samme. Menuens blade står i sheets.ts.

export const VIEWS = [
  ["overblik", "Overview", "What should I do now, and how is the account?"],
  ["sammenlign", "Compare", "Accounts, pairs and your trades against the model's"],
  ["marked", "Market", "All pairs, currency strength, calendar and news"],
  ["analyse", "Analysis", "Monte Carlo, backtest and the model's distribution"],
  ["handler", "Trades", "Open trades, journal and system"],
  ["alt", "All", "All panels on one page"],
] as const;
export type View = (typeof VIEWS)[number][0];
export const VIEW_COOKIE = "qs_view";
/** Sat, mens man bruger siden. Mangler den, vises velkomstskærmen. */
export const HI_COOKIE = "qs_hi";
export const HI_SECONDS = 3 * 3600;
/** Et link direkte til noget bestemt springer velkomsten over */
export const showWelcome = (sp: Record<string, unknown>, seen: boolean) => "velkommen" in sp || (!seen && !["v", "fn", "ws", "mock", "par", "profil"].some((k) => k in sp));

export const parseView = (raw: unknown): View => VIEWS.find(([id]) => id === raw)?.[0] ?? "overblik";

/** Den visning, hvor et panel bor. Ukendte paneler findes i "alt". */
const HOME: Record<string, View> = {
  "sec-orders": "overblik",
  "sec-pos": "overblik",
  "sec-chart": "overblik",
  "sec-risk": "overblik",
  "sec-scan": "marked",
  "sec-mkt": "marked",
  "sec-news": "marked",
  "sec-tv": "marked",
  "sec-mc": "analyse",
  "sec-bt": "analyse",
  "sec-jrnl": "handler",
};
export const viewOf = (section: string): View => HOME[section] ?? "alt";

export const PAGES = [
  { id: "fx", href: "/", name: "Terminal", desc: "Signals, account, chart and risk", group: null },
  { id: "kant", href: "/kant", name: "My Edge", desc: "Your own trades, compared with the model", group: null },
  { id: "aktier", href: "/aktier", name: "Stocks", desc: "Heat map, screener and stock analyses", group: null },
  { id: "crypto", href: "/crypto", name: "Crypto", desc: "Five robots trade with play money", group: null },
  { id: "lab", href: "/lab", name: "Lab", desc: "Candidates being tested right now", group: "Test" },
  { id: "blind", href: "/blind", name: "Blind Test", desc: "Is your no to a signal worth anything?", group: "Test" },
  { id: "tid", href: "/tid", name: "Time Machine", desc: "What if the account had started in another month?", group: "Test" },
  { id: "held", href: "/held", name: "Luck Machine", desc: "How good can pure chance look?", group: "Test" },
  { id: "lot", href: "/beregner", name: "Lot Calculator", desc: "Lots from stop, balance and loss limits", group: "Værktøj" },
  { id: "cockpit", href: "/lab-ui", name: "MT5 Cockpit", desc: "Status of MT5 and the EA", group: "Værktøj" },
  { id: "tokens", href: "/tokens", name: "Tokens", desc: "Token usage on the project", group: "Værktøj" },
] as const;
/** De gamle danske navne: kan stadig skrives i kommandolinjen, men vises aldrig */
export const DANISH_NAMES: [string, string][] = [
  ["Marked", "/?v=marked"],
  ["Min kant", "/kant"],
  ["Aktier", "/aktier"],
  ["Overblik", "/?v=overblik"],
  ["Sammenlign", "/?v=sammenlign"],
  ["Analyse", "/?v=analyse"],
  ["Handler", "/?v=handler"],
  ["Alt", "/?v=alt"],
  ["Blindtest", "/blind"],
  ["Tidsmaskine", "/tid"],
  ["Heldmaskine", "/held"],
  ["Lotberegner", "/beregner"],
  ["MT5-cockpit", "/lab-ui"],
];
/** `group` er en nøgle. Overskrifterne på skærmen står i tegningslisten. */
export type PageId = (typeof PAGES)[number]["id"];

/** Funktioner, en adresse må åbne (/?fn=PORT). Kun visninger: intet, der ændrer en konto, henter kurser eller logger ud. */
const LINKABLE = new Set(["FXC", "WCRS", "ECO", "TOP", "TV", "GP", "HP", "FWD", "PASS", "VOL", "CORR", "BTST", "PORT", "LOT", "HELP", "PINE"]);
export const linkable = (code: string) => LINKABLE.has(code);

// Visningerne på FX-terminalen og siderne i menuen. Ren data, så serveren, menuen, paletten og testene bruger det samme.

export const VIEWS = [
  ["overblik", "Overblik", "Hvad skal jeg gøre nu, og hvordan står kontoen?"],
  ["sammenlign", "Sammenlign", "Konti, par og dine handler mod modellens"],
  ["marked", "Marked", "Alle par, valutastyrke, kalender og nyheder"],
  ["analyse", "Analyse", "Monte Carlo, backtest og modellens fordeling"],
  ["handler", "Handler", "Åbne handler, journal og system"],
  ["alt", "Alt", "Alle paneler på én side"],
] as const;
export type View = (typeof VIEWS)[number][0];
export const VIEW_COOKIE = "qs_view";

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
  { id: "fx", href: "/", name: "Terminal", desc: "Signaler, konto, chart og risiko", group: null },
  { id: "kant", href: "/kant", name: "Min kant", desc: "Dine egne handler og sammenligning med modellen", group: null },
  { id: "aktier", href: "/aktier", name: "Aktier", desc: "Varmekort, screener og aktieanalyser", group: null },
  { id: "crypto", href: "/crypto", name: "Crypto", desc: "Fem robotter handler med legetøjspenge", group: null },
  { id: "lab", href: "/lab", name: "Lab", desc: "Kandidater, der bliver testet lige nu", group: "Test" },
  { id: "blind", href: "/blind", name: "Blindtest", desc: "Er dit nej til et signal noget værd?", group: "Test" },
  { id: "tid", href: "/tid", name: "Tidsmaskine", desc: "Hvad nu, hvis kontoen var startet en anden måned?", group: "Test" },
  { id: "held", href: "/held", name: "Heldmaskine", desc: "Hvor godt kan ren tilfældighed se ud?", group: "Test" },
  { id: "lot", href: "/beregner", name: "Lotberegner", desc: "Lots ud fra stop, balance og tabslofter", group: "Værktøj" },
  { id: "cockpit", href: "/lab-ui", name: "MT5-cockpit", desc: "Status på MT5 og EA'en", group: "Værktøj" },
  { id: "tokens", href: "/tokens", name: "Tokens", desc: "Tokenforbrug på projektet", group: "Værktøj" },
] as const;
export type PageId = (typeof PAGES)[number]["id"];

/** Funktioner, en adresse må åbne (/?fn=PORT). Kun visninger: intet, der ændrer en konto, henter kurser eller logger ud. */
const LINKABLE = new Set(["FXC", "WCRS", "ECO", "TOP", "TV", "GP", "HP", "FWD", "PASS", "VOL", "CORR", "BTST", "PORT", "LOT", "HELP"]);
export const linkable = (code: string) => LINKABLE.has(code);

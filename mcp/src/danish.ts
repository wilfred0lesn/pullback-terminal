// Serveren sender dansk tekst; brugeren skal se engelsk. Kun kendte tekster oversættes, ordret efter mening.
// En ukendt tekst gættes ikke: den bliver stående i et felt, der ender på _original_danish, så intet forbehold går tabt.
// tests/mcp.test.ts tjekker listen mod serverens egne konstanter.

const EXACT: Record<string, string> = {
  // Forbehold (dashboard-calc.ts)
  "Simulering ud fra historiske handler – usikker": "Simulation based on historical trades – uncertain",
  "C1's edge efter omkostninger er lille: ca. +0.04R pr. handel out-of-sample, t≈0.9. Positiv, ikke bevist.":
    "C1's edge after costs is small: about +0.04R per trade out-of-sample, t≈0.9. Positive, not proven.",
  "Simuleringen antager, at fremtidige handler ligner de historiske. Det er ikke sikkert.": "The simulation assumes that future trades resemble the historical ones. That is not certain.",
  "Swap, spread og slippage er medregnet som estimater; faktiske fills kan afvige, især i rollover-timen.":
    "Swap, spread and slippage are included as estimates; actual fills may differ, especially during the rollover hour.",
  "Daglig tabsgrænse måles fra saldoen ved midnat serverstid (23:00 dansk tid det meste af året).":
    "The daily loss limit is measured from the balance at midnight server time (23:00 Danish time for most of the year).",
  "Pass-chancen afhænger mere af den ukendte sande edge end af sizing. Se intervallet.": "The chance of passing depends more on the unknown true edge than on sizing. See the interval.",
  "Beregnet på lukket balance uden flydende P/L. FTMO måler på equity – tjek equity i MT5, før du handler.":
    "Calculated on the closed balance without floating P/L. FTMO measures equity – check equity in MT5 before you trade.",
  "Sandsynlighed for ikke at ramme max-loss-gulvet inden for horisonten. Ikke en garanti.": "Probability of not hitting the max-loss floor within the horizon. Not a guarantee.",
  "Regnet med én åben handel ad gangen.": "Calculated with one open trade at a time.",
  // Tilstande
  "Afventer serverens måling": "Waiting for the server's measurement",
  "Databasen kunne ikke læses. Prøv igen om lidt.": "The database could not be read. Try again shortly.",
  "Beregningen fejlede på serveren.": "The calculation failed on the server.",
  "Der er endnu ingen markedsdata. Afventer første opdatering.": "There is no market data yet. Waiting for the first update.",
  "Markedsdata har et gammelt format og opdateres ved næste kørsel.": "The market data has an old format and will be updated at the next run.",
  "For få historiske handler til simulering": "Too few historical trades for a simulation",
  "Simuleringen kunne ikke køres for kontoen": "The simulation could not be run for this account",
  "Ingen nye signaler ved seneste close.": "No new signals at the latest close.",
  "Ingen åbne positioner.": "No open positions.",
  "Ingen aktive konti. Opret en konto under KONTO.": "No active accounts. Create an account on the terminal's account page.",
  "Seneste opdatering fejlede": "The latest update failed",
  // Positioner (derive.ts)
  "ingen data": "no data",
  "Stop ser ud til at være ramt — tjek MT5": "The stop appears to have been hit — check MT5",
  "Modellen er ude af handlen — luk": "The model is out of the trade — close it",
  // MT5 (mt5watch.ts)
  "Mac'en har ikke meldt ind": "The Mac has not reported in",
  "Tænd Mac'en, åbn MT5, og tjek at Algo Trading er grøn.": "Turn on the Mac, open MT5, and check that Algo Trading is green.",
  "MT5 kører ikke": "MT5 is not running",
  "Åbn MT5 på Mac'en, og tjek at Algo Trading er grøn.": "Open MT5 on the Mac, and check that Algo Trading is green.",
  "Algo Trading er slået fra": "Algo Trading is turned off",
  "Tryk på Algo Trading i MT5, så knappen bliver grøn.": "Press Algo Trading in MT5 so the button turns green.",
  "EA'en er ikke på et chart": "The EA is not on a chart",
  "Træk FTMO-QS ind på et chart i MT5.": "Drag FTMO-QS onto a chart in MT5.",
  // Login
  "Forkert adgangskode": "Wrong password",
  "Forkert brugernavn eller adgangskode": "Wrong username or password",
  "Adgangskode er ikke konfigureret": "No password is configured on the server",
  "Ugyldig forespørgsel": "Invalid request",
  "Login er midlertidigt utilgængeligt. Prøv igen om lidt.": "Login is temporarily unavailable. Try again shortly.",
};

const CLOCK = "(\\d{1,2}[.:]\\d{2})";
const R = "([+−-]?\\d+(?:\\.\\d+)?)";
const PATTERNS: [RegExp, string][] = [
  [/^Horisont: de næste (\d+) handler\.$/, "Horizon: the next $1 trades."],
  [
    new RegExp(`^95 %-interval for edge pr\\. handel: ${R}…${R}R \\(centrum ${R}R, n=(\\d+), out-of-sample\\)\\. Positiv, ikke bevist\\.$`),
    "95% interval for edge per trade: $1…$2R (centre $3R, n=$4, out-of-sample). Positive, not proven.",
  ],
  [
    new RegExp(`^Rollover-timen \\(kl\\. ${CLOCK}–${CLOCK} dansk tid\\): spreadet er bredt\\. Vent til efter kl\\. ${CLOCK}\\.$`),
    "Rollover hour ($1–$2 Danish time): the spread is wide. Wait until after $3.",
  ],
  [
    new RegExp(`^Dagen lukker kl\\. ${CLOCK} dansk tid\\. Handl før da, ellers efter kl\\. ${CLOCK} — ikke i rollover-timen\\.$`),
    "The day closes at $1 Danish time. Trade before then, otherwise after $2 — not during the rollover hour.",
  ],
  [/^Tidsstop \((\d+) bars\)$/, "Time stop ($1 bars)"],
  [/^Close krydsede SMA(\d+)$/, "The close crossed SMA$1"],
  [/^Exit når close ([<>]) (\d+(?:\.\d+)?|–)$/, "Exit when the close is $1 $2"],
  [/^Exit når close ([<>]) (\d+(?:\.\d+)?|–) — udløses ved dagens close, hvis kursen holder$/, "Exit when the close is $1 $2 — triggers at today's close if the price holds"],
  [/^For mange forsøg\. Prøv igen om (\d+) minutter\.$/, "Too many attempts. Try again in $1 minutes."],
];

/** Serveren sender nu engelsk; en ældre server sender dansk. En tekst slipper kun uændret igennem, når den tydeligt er engelsk og intet dansk indeholder. */
const DANISH = /[æøå]|\b(og|er|ikke|det|den|til|af|en|et|som|kan|handler|dansk|ingen|mangler|fejl|efter|fra|med|ved|tjek|luk)\b/i;
const ENGLISH = /\b(the|in|onto|this|is|are|not|of|and|with|when|has|no|time|could|before|trades?|after|invalid|wrong|waiting|missing|again)\b/i;
const isEnglish = (s: string) => ENGLISH.test(s) && !DANISH.test(s);

/** Engelsk udgave af en kendt dansk tekst (en engelsk tekst er uændret), ellers null */
export function english(danish: string): string | null {
  const s = danish.trim();
  if (Object.hasOwn(EXACT, s)) return EXACT[s];
  for (const [re, to] of PATTERNS) if (re.test(s)) return s.replace(re, to);
  return isEnglish(s) ? s : null;
}

/** Engelsk etiket til en sektion uden data, når dens egen tekst er ukendt. Bygger kun på serverens kode. */
const CODES: Record<string, string> = {
  no_snapshot: "There is no market data yet.",
  snapshot_outdated: "The market data has an old format.",
  db_unavailable: "The database could not be read.",
  not_computable: "This cannot be calculated reliably right now.",
  internal: "The server had an error.",
  no_signals: "No new signals.",
  no_open_positions: "No open positions.",
  no_accounts: "No active accounts.",
  not_applicable: "Does not apply to this account.",
};
export const codeLabel = (code: unknown) => (typeof code === "string" && Object.hasOwn(CODES, code) ? CODES[code] : "No data available.");

/** Tekst til visning, og originalen når den ikke kunne oversættes */
export function textOf(danish: string, fallback: string): { text: string; original_danish?: string } {
  const en = english(danish);
  return en === null ? { text: fallback, original_danish: danish } : { text: en };
}

const FIELDS: Record<string, { to: string; fallback: (o: Record<string, unknown>) => string }> = {
  message: { to: "message", fallback: (o) => codeLabel(o.code ?? o.reason) },
  why: { to: "why", fallback: () => "See why_original_danish." },
  adviceDk: { to: "advice", fallback: () => "See advice_original_danish." },
  lastError: { to: "lastError", fallback: () => "The latest update failed. See lastError_original_danish." },
};

/** Kopi af et svar med alle kendte danske tekster på engelsk. Tal, koder og navne røres ikke. */
export function localize(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(localize);
  if (!node || typeof node !== "object") return node;
  const o = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    const field = Object.hasOwn(FIELDS, k) ? FIELDS[k] : undefined;
    if (field && typeof v === "string" && v) {
      const t = textOf(v, field.fallback(o));
      out[field.to] = t.text;
      if (t.original_danish) out[`${field.to}_original_danish`] = t.original_danish;
    } else if (k === "captions" && Array.isArray(v)) {
      const all = v.map(String);
      out.captions = all.map(english).filter((x) => x !== null);
      const unknown = all.filter((x) => english(x) === null);
      if (unknown.length) out.captions_original_danish = unknown;
    } else out[field?.to ?? k] = localize(v);
  }
  return out;
}

// Kommandolinjen på aktiesiden: AAPL <GO>, DES AAPL, ADD MSFT, DEL MSFT, IMAP/EQS/SECT/MOV, FX (tilbage), HJÆLP.
// Symboler skal findes i terminalens aktieunivers — brugerinput sendes aldrig videre til datakilden.

import type { Suggestion } from "@/lib/functions";

export type StockView = "map" | "screen" | "sectors" | "movers";

export type StockCmd =
  | { kind: "show"; sym: string }
  | { kind: "view"; view: StockView }
  | { kind: "add"; sym: string }
  | { kind: "del"; sym: string }
  | { kind: "analyses"; sym: string | null }
  | { kind: "fx" }
  | { kind: "kant" }
  | { kind: "lab" }
  | { kind: "help" }
  | { kind: "unknown"; text: string };

interface Cmd {
  code: string;
  alias: string[];
  name: string;
  desc: string;
  takesSym?: boolean;
  view?: StockView;
}

export const STOCK_CMDS: Cmd[] = [
  { code: "DES", alias: ["AKTIE", "STOCK", "GP"], name: "Aktie", desc: "DES AAPL (eller bare AAPL) viser chart, nøgletal og analyser", takesSym: true },
  { code: "ANA", alias: ["ANALYSE", "ANALYSER"], name: "Analyser", desc: "AAPL ANA går direkte til aktiens analyser", takesSym: true },
  { code: "ADD", alias: ["TILFØJ", "TILFOJ", "FAV"], name: "Tilføj favorit", desc: "ADD MSFT sætter aktien på favoritlisten (højst 20)", takesSym: true },
  { code: "DEL", alias: ["FJERN", "SLET"], name: "Fjern favorit", desc: "DEL MSFT fjerner aktien fra favoritlisten", takesSym: true },
  { code: "IMAP", alias: ["HEATMAP", "VARMEKORT", "MAP"], name: "Varmekort", desc: "Alle aktier som felter efter markedsværdi, farvet efter afkast", view: "map" },
  { code: "EQS", alias: ["SCREENER", "AKTIER", "STOCKS"], name: "Screener", desc: "Sortér og filtrér aktier efter branche, afkast, RSI og volumen", view: "screen" },
  { code: "SECT", alias: ["SEKTOR", "SEKTORER", "BRANCHER", "BI"], name: "Brancher", desc: "Brancher rangeret efter afkast", view: "sectors" },
  { code: "MOV", alias: ["MOVERS", "MOST"], name: "Bevægelser", desc: "Største stigninger og fald, usædvanlig volumen, 52-ugers yderpunkter", view: "movers" },
  { code: "FX", alias: ["TERMINAL", "FXT", "HJEM"], name: "FX-terminal", desc: "Tilbage til FX-terminalen" },
  { code: "KANT", alias: ["MINKANT", "EDGE", "EGEN"], name: "Min kant", desc: "Din egen manuelle handel (FTMO-journal)" },
  { code: "LAB", alias: ["SKYGGE", "KANDIDATER"], name: "Lab", desc: "Kandidater i skyggedrift, 3D-overflader og runde 4" },
  { code: "HJÆLP", alias: ["HELP", "HJAELP", "?", "H"], name: "Hjælp", desc: "Alle koder på aktiesiden" },
];

const BY_WORD = new Map<string, Cmd>(STOCK_CMDS.flatMap((c) => [[c.code, c] as [string, Cmd], ...c.alias.map((a) => [a, c] as [string, Cmd])]));
const isSymWord = (w: string) => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(w);

export function parseStockCmd(raw: string, known: (sym: string) => boolean): StockCmd | null {
  const text = raw
    .trim()
    .toUpperCase()
    .replace(/<GO>|\bGO\b/g, "")
    .trim();
  if (!text) return null;
  const words = text.split(/\s+/);
  let cmd: Cmd | undefined;
  let sym: string | null = null;
  for (const w of words) {
    // Et kendt symbol vinder over et alias med samme stavemåde (fx en aktie der hedder "H")
    if (!sym && known(w)) sym = w;
    else if (!cmd && BY_WORD.get(w)) cmd = BY_WORD.get(w);
    else if (!sym && isSymWord(w) && !BY_WORD.get(w)) return { kind: "unknown", text: `${w} er ikke i terminalens aktieunivers` };
  }
  if (!cmd) return sym && words.length === 1 ? { kind: "show", sym } : { kind: "unknown", text };
  if (cmd.view) return { kind: "view", view: cmd.view };
  switch (cmd.code) {
    case "DES":
      return sym ? { kind: "show", sym } : { kind: "view", view: "screen" };
    case "ANA":
      return { kind: "analyses", sym };
    case "ADD":
      return sym ? { kind: "add", sym } : { kind: "unknown", text: `${text} (mangler symbol, fx ADD MSFT)` };
    case "DEL":
      return sym ? { kind: "del", sym } : { kind: "unknown", text: `${text} (mangler symbol, fx DEL MSFT)` };
    case "FX":
      return { kind: "fx" };
    case "KANT":
      return { kind: "kant" };
    case "LAB":
      return { kind: "lab" };
    default:
      return { kind: "help" };
  }
}

/** Forslag: koder og aktier (symbol eller navn) der matcher det sidste ord. */
export function suggestStock(raw: string, universe: { sym: string; name: string }[], max = 8): Suggestion[] {
  const text = raw.trim().toUpperCase();
  if (!text) return [];
  const words = text.split(/\s+/);
  const last = words[words.length - 1];
  const head = words.slice(0, -1);
  const headCmd = head.map((w) => BY_WORD.get(w)).find(Boolean);
  const headSym = head.find((w) => universe.some((u) => u.sym === w)) ?? null;
  const out: Suggestion[] = [];
  if (!headCmd)
    for (const c of STOCK_CMDS) {
      if (!(c.code.startsWith(last) || c.alias.some((a) => a.startsWith(last)))) continue;
      if (headSym && !c.takesSym) continue;
      const run = headSym ? `${headSym} ${c.code}` : c.code;
      out.push({ run, code: run, name: c.name, kind: "fn" });
    }
  if (!headSym && last.length >= 1) {
    const bySym = universe.filter((u) => u.sym.startsWith(last));
    const byName = last.length >= 3 ? universe.filter((u) => !u.sym.startsWith(last) && u.name.toUpperCase().includes(last)) : [];
    for (const u of [...bySym, ...byName]) {
      const run = [...head, u.sym].join(" ");
      out.push({ run, code: run, name: u.name, kind: "sym" });
    }
  }
  return out.slice(0, max);
}

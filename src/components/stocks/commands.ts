// Kommandolinjen på aktiesiden: AAPL <GO>, DES AAPL, ADD MSFT, DEL MSFT, IMAP/EQS/SECT/MOV, TERMINAL (tilbage), HELP. De danske koder virker stadig som aliaser.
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
  /** De gamle danske koder: virker stadig, men vises ikke */
  old?: string[];
  name: string;
  desc: string;
  takesSym?: boolean;
  view?: StockView;
}

export const STOCK_CMDS: Cmd[] = [
  { code: "DES", alias: ["STOCK", "GP"], old: ["AKTIE"], name: "Stock", desc: "DES AAPL (or just AAPL) shows chart, key numbers and analyses", takesSym: true },
  { code: "ANA", alias: ["ANALYSIS", "ANALYSES"], old: ["ANALYSE", "ANALYSER"], name: "Analyses", desc: "AAPL ANA goes straight to the stock's analyses", takesSym: true },
  { code: "ADD", alias: ["FAV"], old: ["TILFØJ", "TILFOJ"], name: "Add favourite", desc: "ADD MSFT puts the stock on the list of favourites (at most 20)", takesSym: true },
  { code: "DEL", alias: ["REMOVE", "DELETE"], old: ["FJERN", "SLET"], name: "Remove favourite", desc: "DEL MSFT removes the stock from the list of favourites", takesSym: true },
  { code: "IMAP", alias: ["HEATMAP", "MAP"], old: ["VARMEKORT"], name: "Heat map", desc: "All stocks as tiles by market value, shaded by return", view: "map" },
  { code: "EQS", alias: ["SCREENER", "STOCKS"], old: ["AKTIER"], name: "Screener", desc: "Sort and filter stocks by sector, return, RSI and volume", view: "screen" },
  { code: "SECT", alias: ["SECTOR", "SECTORS", "BI"], old: ["SEKTOR", "SEKTORER", "BRANCHER"], name: "Sectors", desc: "Sectors ranked by return", view: "sectors" },
  { code: "MOV", alias: ["MOVERS", "MOST"], name: "Movers", desc: "Largest rises and falls, unusual volume, 52-week extremes", view: "movers" },
  { code: "TERMINAL", alias: ["FX", "FXT", "HOME"], old: ["HJEM"], name: "Terminal", desc: "Back to the terminal" },
  { code: "EDGE", alias: ["MYEDGE"], old: ["KANT", "MINKANT", "EGEN"], name: "My Edge", desc: "Your own manual trading (FTMO journal)" },
  { code: "LAB", alias: ["SHADOW", "CANDIDATES"], old: ["SKYGGE", "KANDIDATER"], name: "Lab", desc: "Candidates in shadow trading, 3D surfaces and round 4" },
  { code: "HELP", alias: ["?", "H"], old: ["HJÆLP", "HJAELP"], name: "Help", desc: "All codes on Stocks" },
];

const spellings = (c: Cmd) => [...c.alias, ...(c.old ?? [])];
const BY_WORD = new Map<string, Cmd>(STOCK_CMDS.flatMap((c) => [[c.code, c] as [string, Cmd], ...spellings(c).map((a) => [a, c] as [string, Cmd])]));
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
    else if (!sym && isSymWord(w) && !BY_WORD.get(w)) return { kind: "unknown", text: `${w} is not among the terminal's stocks` };
  }
  if (!cmd) return sym && words.length === 1 ? { kind: "show", sym } : { kind: "unknown", text };
  if (cmd.view) return { kind: "view", view: cmd.view };
  switch (cmd.code) {
    case "DES":
      return sym ? { kind: "show", sym } : { kind: "view", view: "screen" };
    case "ANA":
      return { kind: "analyses", sym };
    case "ADD":
      return sym ? { kind: "add", sym } : { kind: "unknown", text: `${text} (symbol missing, e.g. ADD MSFT)` };
    case "DEL":
      return sym ? { kind: "del", sym } : { kind: "unknown", text: `${text} (symbol missing, e.g. DEL MSFT)` };
    case "TERMINAL":
      return { kind: "fx" };
    case "EDGE":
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
      if (!(c.code.startsWith(last) || spellings(c).some((a) => a.startsWith(last)))) continue;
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

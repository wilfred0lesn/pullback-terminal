// Bladene i menuen, delene af Terminal, og hvad en kommando betyder uden for Terminal. Ren data og regning.
import { LIVE_SYMBOLS } from "./config";
import { isFnWord, parseCommand, suggest, type FnId, type Suggestion } from "./functions";
import { DANISH_NAMES, linkable, PAGES, VIEWS, type PageId, type View } from "./views";

export type SheetId = "terminal" | "marked" | "kant" | "aktier" | "crypto" | "mere";

/** Menuen i tegningshovedet. Tasterne er de samme på alle sider. */
export const SHEETS: { id: Exclude<SheetId, "mere">; name: string; href: string; key: string; desc: string }[] = [
  { id: "terminal", name: "Terminal", href: "/?v=overblik", key: "1", desc: "Today's actions, the prices and room to the loss limits" },
  { id: "marked", name: "Market", href: "/?v=marked", key: "2", desc: "All pairs, currency strength, calendar and news" },
  { id: "kant", name: "My Edge", href: "/kant", key: "3", desc: "Your own trades, compared with the model" },
  { id: "aktier", name: "Stocks", href: "/aktier", key: "4", desc: "Heat map, screener and stock analyses" },
  { id: "crypto", name: "Crypto", href: "/crypto", key: "5", desc: "Five robots trade with play money" },
];
export const MORE_KEY = "6";

/** Delene af Terminal. Marked er sit eget blad. */
export const PARTS = VIEWS.filter(([id]) => id !== "marked");
export const PADS = [1, 2, 3, 4] as const;

/** Bladet, der er valgt i menuen. Sider, der kun findes i tegningslisten, hører under Mere. */
export function sheetOf(page: PageId, view?: View | null): SheetId {
  if (page === "fx") return view === "marked" ? "marked" : "terminal";
  return page === "kant" || page === "aktier" || page === "crypto" ? page : "mere";
}

/** Bredden af hver knap i menuen i procent, efter navnets længde. Så kan den valgte flade flyttes uden at måle noget. */
export const MENU: { id: SheetId; name: string; left: number; width: number }[] = (() => {
  const all = [...SHEETS.map((s) => ({ id: s.id as SheetId, name: s.name })), { id: "mere" as const, name: "More" }];
  const weight = (n: string) => n.length + 3.4;
  const sum = all.reduce((a, s) => a + weight(s.name), 0);
  let left = 0;
  return all.map((s) => {
    const width = (weight(s.name) / sum) * 100;
    const out = { ...s, left, width };
    left += width;
    return out;
  });
})();

/** Parrets faste nummer, 1–20 */
export const pairNo = (sym: string): number | null => {
  const i = LIVE_SYMBOLS.findIndex((s) => s.sym === sym);
  return i < 0 ? null : i + 1;
};
/** "14" er par 14. Alt andet er null. */
export const pairByNo = (raw: string): string | null => (/^\/?\d{1,2}$/.test(raw.trim()) ? (LIVE_SYMBOLS[Number(raw.replace("/", "")) - 1]?.sym ?? null) : null);

/** Funktioner, der er en side for sig */
export const FN_PAGE: Partial<Record<FnId, string>> = {
  AKT: "/aktier",
  KANT: "/kant",
  IMAP: "/aktier?v=map",
  EQS: "/aktier?v=screen",
  SECT: "/aktier?v=sectors",
  MOV: "/aktier?v=movers",
  LAB: "/lab",
  TOK: "/tokens",
  BLIND: "/blind",
  TID: "/tid",
  CRYPTO: "/crypto",
  HELD: "/held",
};

/** Et blad, en del eller en side ud fra navnet: "market", "my edge", "lot calculator", også med "sheet" bagefter. De gamle danske navne virker stadig. De første tre bogstaver er nok. */
export function sheetByName(raw: string): string | null {
  const q = raw.trim().toLowerCase().replace(/\s+sheet$/, "");
  if (q.length < 3) return null;
  const all = [...SHEETS.map((s) => [s.name, s.href]), ...PARTS.map(([id, name]) => [name, `/?v=${id}`]), ...PAGES.map((p) => [p.name, p.href]), ...DANISH_NAMES];
  return (all.find(([n]) => n.toLowerCase() === q) ?? all.find(([n]) => n.toLowerCase().startsWith(q)))?.[1] ?? null;
}

const SYMS = LIVE_SYMBOLS.map((s) => s.sym);

export type SheetCommand = { go: string } | { act: "refresh" | "logout" } | { note: string } | null;

/** Hvad en kommando gør på en side, der ikke selv kender den. null = heller ikke kendt her. */
export function sheetCommand(raw: string): SheetCommand {
  const byNo = pairByNo(raw);
  if (byNo) return { go: `/?par=${byNo}` };
  const c = parseCommand(raw, SYMS);
  if (!c.text) return null;
  if (c.fn) {
    const { code } = c.fn;
    if (code === "OPDATER") return { act: "refresh" };
    if (code === "LOGUD") return { act: "logout" };
    if (code === "DES") {
      const t = (c.args[0] ?? "").replace(/[^A-Z0-9.-]/g, "").slice(0, 12);
      return { go: t ? `/aktier?s=${encodeURIComponent(t)}` : "/aktier?v=screen" };
    }
    if (code === "BLP") return { go: `/?ws=${/^[1-4]$/.test(c.args[0] ?? "") ? c.args[0] : 1}` };
    const page = FN_PAGE[code];
    if (page) return { go: page };
    if (linkable(code)) return { go: `/?fn=${code}${c.sym ? `&par=${c.sym}` : ""}` };
    // Ændrer en konto: det sker kun på Terminal, aldrig fra en adresse
    return { note: `${code} (${c.fn.name.toLowerCase()}) only works on the Terminal sheet. Press 1.` };
  }
  if (c.sym) return { go: `/?par=${c.sym}` };
  const name = sheetByName(raw);
  return name ? { go: name } : null;
}

/** Forslag på sider uden egne kommandoer */
export const sheetSuggest = (raw: string): Suggestion[] => {
  const q = raw.trim().toLowerCase();
  const names = q.length < 2 ? [] : [...SHEETS.map((s) => s.name), ...PARTS.map((p) => p[1]), ...PAGES.map((p) => p.name)].filter((n, i, a) => n.toLowerCase().startsWith(q) && a.indexOf(n) === i);
  const no = pairByNo(raw);
  return [
    ...(no ? [{ run: no, code: `${pairNo(no)}`, name: `Show ${no}`, kind: "sym" as const }] : []),
    // "Trades" og "Stocks" er også koder for noget andet, og "Lot Calculator" begynder med en: her menes bladet
    ...names.map((n) => ({ run: n !== "Crypto" && n !== "Tokens" && isFnWord(n.split(" ")[0]) ? `${n} sheet` : n, code: n, name: "Open the sheet", kind: "fn" as const })),
    ...suggest(raw, SYMS).filter((s) => !names.some((n) => n.toUpperCase() === s.code)),
  ].slice(0, 8);
};

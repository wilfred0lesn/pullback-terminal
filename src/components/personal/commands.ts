// Kommandolinjen på MIN KANT: IMPORT, ACCOUNT, OVERVIEW, COMPARE, MODEL, WARNINGS, PASS, TRADES, DELETE, TERMINAL, STOCKS, LAB, HELP. De gamle danske koder virker stadig som aliaser.

import type { Suggestion } from "@/lib/functions";

export type KantCmdId =
  | "IMPORT"
  | "ACCOUNT"
  | "OVERVIEW"
  | "COMPARE"
  | "MODEL"
  | "WARNINGS"
  | "PASS"
  | "TRADES"
  | "DELETE"
  | "TERMINAL"
  | "STOCKS"
  | "LAB"
  | "HELP";

interface Cmd {
  code: KantCmdId;
  alias: string[];
  /** De gamle danske koder: virker stadig, men vises ikke */
  old?: string[];
  name: string;
  desc: string;
}

export const KANT_CMDS: Cmd[] = [
  {
    code: "IMPORT",
    alias: ["IMP", "UPLOAD", "CSV"],
    old: ["INDLÆS"],
    name: "Import journal",
    desc: "Import FTMO's trading-journal.csv (at most 1 MB)",
  },
  {
    code: "ACCOUNT",
    alias: ["ACC"],
    old: ["KONTO"],
    name: "Account",
    desc: "Account size, phase and FTMO's loss limits",
  },
  {
    code: "OVERVIEW",
    alias: ["EDGE", "STAT"],
    old: ["KANT", "OVERBLIK"],
    name: "Overview",
    desc: "E[R], win rate, profit factor and risk per trade",
  },
  {
    code: "COMPARE",
    alias: ["VS", "NOW"],
    old: ["NU", "SML", "SAMMENLIGN"],
    name: "Compare",
    desc: "The journal against the closed trades on an account you trade now",
  },
  {
    code: "MODEL",
    alias: ["C1", "MOD", "SIGNALS"],
    old: ["SIGNALER"],
    name: "You against the model",
    desc: "Your trades against the model's in the same period",
  },
  {
    code: "WARNINGS",
    alias: ["WARN", "RISK"],
    old: ["ADV", "RISIKO", "ADVARSLER"],
    name: "Warnings",
    desc: "Risk above 2%, days above the daily loss limit, trades without a stop",
  },
  {
    code: "PASS",
    alias: ["PASSCHANCE"],
    name: "Chance to pass",
    desc: "The chance to pass Challenge within 6 months at different edge and risk",
  },
  {
    code: "TRADES",
    alias: ["LIST", "JOURNAL"],
    old: ["LISTE", "HANDLER"],
    name: "Trades",
    desc: "All trades with R per trade",
  },
  {
    code: "DELETE",
    alias: ["CLEAR"],
    old: ["RYD", "SLET"],
    name: "Delete my data",
    desc: "Deletes all your imported trades (asks you to confirm)",
  },
  {
    code: "TERMINAL",
    alias: ["FX", "FXT", "HOME"],
    old: ["HJEM"],
    name: "Terminal",
    desc: "Back to the terminal",
  },
  {
    code: "STOCKS",
    alias: ["EQ"],
    old: ["AKT", "AKTIER", "AKTIESIDE"],
    name: "Stocks",
    desc: "Go to Stocks",
  },
  {
    code: "LAB",
    alias: ["SHADOW", "CANDIDATES"],
    old: ["SKYGGE", "KANDIDATER"],
    name: "Lab",
    desc: "Candidates in shadow trading, 3D surfaces and round 4",
  },
  {
    code: "HELP",
    alias: ["?", "H"],
    old: ["HJÆLP", "HJAELP"],
    name: "Help",
    desc: "All codes on My Edge",
  },
];

const spellings = (c: Cmd) => [...c.alias, ...(c.old ?? [])];
const BY_WORD = new Map<string, Cmd>(
  KANT_CMDS.flatMap((c) => [
    [c.code, c] as [string, Cmd],
    ...spellings(c).map((a) => [a, c] as [string, Cmd]),
  ]),
);

const clean = (raw: string) =>
  raw
    .trim()
    .toUpperCase()
    .replace(/<GO>|\bGO\b/g, "")
    .trim();

/** Kommandoen, eller null for tom tekst. Ukendt tekst giver { unknown }. */
export function parseKantCmd(
  raw: string,
): { code: KantCmdId } | { unknown: string } | null {
  const text = clean(raw);
  if (!text) return null;
  const c = BY_WORD.get(text);
  return c ? { code: c.code } : { unknown: text };
}

export function suggestKant(raw: string, max = 8): Suggestion[] {
  const text = clean(raw);
  if (!text) return [];
  return KANT_CMDS.filter(
    (c) => c.code.startsWith(text) || spellings(c).some((a) => a.startsWith(text)),
  )
    .slice(0, max)
    .map((c) => ({
      run: c.code,
      code: c.code,
      name: c.name,
      kind: "fn" as const,
    }));
}

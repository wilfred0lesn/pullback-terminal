// Kommandolinjen på MIN KANT: IMPORT, KONTO, OVERBLIK, SAMMENLIGN, MODEL, ADVARSLER, PASS, HANDLER, SLET, FX, AKT, LAB, HJÆLP.

import type { Suggestion } from "@/lib/functions";

export type KantCmdId =
  | "IMPORT"
  | "KONTO"
  | "OVERBLIK"
  | "SAMMENLIGN"
  | "MODEL"
  | "ADVARSLER"
  | "PASS"
  | "HANDLER"
  | "SLET"
  | "FX"
  | "AKT"
  | "LAB"
  | "HJÆLP";

interface Cmd {
  code: KantCmdId;
  alias: string[];
  name: string;
  desc: string;
}

export const KANT_CMDS: Cmd[] = [
  {
    code: "IMPORT",
    alias: ["IMP", "UPLOAD", "CSV", "INDLÆS"],
    name: "Importér journal",
    desc: "Indlæs FTMO's trading-journal.csv (højst 1 MB)",
  },
  {
    code: "KONTO",
    alias: ["ACCOUNT", "ACC"],
    name: "Konto",
    desc: "Kontostørrelse, fase og FTMO's tabsgrænser",
  },
  {
    code: "OVERBLIK",
    alias: ["KANT", "EDGE", "STAT"],
    name: "Overblik",
    desc: "E[R], vinderandel, profit factor og risiko pr. handel",
  },
  {
    code: "SAMMENLIGN",
    alias: ["SML", "VS", "COMPARE", "NU"],
    name: "Sammenlign",
    desc: "Journalen over for de lukkede handler på en konto, du handler nu",
  },
  {
    code: "MODEL",
    alias: ["C1", "MOD", "SIGNALER"],
    name: "Dig mod modellen",
    desc: "Dine handler over for modellens i samme periode",
  },
  {
    code: "ADVARSLER",
    alias: ["WARN", "ADV", "RISIKO"],
    name: "Advarsler",
    desc: "Risiko over 2 %, dage over dagligt tab, handler uden SL",
  },
  {
    code: "PASS",
    alias: ["PASSCHANCE"],
    name: "Pass-chance",
    desc: "Chancen for at bestå fase 1 inden 6 måneder ved forskellig edge og risiko",
  },
  {
    code: "HANDLER",
    alias: ["TRADES", "LISTE", "JOURNAL"],
    name: "Handler",
    desc: "Alle importerede handler med R pr. handel",
  },
  {
    code: "SLET",
    alias: ["DELETE", "RYD"],
    name: "Slet mine data",
    desc: "Sletter alle dine importerede handler (kræver bekræftelse)",
  },
  {
    code: "FX",
    alias: ["TERMINAL", "FXT", "HJEM"],
    name: "FX-terminal",
    desc: "Tilbage til FX-terminalen",
  },
  {
    code: "AKT",
    alias: ["AKTIER", "EQ", "AKTIESIDE"],
    name: "Aktiesiden",
    desc: "Gå til aktiesiden",
  },
  {
    code: "LAB",
    alias: ["SKYGGE", "KANDIDATER"],
    name: "Lab",
    desc: "Kandidater i skyggedrift, 3D-overflader og runde 4",
  },
  {
    code: "HJÆLP",
    alias: ["HELP", "HJAELP", "?", "H"],
    name: "Hjælp",
    desc: "Alle koder på MIN KANT",
  },
];

const BY_WORD = new Map<string, Cmd>(
  KANT_CMDS.flatMap((c) => [
    [c.code, c] as [string, Cmd],
    ...c.alias.map((a) => [a, c] as [string, Cmd]),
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
    (c) => c.code.startsWith(text) || c.alias.some((a) => a.startsWith(text)),
  )
    .slice(0, max)
    .map((c) => ({
      run: c.code,
      code: c.code,
      name: c.name,
      kind: "fn" as const,
    }));
}

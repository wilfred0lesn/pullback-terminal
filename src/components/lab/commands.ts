// Kommandolinjen på /lab: fanerne (1–6), skift overflade, CSV og de andre skærme.

import type { Suggestion } from "@/lib/functions";

export type LabTab = "oversigt" | "overflade" | "forloeb" | "tid" | "runde4" | "protokol";

export const LAB_TABS: { id: LabTab; n: number; label: string }[] = [
  { id: "oversigt", n: 1, label: "Oversigt" },
  { id: "overflade", n: 2, label: "3D-overflade" },
  { id: "forloeb", n: 3, label: "Forløb" },
  { id: "tid", n: 4, label: "Beslutningstid" },
  { id: "runde4", n: 5, label: "Runde 4" },
  { id: "protokol", n: 6, label: "Protokol" },
];

export type LabCmd =
  | { kind: "tab"; tab: LabTab }
  | { kind: "surface"; surface: "sharpe" | "tid" }
  | { kind: "csv" }
  | { kind: "go"; href: "/" | "/aktier" | "/kant" }
  | { kind: "unknown"; text: string };

interface Cmd {
  code: string;
  alias: string[];
  name: string;
  run: LabCmd;
}

export const LAB_CMDS: Cmd[] = [
  { code: "OVERSIGT", alias: ["1", "KORT", "KANDIDATER", "LAB"], name: "Oversigt over kandidaterne", run: { kind: "tab", tab: "oversigt" } },
  { code: "OVERFLADE", alias: ["2", "3D", "SURFACE", "OVDV"], name: "3D-overflade", run: { kind: "tab", tab: "overflade" } },
  { code: "FORLØB", alias: ["3", "FORLOB", "TRACK", "HISTORIK"], name: "Forløb: løbende gennemsnit og t/log-LR", run: { kind: "tab", tab: "forloeb" } },
  { code: "TID", alias: ["4", "BESLUTNING", "BESLUTNINGSTID", "WALD"], name: "Beslutningstid", run: { kind: "tab", tab: "tid" } },
  { code: "RUNDE4", alias: ["5", "R4", "STRØMME", "STROMME", "GATES"], name: "Runde 4: 23 strømme mod grænserne", run: { kind: "tab", tab: "runde4" } },
  { code: "PROTOKOL", alias: ["6", "SEGL", "HASH", "REGLER"], name: "Protokol: segl og regler", run: { kind: "tab", tab: "protokol" } },
  { code: "SHARPE", alias: ["SHARPEFLADE"], name: "Overflade: rullende Sharpe", run: { kind: "surface", surface: "sharpe" } },
  { code: "TIDSFLADE", alias: ["SPRTFLADE"], name: "Overflade: år til afgørelse", run: { kind: "surface", surface: "tid" } },
  { code: "CSV", alias: ["EKSPORT"], name: "Hent kandidaterne som CSV", run: { kind: "csv" } },
  { code: "FX", alias: ["TERMINAL", "HJEM"], name: "FX-terminalen", run: { kind: "go", href: "/" } },
  { code: "AKT", alias: ["AKTIER", "EQ"], name: "Aktiesiden", run: { kind: "go", href: "/aktier" } },
  { code: "KANT", alias: ["MINKANT"], name: "Min kant", run: { kind: "go", href: "/kant" } },
];

const BY_WORD = new Map<string, Cmd>(LAB_CMDS.flatMap((c) => [[c.code, c] as [string, Cmd], ...c.alias.map((a) => [a, c] as [string, Cmd])]));

const clean = (raw: string) =>
  raw
    .trim()
    .toUpperCase()
    .replace(/<GO>|\bGO\b/g, "")
    .trim();

/** Kommandoen, eller null for tom tekst. */
export function parseLabCmd(raw: string): LabCmd | null {
  const text = clean(raw);
  if (!text) return null;
  return BY_WORD.get(text)?.run ?? { kind: "unknown", text };
}

export function suggestLab(raw: string, max = 8): Suggestion[] {
  const text = clean(raw);
  if (!text) return [];
  return LAB_CMDS.filter((c) => c.code.startsWith(text) || c.alias.some((a) => a.startsWith(text)))
    .slice(0, max)
    .map((c) => ({ run: c.code, code: c.code, name: c.name, kind: "fn" as const }));
}

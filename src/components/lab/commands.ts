// Kommandolinjen på /lab: fanerne ved navn, skift overflade, CSV og de andre skærme. De danske koder virker stadig som aliaser.
// Et tal er altid et par (1–20), og tasterne 1–6 er bladene i menuen, som på alle andre sider.

import type { Suggestion } from "@/lib/functions";

export type LabTab = "oversigt" | "overflade" | "forloeb" | "tid" | "runde4" | "protokol";

export const LAB_TABS: { id: LabTab; label: string }[] = [
  { id: "oversigt", label: "Overview" },
  { id: "overflade", label: "3D surface" },
  { id: "forloeb", label: "Progress" },
  { id: "tid", label: "Time to a decision" },
  { id: "runde4", label: "Round 4" },
  { id: "protokol", label: "Protocol" },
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
  { code: "OVERVIEW", alias: ["CANDIDATES", "LAB", "OVERSIGT", "KORT", "KANDIDATER"], name: "Overview of the candidates", run: { kind: "tab", tab: "oversigt" } },
  { code: "SURFACE", alias: ["3D", "OVDV", "OVERFLADE"], name: "3D surface", run: { kind: "tab", tab: "overflade" } },
  { code: "PROGRESS", alias: ["TRACK", "HISTORY", "FORLØB", "FORLOB", "HISTORIK"], name: "Progress: running average and t/log-LR", run: { kind: "tab", tab: "forloeb" } },
  { code: "TIME", alias: ["DECISION", "WALD", "TID", "BESLUTNING", "BESLUTNINGSTID"], name: "Time to a decision", run: { kind: "tab", tab: "tid" } },
  { code: "ROUND4", alias: ["R4", "STREAMS", "GATES", "RUNDE4", "STRØMME", "STROMME"], name: "Round 4: 23 streams against the limits", run: { kind: "tab", tab: "runde4" } },
  { code: "PROTOCOL", alias: ["SEALS", "HASH", "RULES", "PROTOKOL", "SEGL", "REGLER"], name: "Protocol: seals and rules", run: { kind: "tab", tab: "protokol" } },
  { code: "SHARPE", alias: ["SHARPEFLADE"], name: "Surface: rolling Sharpe", run: { kind: "surface", surface: "sharpe" } },
  { code: "TIMESURFACE", alias: ["TIDSFLADE", "SPRTFLADE"], name: "Surface: years to a decision", run: { kind: "surface", surface: "tid" } },
  { code: "CSV", alias: ["EXPORT", "EKSPORT"], name: "Save the candidates as CSV", run: { kind: "csv" } },
  { code: "TERMINAL", alias: ["FX", "HOME", "HJEM"], name: "Terminal", run: { kind: "go", href: "/" } },
  { code: "STOCKS", alias: ["EQ", "AKT", "AKTIER"], name: "Stocks", run: { kind: "go", href: "/aktier" } },
  { code: "EDGE", alias: ["MYEDGE", "KANT", "MINKANT"], name: "My Edge", run: { kind: "go", href: "/kant" } },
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

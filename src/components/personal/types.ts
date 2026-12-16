// MIN KANT: datatyper til siden. Rapporttyperne kommer direkte fra Quant (ét sted), API-svarene fra
// kontrakten med backend (/api/personal).

import type {
  PersonalAccount,
  PersonalReport,
} from "@/lib/quant/personal/types";

export type {
  AnalyzedTrade,
  Est,
  PassCell,
  PassGrid,
  PersonalAccount,
  PersonalFlag,
  PersonalReport,
  PersonalSummary,
  PersonalWarnings,
} from "@/lib/quant/personal/types";

export type Phase = PersonalAccount["phase"];

export interface PersonalResp {
  ok: true;
  account: PersonalAccount | null;
  importedAt: string | null;
  count: number;
  /** null, når intet er importeret (eller mens backend kører sin midlertidige stub) */
  report: PersonalReport | null;
}

export interface ImportResp {
  ok: true;
  added: number;
  duplicates: number;
  rejected: { line: number; reason: string }[];
  rejectedCount: number;
  total: number;
}

/** Er det en rigtig rapport fra Quant (og ikke backends midlertidige stub)? */
export function isFullReport(r: unknown): r is PersonalReport {
  const x = r as Partial<PersonalReport> | null;
  return (
    !!x &&
    typeof x === "object" &&
    !!x.summary &&
    !!x.warnings &&
    Array.isArray(x.trades) &&
    !!x.account
  );
}

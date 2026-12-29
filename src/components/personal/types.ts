// MIN KANT: datatyper til siden. Rapporttyperne kommer direkte fra Quant (ét sted), API-svarene fra
// kontrakten med backend (/api/personal).

import type { ModelTrading } from "@/lib/personal/model";
import type {
  CurrentTrading,
  PersonalAccount,
  PersonalReport,
} from "@/lib/quant/personal/types";

export type {
  AnalyzedTrade,
  CurrentAccount,
  CurrentTrading,
  EdgeDiff,
  EdgeVerdict,
  Est,
  PassCell,
  PassGrid,
  PersonalAccount,
  PersonalFlag,
  PersonalReport,
  PersonalSummary,
  PersonalWarnings,
} from "@/lib/quant/personal/types";

export type { HowKind, ModelCompare, ModelRow, ModelStats, ModelTrading } from "@/lib/personal/model";

export type Phase = PersonalAccount["phase"];

export interface PersonalResp {
  ok: true;
  account: PersonalAccount | null;
  importedAt: string | null;
  count: number;
  /** null, når intet er importeret (eller mens backend kører sin midlertidige stub) */
  report: PersonalReport | null;
  /** Nuværende konti. null = kunne ikke læses; mangler på en ældre server */
  current?: CurrentTrading | null;
  /** Modellens handler i samme perioder. null = kunne ikke læses; mangler på en ældre server */
  model?: ModelTrading | null;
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

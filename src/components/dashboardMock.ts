// KUN TIL UDVIKLING: testdata i dashboard-kontraktens form (Backends udkast v1). Bruges kun, når / åbnes med
// ?mock=1 (eller ?mock=pre_close, ?mock=rollover, ?mock=error, ?mock=pending) i udviklingstilstand — page.tsx
// tjekker NODE_ENV. Alle tal og klokkeslæt er faste, opdigtede værdier; intet her er en beregning.
import type { DashboardAccount, DashboardV1, Instant, LossLimits, PassProbability, Section, SessionPhase } from "./dashboardContract";

export type MockVariant = "1" | "pre_close" | "rollover" | "error" | "pending";
export const MOCK_VARIANTS: MockVariant[] = ["1", "pre_close", "rollover", "error", "pending"];

const at = (ms: number, dkClock: string, dkStamp: string): Instant => ({ ms, dkClock, dkStamp });

const LIMITS: LossLimits = {
  dayStartBalanceUsd: 9110.65,
  dayStartSource: "derived_trades",
  dayStartAt: 0,
  dayStartDk: "23.00",
  currentValueUsd: 9110.65,
  dailyLossLimitUsd: 500,
  dailyLossFloorUsd: 8610.65,
  dailyLossRoomUsd: 500,
  maxLossFloorUsd: 9000,
  maxLossRoomUsd: 110.65,
  openRiskUsd: 23.91,
  dailyLossRoomAtStopsUsd: 476.09,
  maxLossRoomAtStopsUsd: 86.74,
  includesFloating: false,
  includesOpenRisk: false,
  captions: ["Daglig tabsgrænse måles fra saldoen ved midnat serverstid (23:00 dansk tid det meste af året)."],
};

// Bevidst uden horizonYears/tradesPerYear: horisonten vises kun via serverens captions (felterne fjernes fra kontrakten)
const PASS = {
  metric: "pass",
  p: 0.04,
  lo: 0.01,
  hi: 0.14,
  bandKind: "edge_sensitivity",
  edgeR: { mean: 0.0386, lo: -0.0426, hi: 0.1197, n: 294 },
  mcHalfWidth: null,
  paths: 2000,
  samples: 801,
  seed: 20261113,
  horizonTrades: 49,
  captions: ["Horisont: de næste 49 handler.", "Interval = usikkerheden om edge pr. handel (+0.04R, n=294). Positiv, ikke bevist.", "Simulering ud fra historiske handler – usikker", "Pass-chancen afhænger mere af den ukendte sande edge end af sizing. Se intervallet."],
} as PassProbability;

const waiting = <T,>(message: string): Section<T> => ({ state: "error", code: "not_computable", message });

export function mockDashboard(variant: MockVariant, accounts: { id: string; name: string; phase: string; accType: string }[], now: number): DashboardV1 {
  const phase: SessionPhase = variant === "pre_close" ? "pre_close" : variant === "rollover" ? "rollover" : "open";
  // Faste offsets fra "nu", så nedtællingen i testvisningen giver mening
  const toClose = phase === "pre_close" ? 25 * 60000 : phase === "rollover" ? 23 * 3600000 + 20 * 60000 : 6 * 3600000 + 40 * 60000;
  const close = at(now + toClose, "23.00", "TESTDATA 23:00");
  const reopen = at(now + toClose + 3600000, "00.00", "TESTDATA 00:00");
  const acct = (a: (typeof accounts)[number], i: number): DashboardAccount => ({
    id: a.id,
    name: a.name,
    phase: a.phase,
    accType: a.accType,
    buffer: waiting("Bufferen vises fra sizing-panelet"),
    limits:
      variant === "error"
        ? { state: "error", code: "db_unavailable", message: "Databasen kunne ikke læses (testdata)" }
        : variant === "pending" || i > 0
          ? waiting("Afventer serverens måling")
          : { state: "ok", data: { ...LIMITS, dayStartAt: now - 17 * 3600000 } },
    pass:
      variant === "error"
        ? { state: "error", code: "internal", message: "Simuleringen fejlede på serveren (testdata)" }
        : variant === "pending" || i > 0
          ? { state: "empty", reason: "not_applicable", message: "Afventer serverens simulering" }
          : { state: "ok", data: PASS },
    positions: { state: "empty", reason: "no_open_positions", message: "Ingen åbne positioner" },
    signals: { state: "empty", reason: "no_signals", message: "Ingen nye signaler" },
  });
  return {
    version: 1,
    asOf: at(now, "TEST", "TESTDATA"),
    freshness:
      variant === "error"
        ? { state: "error", code: "db_unavailable", message: "Kunne ikke læse opdateringsstatus (testdata)" }
        : {
            state: "ok",
            data: {
              lastRefreshOkAt: now - 7 * 60000,
              lastRefreshOkDk: "16.04 (TEST)",
              lastRefreshOk: at(now - 7 * 60000, "16.04", "TESTDATA 16:04"),
              snapshotAsof: now - 7 * 60000,
              lastClosed: "2026-12-07",
              dataFinal: true,
              stalePairs: [],
              stale: false,
              refreshing: false,
              lastError: null,
              pairs: [],
              nextCron: null,
            },
          },
    session:
      variant === "error"
        ? { state: "error", code: "internal", message: "Sessionstider kunne ikke beregnes (testdata)" }
        : {
            state: "ok",
            data: {
              phase,
              marketOpen: true,
              forming: "2026-12-08",
              lastClosed: "2026-12-07",
              nextClose: close,
              rolloverWindow: { start: close, end: reopen },
              activeRollover: phase === "rollover" ? { start: at(now - 20 * 60000, "23.00", "TESTDATA"), end: at(now + 40 * 60000, "00.00", "TESTDATA") } : null,
              adviceDk:
                phase === "rollover"
                  ? "Rollover-timen (kl. 23.00–00.00 dansk tid): spreadet er bredt. Vent til efter kl. 00.00."
                  : phase === "pre_close"
                    ? "Dagen lukker kl. 23.00 dansk tid. Handl før da, ellers efter kl. 00.00 — ikke i rollover-timen."
                    : null,
            },
          },
    signals: { state: "empty", reason: "no_signals", message: "Signaler vises fra terminalens snapshot" },
    accounts: { state: "ok", data: accounts.map(acct) },
  };
}

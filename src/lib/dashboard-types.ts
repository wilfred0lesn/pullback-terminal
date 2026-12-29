// Dashboard-kontrakt v1 (HM-UI1) – fælles type for overbliks-dashboardet øverst på "/".
// Ejer: Backend. Godkendt af Quant (beregnede felter) og Head-master. Kilde: GET /api/dashboard.
//
// Principper
// 1. Alle tal beregnes på serveren. Klienten viser dem kun og regner ALDRIG buffer, tabsgrænser eller
//    sandsynligheder selv (heller ikke via derive()).
// 2. Hver sektion er en discriminated union: ok | empty | error. Én fejlet sektion vælter ikke resten.
// 3. Tidspunkter: Instant = epoch ms + dansk visningstekst fra serveren (dkClock "HH:MM", dkStamp "13 Nov 22:14").
// 4. Kun type-imports, ingen "server-only": filen kan importeres i klientkode.
//
// Endpoint: GET /api/dashboard
//   Auth: som /api/snapshot og /api/state (session); ellers 401 { ok: false }.
//   Svar: 200 { ok: true, dashboard: DashboardV1 }, header "Cache-Control: no-store".
//   Data: kun læsning (gemt snapshot, system_state, konti, trades, balance_history for den loggede bruger).
//   Ingen Twelve Data-kald (0 credits). Bruger aldrig loadSnapshot()/loadTerminal() (de kan skrive).

import type { ExitReason, Sig } from "./quant/engine";

export const DASHBOARD_VERSION = 1 as const;

// ── Fælles tilstande ───────────────────────────────────────────────────────

export type DashErrorCode =
  | "no_snapshot" // intet gemt snapshot
  | "snapshot_outdated" // gemt snapshot har et andet format (v ≠ SNAPSHOT_VERSION); endpointet genopbygger ikke
  | "db_unavailable" // databasen kunne ikke læses
  | "not_computable" // kan ikke beregnes sikkert (fx dagsstart-balance ukendt) → "Waiting for the server's measurement"
  | "internal";

export type DashEmptyReason =
  | "no_signals" // ingen nye entry-signaler ved seneste close
  | "no_open_positions"
  | "no_accounts" // brugeren har ingen (aktive) konti
  | "not_applicable"; // fx ingen target på en Funded-konto

/** Sektion eller felt med egen tilstand. `message` er altid dansk og klar til visning. */
export type Section<T> =
  | { state: "ok"; data: T }
  | { state: "empty"; reason: DashEmptyReason; message: string }
  | { state: "error"; code: DashErrorCode; message: string };

/** Epoch ms + samme tidspunkt formateret i Europe/Copenhagen. */
export interface Instant {
  ms: number;
  /** dkClock(): "HH:MM", fx "23:00" */
  dkClock: string;
  /** stamp(): "DD/MM HH:MM", fx "08/12 23:00" – til tidspunkter der kan ligge en anden dag */
  dkStamp: string;
}

// ── 1. Data-friskhed ("data opdateret kl.") ────────────────────────────────

export type FxCronSlot = "close-sommertid" | "close-vintertid" | "efter-rollover" | "morgen";

export interface PairFreshness {
  sym: string;
  /** SymSnap.day: seneste lukkede handelsdag for parret */
  lastClosedDay: string;
  /** false hvis parret står i Snapshot.stale */
  final: boolean;
  /** SymSnap.live.t: åbningstid for seneste timebar i den dannende dag; null uden live-bar */
  liveHourOpenMs: number | null;
  liveHourOpenDk: string | null;
}

export interface DataFreshness {
  /** system_state.refresh_ok_at: seneste VELLYKKEDE refresh (ms). null hvis ukendt (fx lokal tilstand) */
  lastRefreshOkAt: number | null;
  /** dkClock(lastRefreshOkAt), altid formatet "HH:MM" (fx "23:07"); null når lastRefreshOkAt er null */
  lastRefreshOkDk: string | null;
  /** Samme tidspunkt som Instant (inkl. dkStamp "13 Nov 22:14"); null når ukendt */
  lastRefreshOk: Instant | null;
  /** Snapshot.asof (ms): hvornår snapshot blev bygget */
  snapshotAsof: number;
  /** Snapshot.lastClosed */
  lastClosed: string;
  /** Snapshot.dataFinal */
  dataFinal: boolean;
  /** Snapshot.stale: par uden endelig bar for lastClosed */
  stalePairs: string[];
  /** true når !dataFinal, eller når seneste refresh fejlede (lastError ≠ null) */
  stale: boolean;
  /** Samme regel som /api/state: refresh_started_at inden for 240 s */
  refreshing: boolean;
  /** system_state.last_error */
  lastError: string | null;
  pairs: PairFreshness[];
  /** Næste planlagte FX-cron fra vercel.json (aktie-slots udeladt); null hvis den ikke kan beregnes */
  nextCron: (Instant & { slot: FxCronSlot }) | null;
}

// ── 2. Næste close + rollover-vindue ───────────────────────────────────────

export type SessionPhase = "open" | "pre_close" | "rollover" | "weekend";

export interface SessionInfo {
  /**
   * open = normal handelstid · pre_close = sidste time før 17:00 NY (execWindow.preClose) ·
   * rollover = 17:00–18:00 NY (execWindow.rollover) · weekend = FX lukket (sessionClock.open = false)
   */
  phase: SessionPhase;
  /** sessionClock.open */
  marketOpen: boolean;
  /** sessionClock(now).forming (uafhængig af snapshot, så sektionen virker uden data) */
  forming: string | null;
  /** sessionClock(now).lastClosed (kan ligge en dag foran Snapshot.lastClosed, hvis refresh mangler) */
  lastClosed: string;
  /**
   * sessionClock(now).nextCloseMs – beregnet ved svaret, IKKE Snapshot.nextCloseMs (som er fra byggetidspunktet
   * og kan være passeret). Under rollover og i weekenden er det næste handelsdags close.
   */
  nextClose: Instant;
  /** Vinduet der hører til næste close: [nextClose, nextClose + 1 t] = 17:00–18:00 NY */
  rolloverWindow: { start: Instant; end: Instant };
  /** Det rollover-vindue der er i gang nu (phase = "rollover"), ellers null */
  activeRollover: { start: Instant; end: Instant } | null;
  /** execAdvice(now): kort dansk råd, null når tidspunktet er fint */
  adviceDk: string | null;
}

// ── 3. Signaler i dag (fra seneste lukkede dag) ─────────────────────────────

/** Samme regel som derive(): (sig = 1 | -1) og s.day = snap.lastClosed. Markedsdata, uafhængig af konto. */
export interface SignalToday {
  sym: string;
  side: 1 | -1;
  sig: Sig;
  signalDay: string;
  /** Signalbarens close (Ticket.entryRef) */
  entryRef: number;
  stop: number;
  dist: number;
  digits: number;
  pip: number;
  /** Forventet exit-zone = SMA5 (Ticket.tpZone) */
  tpZone: number;
  timeStopDay: string | null;
}

/** Sizing af ét signal på én konto – fra derive().tickets for den konto (server-side). */
export interface AccountSignal {
  sym: string;
  side: 1 | -1;
  lots: number;
  riskUsd: number;
  /** LotSizing.ok: bufferen rækker til mindste lot */
  sizingOk: boolean;
  /** Allerede registreret i journalen */
  taken: boolean;
  /** Valutaregel: valuta hvor en åben handel har samme retning */
  clash: string | null;
  gapAdjusted: boolean;
  /** 1 = tag denne først, 0 = ikke relevant */
  rank: number;
}

// ── 4. Åbne positioner (journalen) ─────────────────────────────────────────

/** Fra derive().open (OpenPosition) for kontoen, uden det tunge SymSnap. */
export interface PositionItem {
  /** TradeRow.id */
  tradeId: string;
  sym: string;
  side: 1 | -1;
  lots: number;
  entryPx: number;
  stopPx: number;
  riskUsd: number;
  openedAt: string;
  nowPx: number | null;
  pnlUsd: number | null;
  r: number | null;
  /** OpenPosition.status */
  status: "hold" | "exit" | "stop" | "flat";
  /** OpenPosition.why (dansk) */
  why: string;
  /** OpenPosition.exitAtClose: modellen går ud ved dagens close, hvis kursen holder */
  exitAtClose: boolean;
  pendingReason: ExitReason | null;
}

// ── 5. Konto: buffer (sizing) ──────────────────────────────────────────────

/** CPPI-buffer fra riskBudget(account, openRisk) via derive().budget. Kun visning; ingen genberegning i klienten. */
export interface AccountBuffer {
  balanceUsd: number;
  acctSize: number;
  /** RiskBudget.hardFloor = acctSize × (1 − maxLossPct) */
  hardFloorUsd: number;
  softFloorUsd: number;
  /** RiskBudget.cushion = balance − softFloor − openRisk */
  cushionUsd: number;
  /** RiskBudget.riskUsd: risiko-budget pr. ny handel */
  riskPerNewTradeUsd: number;
  /** RiskBudget.need; null for Funded (NaN i kilden, som bliver null i JSON) */
  needToTargetUsd: number | null;
  openRiskUsd: number;
  /** Derived.floating: urealiseret P/L på åbne positioner (live-kurs) */
  floatingUsd: number;
  slotsUsed: number;
  maxOpen: number;
  capped: boolean;
  /** null når gap-sikringen er slået fra (Infinity i kilden) */
  stressRoomUsd: number | null;
  stressCapped: boolean;
}

// ── 6. Konto: FTMO-tabsgrænser (Quant-definition, Backend-beregning) ────────

/**
 * Dagligt tab måles fra den lukkede balance kl. 00:00 servertid = 17:00 New York.
 * Kan dagsstart-balancen ikke bestemmes sikkert, er HELE sektionen
 * { state: "error", code: "not_computable", message: "Waiting for the server's measurement" }. Der gættes aldrig.
 */
export interface LossLimits {
  /** Lukket balance ved seneste 17:00 NY (00:00 servertid), UDEN floating.
   *  Primær kilde: balance_history. Fallback: derived_trades (se dayStartSource). */
  dayStartBalanceUsd: number;
  /**
   * Primær "balance_history": seneste række ≤ dayStartAt; kun gyldig hvis ingen handel er lukket mellem rækkens tid og dayStartAt.
   * Fallback "derived_trades": nuværende balance − Σ netto (pnl_usd fra MT5, inkl. swap og kommission) på handler lukket efter
   *   dayStartAt; kun hvis alle har et resultat og hver er lagt til balancen.
   * Begge kræver: ingen manuel saldo-rettelse / ind- eller udbetaling efter dayStartAt, og at seneste
   * balance_history-række svarer til kontoens nuværende balance.
   */
  dayStartSource: "balance_history" | "derived_trades";
  /** Seneste 17:00 NY ≤ nu (ms) */
  dayStartAt: number;
  /** dkClock(dayStartAt), "HH:MM" */
  dayStartDk: string;
  /** Kontoens nuværende (lukkede) balance; + floating hvis includesFloating */
  currentValueUsd: number;
  /** Dagligt tabsloft i USD = acctSize × dayLossPct / 100 (FTMO: % af startkapitalen) */
  dailyLossLimitUsd: number;
  /** Dagligt gulv = dayStartBalanceUsd − dailyLossLimitUsd */
  dailyLossFloorUsd: number;
  /** currentValueUsd − dailyLossFloorUsd. Trækker IKKE åben stop-risiko fra (se includesOpenRisk). */
  dailyLossRoomUsd: number;
  /** Max-loss-gulvet = acctSize × (1 − maxLossPct/100) (= RiskBudget.hardFloor) */
  maxLossFloorUsd: number;
  /** currentValueUsd − maxLossFloorUsd. Trækker IKKE åben stop-risiko fra. */
  maxLossRoomUsd: number;
  /** Samlet risiko til stop på åbne positioner (Σ risk_usd > 0, samme regel som derive()) */
  openRiskUsd: number;
  /** dailyLossRoomUsd − openRiskUsd (= dailyLossRoomUsd uden åbne positioner) */
  dailyLossRoomAtStopsUsd: number;
  /** maxLossRoomUsd − openRiskUsd (= maxLossRoomUsd uden åbne positioner) */
  maxLossRoomAtStopsUsd: number;
  /** true: værdien er balance + floating (FTMO måler på equity). I dag altid false: floating gemmes ikke. */
  includesFloating: boolean;
  /** Om *RoomUsd trækker åben stop-risiko fra. Altid false (bekræftet af Quant); stop-risikoen ligger i *AtStopsUsd. */
  includesOpenRisk: false;
  /** Forbehold (konstanter fra research/ui-labels-HM-UI1.md), vises uændret */
  captions: string[];
}

// ── 7. Konto: sandsynlighed for at bestå (Quant-definition) ────────────────

/** Server-side Monte Carlo (simulateChallenge via Quant's passSensitivityPoint) pr. konto, memoiseret. */
export interface PassProbability {
  /** "pass" = P(nå target før gulv) for Challenge/Verification; "survive" = 1 − P(ramme gulv) over horizonTrades for Funded */
  metric: "pass" | "survive";
  /** Andel 0–1 ved E[R] = edgeR.mean */
  p: number;
  /** Andel 0–1 ved edgeR.lo og edgeR.hi (lo = min, hi = max af de tre punkter, så lo ≤ p ≤ hi) */
  lo: number;
  hi: number;
  /** Primært bånd: 3 punkter (edgeR.lo, edgeR.mean, edgeR.hi) à `paths` stier, samme seed i alle */
  bandKind: "edge_sensitivity";
  /** Pooled OOS-edge for C1 (låst, research/results-benchmark.json → oos.rows[name="C1"]):
   *  mean = expR, lo/hi = mean ∓ EDGE_BAND_SE_MULT·expSe, n = OOS-n (294). UI: "+0.04R, n=294 (out-of-sample)" */
  edgeR: { mean: number; lo: number; hi: number; n: number };
  /** Ren MC-støj (Wilson-halvbredde over stierne ved center). Kun sekundær info, ALDRIG overskriftsbånd. */
  mcHalfWidth: number | null;
  /** Antal MC-stier pr. punkt */
  paths: number;
  /** Antal historiske handler i bootstrap-puljen (snap.mc.length) */
  samples: number;
  /** Fast pr. konto (hash af konto-id), så tallene kan genskabes */
  seed: number;
  /** Horisont i handler */
  horizonTrades: number;
  /** Labels og forbehold (danske strenge); første linje er horisonten. Vises uændret. */
  captions: string[];
}

// ── Konto samlet ───────────────────────────────────────────────────────────

export interface DashboardAccount {
  /** Account.id */
  id: string;
  name: string;
  phase: string;
  accType: string;
  buffer: Section<AccountBuffer>;
  limits: Section<LossLimits>;
  pass: Section<PassProbability>;
  positions: Section<PositionItem[]>;
  signals: Section<AccountSignal[]>;
}

// ── Topniveau ──────────────────────────────────────────────────────────────

export interface DashboardV1 {
  version: typeof DASHBOARD_VERSION;
  /** Hvornår svaret blev bygget på serveren */
  asOf: Instant;
  freshness: Section<DataFreshness>;
  session: Section<SessionInfo>;
  signals: Section<SignalToday[]>;
  /** Alle aktive konti for den loggede bruger (uid = null er ejeren) */
  accounts: Section<DashboardAccount[]>;
}

export type DashboardResponse = { ok: true; dashboard: DashboardV1 } | { ok: false };

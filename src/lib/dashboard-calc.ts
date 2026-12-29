// HM-UI1 (Backend): ren beregning af dashboardet (GET /api/dashboard).
// Ingen "server-only", ingen I/O: data kommer ind via DashSources, så hver sektion kan fejle for sig og testes.
// Kun information: intet her ændrer C1-signaler, parametre eller kontoens risiko-indstillinger (læses kun).

import vercelJson from "../../vercel.json";
import type { AccountSettings } from "./config";
import type {
  AccountBuffer,
  AccountSignal,
  DashboardAccount,
  DashboardV1,
  DashEmptyReason,
  DashErrorCode,
  DataFreshness,
  FxCronSlot,
  Instant,
  LossLimits,
  PassProbability,
  PositionItem,
  Section,
  SessionInfo,
  SessionPhase,
  SignalToday,
} from "./dashboard-types";
import { DASHBOARD_VERSION } from "./dashboard-types";
import { derive, mcPool, type Derived } from "./derive";
import { stamp } from "./format";
import type { McInput } from "./quant/montecarlo";
import { passSensitivityPoint, wilson } from "./quant/riskref";
import { SNAPSHOT_VERSION, type Snapshot } from "./snapshot";
import type { Account, BalancePoint, SystemState, TradeRow } from "./store";
import { closeTimeMs, dkClock, execAdvice, execWindow, sessionClock } from "./time";

// ── Konstanter: tekster fra research/ui-labels-HM-UI1.md (Quant) ───────────
export const LABEL_MC = "Simulation based on historical trades – uncertain";
export const CAVEAT_EDGE = "C1's edge after costs is small: about +0.04R per trade out-of-sample, t≈0.9. Positive, not proven.";
export const CAVEAT_FUTURE = "The simulation assumes that future trades will resemble the historical ones. That is not certain.";
export const CAVEAT_COSTS = "Swap, spread and slippage are included as estimates; actual fills may differ, especially during the rollover hour.";
export const CAVEAT_DAYLOSS = "The daily loss limit is measured from the balance at midnight server time (23:00 Copenhagen time for most of the year).";
export const CAVEAT_SENS = "The chance of passing depends more on the unknown true edge than on sizing. See the interval.";
/** Head-master/Quant (HM-UI1): ordret caption, når floating ikke indgår */
export const CAPTION_NO_FLOATING = "Calculated on closed balance, without floating P/L. FTMO measures equity – check equity in MT5 before you trade.";
export const MSG_AWAIT = "Waiting for the server's measurement";

// ── Båndets edge: pooled OOS for C1 (låst) ─────────────────────────────────
// Kilde: research/results-benchmark.json → oos.rows[name="C1"] (genereret 2026-11-17T14:03:45Z,
// sha256 296ded0a…e968), bekræftet i research/ui-labels-HM-UI1.md ("Dashboard-bånd: edge-kilde").
// Tallene er kopieret ordret og må ikke genberegnes fra live-handler eller in-sample.
export const OOS_EDGE_SOURCE = 'research/results-benchmark.json → oos.rows[name="C1"]';
export const OOS_EDGE = { mean: 0.03855823309836932, se: 0.041391807136607034, n: 294 } as const;
/**
 * Båndets punkter: mean ∓ 1.96·se (95 %), besluttet af Head-master (16:54).
 * Samme z som Quant's passSensitivityGrid (Z = 1.959964 i src/lib/quant/riskref.ts).
 */
export const EDGE_BAND_SE_MULT = 1.959964;
export function edgeBand(e: { mean: number; se: number; n: number } = OOS_EDGE, mult = EDGE_BAND_SE_MULT) {
  return { mean: e.mean, lo: e.mean - mult * e.se, hi: e.mean + mult * e.se, n: e.n };
}

/** Dashboard-captions (ordret fra Head-master/Quant, HM-UI1) */
export const CAPTION_SURVIVE = "Probability of not hitting the max loss floor within the horizon. Not a guarantee.";
export const CAPTION_ONE_SLOT = "Calculated with one open trade at a time.";
export const captionHorizon = (n: number) => `Horizon: the next ${n} trades.`;
/**
 * Båndets caption (Quant/Head-master, 16:57):
 * "95% interval for edge per trade: −0.04…+0.12R (centre +0.04R, n=294, out-of-sample). Positive, not proven."
 * Tallene kommer fra OOS_EDGE og båndets lo/hi, afrundet til 2 decimaler. Minus er U+2212 og prikkerne U+2026.
 */
const signedR2 = (x: number) => (x < 0 ? "\u2212" : "+") + Math.abs(x).toFixed(2);
export const captionEdgeBand = (e: { mean: number; lo: number; hi: number; n: number }) =>
  `95% interval for edge per trade: ${signedR2(e.lo)}\u2026${signedR2(e.hi)}R (centre ${signedR2(e.mean)}R, n=${e.n}, out-of-sample). Positive, not proven.`;

// ── Beregningsbudget (Quant: 3 punkter à 2000 stier pr. konto) ──────────────
export const PASS_PATHS = 2000;
export const PASS_BLOCK = 8;
/**
 * Horisont N i handler = max(10, round(2 × tradesPerYear)), samme formel som terminalens MC-panel og
 * PASS-skærmen (Terminal.tsx: `horizon: Math.max(10, Math.round(mcYears * pool.tradesPerYear))`, mcYears-standard 2).
 * tradesPerYear kommer fra mcPool: med én plads kun de handler, der kan tages efter hinanden.
 */
export const DASH_HORIZON_FACTOR = 2;

/** Samme kilde og formel som PASS-skærmen/MC-panelet. */
export function horizonTradesOf(snap: Snapshot, a: Pick<AccountSettings, "lotUnits" | "maxOpen">): number {
  return Math.max(10, Math.round(DASH_HORIZON_FACTOR * mcPool(snap, a).tradesPerYear));
}

// ── Små hjælpere ───────────────────────────────────────────────────────────
export function instant(ms: number): Instant {
  return { ms, dkClock: dkClock(ms), dkStamp: stamp(ms) };
}
export const ok = <T>(data: T): Section<T> => ({ state: "ok", data });
export const empty = <T>(reason: DashEmptyReason, message: string): Section<T> => ({ state: "empty", reason, message });
export const fail = <T>(code: DashErrorCode, message: string): Section<T> => ({ state: "error", code, message });
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const r2 = (x: number) => Math.round(x * 100) / 100;
const nullIfInf = (x: number): number | null => (Number.isFinite(x) ? x : null);

/** FNV-1a 32 bit: stabil hash til seed og memo-nøgle */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** JSON med sorterede nøgler, så samme indstillinger altid giver samme hash */
function stableJson(o: unknown): string {
  if (o === null || typeof o !== "object") return JSON.stringify(o);
  if (Array.isArray(o)) return `[${o.map(stableJson).join(",")}]`;
  const rec = o as Record<string, unknown>;
  return `{${Object.keys(rec)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`)
    .join(",")}}`;
}
export const settingsHash = (a: AccountSettings) => fnv1a(stableJson(a)).toString(16);

/** Fast seed pr. konto (aldrig 0) */
export const passSeed = (accountId: string) => fnv1a(`hm-ui1:${accountId}`) || 1;

// ── 1. Friskhed ────────────────────────────────────────────────────────────
interface CronDef {
  slot: FxCronSlot;
  min: number;
  hour: number;
  dows: Set<number>;
}
const FX_SLOTS: FxCronSlot[] = ["close-sommertid", "close-vintertid", "efter-rollover", "morgen"];

function parseDow(f: string): Set<number> | null {
  const out = new Set<number>();
  if (f === "*") return new Set([0, 1, 2, 3, 4, 5, 6]);
  for (const part of f.split(",")) {
    const m = /^(\d)(?:-(\d))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    for (let d = a; d <= b; d++) out.add(d % 7);
  }
  return out;
}

/** FX-cron-slots fra vercel.json (aktie-slots udeladt). Kun "M H * * DOW" i UTC understøttes. */
export function fxCrons(crons: { path: string; schedule: string }[] = vercelJson.crons): CronDef[] {
  const out: CronDef[] = [];
  for (const c of crons) {
    const slot = /[?&]slot=([^&]+)/.exec(c.path)?.[1] as FxCronSlot | undefined;
    if (!slot || !FX_SLOTS.includes(slot)) continue;
    const f = c.schedule.trim().split(/\s+/);
    if (f.length !== 5 || f[2] !== "*" || f[3] !== "*" || !/^\d+$/.test(f[0]) || !/^\d+$/.test(f[1])) continue;
    const dows = parseDow(f[4]);
    if (!dows) continue;
    out.push({ slot, min: Number(f[0]), hour: Number(f[1]), dows });
  }
  return out;
}

/** Næste planlagte FX-cron efter nu (UTC-skemaer fra vercel.json); null hvis ingen kan beregnes */
export function nextCron(nowMs: number, crons: CronDef[] = fxCrons()): (Instant & { slot: FxCronSlot }) | null {
  let best: { ms: number; slot: FxCronSlot } | null = null;
  const d0 = new Date(nowMs);
  for (let k = 0; k <= 8; k++) {
    for (const c of crons) {
      const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate() + k, c.hour, c.min);
      if (t <= nowMs || !c.dows.has(new Date(t).getUTCDay())) continue;
      if (!best || t < best.ms) best = { ms: t, slot: c.slot };
    }
  }
  return best ? { ...instant(best.ms), slot: best.slot } : null;
}

export function buildFreshness(snap: Snapshot, sys: SystemState | null, nowMs: number): DataFreshness {
  const okAt = sys?.refresh_ok_at ? Date.parse(sys.refresh_ok_at) : NaN;
  const started = sys?.refresh_started_at ? Date.parse(sys.refresh_started_at) : NaN;
  const lastError = sys?.last_error ?? null;
  const stale = new Set(snap.stale);
  return {
    lastRefreshOkAt: fin(okAt) ? okAt : null,
    lastRefreshOkDk: fin(okAt) ? dkClock(okAt) : null,
    lastRefreshOk: fin(okAt) ? instant(okAt) : null,
    snapshotAsof: snap.asof,
    lastClosed: snap.lastClosed,
    dataFinal: snap.dataFinal,
    stalePairs: [...snap.stale],
    stale: !snap.dataFinal || lastError !== null,
    refreshing: fin(started) && started > nowMs - 240000,
    lastError,
    pairs: snap.syms.map((s) => ({
      sym: s.sym,
      lastClosedDay: s.day,
      final: !stale.has(s.sym),
      liveHourOpenMs: s.live ? s.live.t : null,
      liveHourOpenDk: s.live ? dkClock(s.live.t) : null,
    })),
    nextCron: nextCron(nowMs),
  };
}

// ── 2. Session ─────────────────────────────────────────────────────────────
export function buildSession(nowMs: number): SessionInfo {
  const clk = sessionClock(nowMs);
  const w = execWindow(nowMs);
  const phase: SessionPhase = !clk.open ? "weekend" : w.rollover ? "rollover" : w.preClose ? "pre_close" : "open";
  const win = (start: number) => ({ start: instant(start), end: instant(start + 3600000) });
  return {
    phase,
    marketOpen: clk.open,
    forming: clk.forming,
    lastClosed: clk.lastClosed,
    nextClose: instant(clk.nextCloseMs),
    rolloverWindow: win(clk.nextCloseMs),
    // Under rollover er sessionClock allerede rykket til næste dag: vinduet startede ved lastClosed's close
    activeRollover: phase === "rollover" ? win(closeTimeMs(clk.lastClosed)) : null,
    adviceDk: execAdvice(nowMs),
  };
}

// ── 3. Signaler ────────────────────────────────────────────────────────────
export function buildSignals(snap: Snapshot): SignalToday[] {
  const out: SignalToday[] = [];
  for (const s of snap.syms) {
    if ((s.sig !== 1 && s.sig !== -1) || s.day !== snap.lastClosed || s.stop === null || s.dist === null) continue;
    out.push({
      sym: s.sym,
      side: s.sig,
      sig: s.sig,
      signalDay: s.day,
      entryRef: s.close,
      stop: s.stop,
      dist: s.dist,
      digits: s.digits,
      pip: s.pip,
      tpZone: s.sma5,
      timeStopDay: s.timeStopDay,
    });
  }
  return out;
}

// ── 4/5. Positioner, kontosignaler og buffer fra derive() ─────────────────
export function positionsOf(d: Derived): PositionItem[] {
  return d.open.map((p) => ({
    tradeId: p.t.id,
    sym: p.t.symbol,
    side: p.t.side,
    lots: p.t.lots,
    entryPx: p.t.entry_px,
    stopPx: p.t.stop_px,
    riskUsd: p.t.risk_usd,
    openedAt: p.t.opened_at,
    nowPx: p.nowPx,
    pnlUsd: p.pnlUsd === null ? null : r2(p.pnlUsd),
    r: p.r,
    status: p.status,
    why: p.why,
    exitAtClose: p.exitAtClose,
    pendingReason: p.s?.pendingExit === p.t.side ? (p.s.pendingReason ?? null) : null,
  }));
}

export function accountSignalsOf(d: Derived): AccountSignal[] {
  return d.tickets.map((t) => ({
    sym: t.s.sym,
    side: t.side,
    lots: t.sizing.lots,
    riskUsd: r2(t.sizing.riskUsd),
    sizingOk: t.sizing.ok,
    taken: t.taken,
    clash: t.clash,
    gapAdjusted: t.gapAdjusted,
    rank: t.rank,
  }));
}

export function bufferOf(a: AccountSettings, d: Derived): AccountBuffer {
  const b = d.budget;
  return {
    balanceUsd: a.balance,
    acctSize: a.acctSize,
    hardFloorUsd: b.hardFloor,
    softFloorUsd: b.softFloor,
    cushionUsd: r2(b.cushion),
    riskPerNewTradeUsd: r2(b.riskUsd),
    needToTargetUsd: nullIfInf(b.need),
    openRiskUsd: r2(d.openRisk),
    floatingUsd: r2(d.floating),
    slotsUsed: d.slotsUsed,
    maxOpen: a.maxOpen,
    capped: b.capped,
    stressRoomUsd: nullIfInf(b.stressRoom),
    stressCapped: b.stressCapped,
  };
}

// ── 6. Tabsgrænser ─────────────────────────────────────────────────────────
/** Seneste 17:00 NY (00:00 servertid) ≤ nu */
export const dayStartAtMs = (nowMs: number) => closeTimeMs(sessionClock(nowMs).lastClosed);

/** balance_history-årsag skrevet af closeTradeAction: "EURUSD long lukket" */
const CLOSE_REASON = /^([A-Z]{6}) (long|short) lukket$/;
const closeReasonOf = (t: TradeRow) => `${t.symbol} ${t.side > 0 ? "long" : "short"} lukket`;

export type DayStart =
  | { ok: true; value: number; source: LossLimits["dayStartSource"] }
  | { ok: false; why: string };

/**
 * Dagsstart-balance (Quant/Head-master HM-UI1). Gætter aldrig: alt der ikke kan bevises → ok:false.
 * `history` og `trades` må gerne indeholde andre kontis rækker; de filtreres.
 */
export function dayStartBalance(inp: {
  accountId: string;
  balance: number;
  dayStartAt: number;
  history: BalancePoint[];
  trades: TradeRow[];
}): DayStart {
  const { accountId, balance, dayStartAt } = inp;
  const hist = inp.history
    .filter((h) => h.account_id === accountId)
    .map((h) => ({ ...h, t: Date.parse(h.ts) }))
    .sort((a, b) => a.t - b.t);
  const trades = inp.trades.filter((t) => t.account_id === accountId && t.status === "closed");
  if (!hist.length) return { ok: false, why: "ingen balancehistorik" };
  if (hist.some((h) => !fin(h.t) || !fin(h.balance))) return { ok: false, why: "ugyldig balancehistorik" };
  // Historikken skal ende i kontoens nuværende balance (ellers mangler rækker, fx afkortet liste)
  if (Math.abs(hist[hist.length - 1].balance - balance) > 0.01) return { ok: false, why: "historik passer ikke med balancen" };
  const after = hist.filter((h) => h.t > dayStartAt);
  // Manuel saldo-rettelse, ind-/udbetaling eller ny konto efter dagstart → aldrig et tal
  if (after.some((h) => !CLOSE_REASON.test(h.reason ?? ""))) return { ok: false, why: "saldo ændret manuelt efter dagstart" };
  const closedAt = trades.map((t) => ({ t, at: t.closed_at ? Date.parse(t.closed_at) : NaN }));
  if (closedAt.some((x) => !fin(x.at))) return { ok: false, why: "lukket handel uden lukketid" };

  // Primær: seneste række ≤ dayStartAt, og ingen handel lukket mellem rækken og dayStartAt
  const pre = [...hist].reverse().find((h) => h.t <= dayStartAt);
  if (pre && !closedAt.some((x) => x.at > pre.t && x.at <= dayStartAt)) {
    return { ok: true, value: pre.balance, source: "balance_history" };
  }

  // Fallback: nuværende balance − Σ netto (pnl_usd inkl. swap/kommission) på handler lukket efter dagstart.
  // Hver handel skal have et resultat og være lagt til balancen (én "SYM side lukket"-række pr. handel).
  const closedAfter = closedAt.filter((x) => x.at > dayStartAt).map((x) => x.t);
  if (closedAfter.some((t) => !fin(t.pnl_usd))) return { ok: false, why: "handel uden resultat efter dagstart" };
  const rows = new Map<string, number>();
  for (const h of after) rows.set(h.reason ?? "", (rows.get(h.reason ?? "") ?? 0) + 1);
  const need = new Map<string, number>();
  for (const t of closedAfter) need.set(closeReasonOf(t), (need.get(closeReasonOf(t)) ?? 0) + 1);
  const same = rows.size === need.size && [...need].every(([k, n]) => rows.get(k) === n);
  if (!same) return { ok: false, why: "lukkede handler og balanceændringer passer ikke sammen" };
  const sum = closedAfter.reduce((a, t) => a + (t.pnl_usd as number), 0);
  return { ok: true, value: r2(balance - sum), source: "derived_trades" };
}

/** Σ risiko til stop på åbne handler (samme regel som derive(): kun risk_usd > 0) */
export const openRiskOf = (trades: TradeRow[], accountId: string) =>
  trades.filter((t) => t.account_id === accountId && t.status === "open").reduce((s, t) => s + (t.risk_usd > 0 ? t.risk_usd : 0), 0);

export function buildLimits(inp: {
  account: Account;
  history: BalancePoint[];
  trades: TradeRow[];
  nowMs: number;
}): Section<LossLimits> {
  const a = inp.account.settings;
  const dayStartAt = dayStartAtMs(inp.nowMs);
  const ds = dayStartBalance({ accountId: inp.account.id, balance: a.balance, dayStartAt, history: inp.history, trades: inp.trades });
  if (!ds.ok) return fail("not_computable", MSG_AWAIT);
  const openRisk = r2(openRiskOf(inp.trades, inp.account.id));
  // Floating gemmes ikke (kun et estimat fra timebars) → værdien er den lukkede balance
  const includesFloating = false;
  const current = a.balance;
  const dailyLimit = r2((a.acctSize * a.dayLossPct) / 100);
  const dailyFloor = r2(ds.value - dailyLimit);
  const maxFloor = r2(a.acctSize - (a.acctSize * a.maxLossPct) / 100);
  const dailyRoom = r2(current - dailyFloor);
  const maxRoom = r2(current - maxFloor);
  return ok({
    dayStartBalanceUsd: ds.value,
    dayStartSource: ds.source,
    dayStartAt,
    dayStartDk: dkClock(dayStartAt),
    currentValueUsd: current,
    dailyLossLimitUsd: dailyLimit,
    dailyLossFloorUsd: dailyFloor,
    dailyLossRoomUsd: dailyRoom,
    maxLossFloorUsd: maxFloor,
    maxLossRoomUsd: maxRoom,
    openRiskUsd: openRisk,
    dailyLossRoomAtStopsUsd: r2(dailyRoom - openRisk),
    maxLossRoomAtStopsUsd: r2(maxRoom - openRisk),
    includesFloating,
    includesOpenRisk: false,
    captions: includesFloating ? [CAVEAT_DAYLOSS] : [CAPTION_NO_FLOATING, CAVEAT_DAYLOSS],
  });
}

// ── 7. Pass-sandsynlighed (memoiseret) ─────────────────────────────────────
export interface PassMemoParts {
  snapAsof: number;
  accountId: string;
  settingsHash: string;
  /** Seneste balance_history-række for kontoen (ts|balance|reason); tabellen har intet id i læsningen */
  lastBalanceRow: string;
  closedTrades: number;
  center: number;
  se: number;
  n: number;
  /** Horisont N i handler (samme som PASS-skærmen) */
  horizonTrades: number;
}
export const passMemoKey = (p: PassMemoParts) =>
  [p.snapAsof, p.accountId, p.settingsHash, p.lastBalanceRow, p.closedTrades, p.center, p.se, p.n, p.horizonTrades].join("|");

/** In-process memo (pr. serverinstans), begrænset størrelse, ældste ud først */
export class PassMemo {
  hits = 0;
  misses = 0;
  private map = new Map<string, Section<PassProbability>>();
  constructor(private max = 200) {}
  get(key: string, compute: () => Section<PassProbability>): Section<PassProbability> {
    const hit = this.map.get(key);
    if (hit) {
      this.hits++;
      return hit;
    }
    this.misses++;
    const v = compute();
    this.map.set(key, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
    return v;
  }
  get size() {
    return this.map.size;
  }
}
export const passMemo = new PassMemo();

/** Samme regel som terminalens MC-panel: Funded = intet target */
const isFunded = (a: AccountSettings) => !(a.targetPct > 0);

/** Beregner pass/survive for én konto: 3 punkter (lo/center/hi) à PASS_PATHS stier med samme seed. */
export function computePass(snap: Snapshot, account: Account): Section<PassProbability> {
  const a = account.settings;
  const { samples, tradesPerYear, oneSlot } = mcPool(snap, a);
  if (samples.length < 20) return fail("not_computable", "Too few historical trades to simulate");
  const horizonTrades = horizonTradesOf(snap, a);
  const funded = isFunded(a);
  const metric: PassProbability["metric"] = funded ? "survive" : "pass";
  const seed = passSeed(account.id);
  const base: McInput = {
    balance: a.balance,
    acctSize: a.acctSize,
    targetPct: funded ? 1e6 : a.targetPct,
    maxLossPct: a.maxLossPct,
    safetyUsd: a.safetyUsd,
    kCush: a.kCush,
    capPct: a.capPct,
    lotStep: a.lotStep,
    samples,
    tradesPerYear,
    horizon: horizonTrades,
    paths: PASS_PATHS,
    block: PASS_BLOCK,
    seed,
    keep: 0,
  };
  // Båndets centrum er den låste pooled OOS-edge, ikke in-sample-middelværdien af snap.mc.
  // m0 = middel-R i bootstrap-puljen; alle R forskydes med (punkt − m0), så puljens middel bliver punktet.
  const e = edgeBand();
  const m0 = samples.reduce((a, s) => a + s.r, 0) / samples.length;
  const pts = [e.lo, e.mean, e.hi].map((x) => passSensitivityPoint(base, m0, x));
  const val = (p: { pPass: number; pDead: number }) => (funded ? 1 - p.pDead : p.pPass);
  const vals = pts.map(val);
  if (vals.some((v) => !fin(v))) return fail("not_computable", "The simulation could not be run for this account");
  const p = vals[1];
  const w = wilson(Math.round(p * PASS_PATHS), PASS_PATHS);
  return ok({
    metric,
    p,
    lo: Math.min(...vals),
    hi: Math.max(...vals),
    bandKind: "edge_sensitivity",
    edgeR: { mean: e.mean, lo: e.lo, hi: e.hi, n: e.n },
    mcHalfWidth: w ? (w[1] - w[0]) / 2 : null,
    paths: PASS_PATHS,
    samples: samples.length,
    seed,
    horizonTrades,
    captions: [
      captionHorizon(horizonTrades),
      ...(oneSlot ? [CAPTION_ONE_SLOT] : []),
      ...(funded ? [CAPTION_SURVIVE] : []),
      captionEdgeBand(e),
      LABEL_MC,
      CAVEAT_SENS,
      CAVEAT_FUTURE,
      CAVEAT_EDGE,
      CAVEAT_COSTS,
    ],
  });
}

export function passFor(snap: Snapshot, account: Account, history: BalancePoint[], trades: TradeRow[], memo: PassMemo = passMemo) {
  const own = history.filter((h) => h.account_id === account.id);
  let last: BalancePoint | null = null;
  for (const h of own) if (!last || Date.parse(h.ts) >= Date.parse(last.ts)) last = h;
  // Båndets edge-input er den låste OOS-konstant (ikke snap.mc)
  const e = { ...edgeBand(), se: OOS_EDGE.se };
  const key = passMemoKey({
    snapAsof: snap.asof,
    accountId: account.id,
    settingsHash: settingsHash(account.settings),
    lastBalanceRow: last ? `${last.ts}|${last.balance}|${last.reason ?? ""}` : "-",
    closedTrades: trades.filter((t) => t.account_id === account.id && t.status === "closed").length,
    center: e.mean,
    se: e.se,
    n: e.n,
    horizonTrades: horizonTradesOf(snap, account.settings),
  });
  return memo.get(key, () => computePass(snap, account));
}

// ── Samlet: kilder ind, dashboard ud. Hver sektion fejler for sig. ─────────
export interface DashSources {
  /** Gemt snapshot (null = intet). Må aldrig genopbygge eller gemme. */
  snapshot(): Promise<Snapshot | null>;
  /** system_state; null = ukendt (lokal tilstand) */
  system(): Promise<SystemState | null>;
  accounts(): Promise<Account[]>;
  trades(ids: string[]): Promise<TradeRow[]>;
  balances(ids: string[]): Promise<BalancePoint[]>;
}

type Loaded<T> = { ok: true; v: T } | { ok: false; err: unknown };
async function load<T>(f: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, v: await f() };
  } catch (err) {
    return { ok: false, err };
  }
}

const DB_MSG = "The database could not be read. Try again shortly.";
const INTERNAL_MSG = "The calculation failed on the server.";

/** Kør én sektion; en uventet fejl bliver til error/internal i stedet for at vælte svaret */
function guard<T>(f: () => Section<T>, onError?: (e: unknown) => void): Section<T> {
  try {
    return f();
  } catch (e) {
    onError?.(e);
    return fail("internal", INTERNAL_MSG);
  }
}

export async function buildDashboard(
  src: DashSources,
  opts: { nowMs?: number; memo?: PassMemo; onError?: (where: string, e: unknown) => void; owner?: boolean } = {},
): Promise<DashboardV1> {
  const nowMs = opts.nowMs ?? Date.now();
  const memo = opts.memo ?? passMemo;
  const log = (where: string) => (e: unknown) => opts.onError?.(where, e);

  const [snapL, sysL, accL] = await Promise.all([load(() => src.snapshot()), load(() => src.system()), load(() => src.accounts())]);
  if (!snapL.ok) log("snapshot")(snapL.err);
  if (!sysL.ok) log("system")(sysL.err);
  if (!accL.ok) log("accounts")(accL.err);

  // Snapshot-afhængige sektioner deler samme fejl
  let snapErr: Section<never> | null = null;
  let snap: Snapshot | null = null;
  if (!snapL.ok) snapErr = fail("db_unavailable", DB_MSG);
  else if (!snapL.v) snapErr = fail("no_snapshot", "There is no market data yet. Waiting for the first update.");
  else if (snapL.v.v !== SNAPSHOT_VERSION) snapErr = fail("snapshot_outdated", "Market data is in an old format and will be updated at the next run.");
  else snap = snapL.v;

  // Den rå fejltekst kun til ejeren; alle andre får en generisk status (som /api/state). Standard er "ikke ejer".
  const sysRaw = sysL.ok ? sysL.v : null;
  const sys = opts.owner === true || !sysRaw?.last_error ? sysRaw : { ...sysRaw, last_error: "The latest update failed" };
  const freshness: Section<DataFreshness> = snap
    ? guard(() => ok(buildFreshness(snap, sys, nowMs)), log("freshness"))
    : (snapErr as Section<DataFreshness>);
  const session = guard(() => ok(buildSession(nowMs)), log("session"));
  const signals: Section<SignalToday[]> = snap
    ? guard(() => {
        const list = buildSignals(snap);
        return list.length ? ok(list) : empty("no_signals", "No new signals at the latest close.");
      }, log("signals"))
    : (snapErr as Section<SignalToday[]>);

  let accounts: Section<DashboardAccount[]>;
  if (!accL.ok) accounts = fail("db_unavailable", DB_MSG);
  else if (!accL.v.length) accounts = empty("no_accounts", "No active accounts. Create one in the account menu.");
  else {
    const ids = accL.v.map((a) => a.id);
    const [trL, bhL] = await Promise.all([load(() => src.trades(ids)), load(() => src.balances(ids))]);
    if (!trL.ok) log("trades")(trL.err);
    if (!bhL.ok) log("balances")(bhL.err);
    const tradesErr = trL.ok ? null : fail<never>("db_unavailable", DB_MSG);
    accounts = ok(
      accL.v.map((acc): DashboardAccount => {
        const a = acc.settings;
        const trades = trL.ok ? trL.v.filter((t) => t.account_id === acc.id) : [];
        let d: Derived | null = null;
        let dErr: Section<never> | null = tradesErr ?? snapErr;
        if (!dErr && snap) {
          try {
            d = derive(snap, a, trades);
          } catch (e) {
            log(`derive:${acc.id}`)(e);
            dErr = fail("internal", INTERNAL_MSG);
          }
        }
        const fromD = <T>(f: (d: Derived) => Section<T>): Section<T> => (d ? guard(() => f(d), log(`account:${acc.id}`)) : (dErr as Section<T>));
        const limits: Section<LossLimits> = tradesErr
          ? tradesErr
          : !bhL.ok
            ? fail("db_unavailable", DB_MSG)
            : guard(() => buildLimits({ account: acc, history: bhL.v, trades, nowMs }), log(`limits:${acc.id}`));
        const pass: Section<PassProbability> =
          tradesErr ?? snapErr ?? (!bhL.ok ? fail("db_unavailable", DB_MSG) : guard(() => passFor(snap as Snapshot, acc, bhL.v, trades, memo), log(`pass:${acc.id}`)));
        return {
          id: acc.id,
          name: acc.name,
          phase: a.phase,
          accType: a.accType,
          buffer: fromD((x) => ok(bufferOf(a, x))),
          limits,
          pass,
          positions: fromD((x) => {
            const p = positionsOf(x);
            return p.length ? ok(p) : empty("no_open_positions", "No open positions.");
          }),
          signals: fromD((x) => {
            const s = accountSignalsOf(x);
            return s.length ? ok(s) : empty("no_signals", "No new signals at the latest close.");
          }),
        };
      }),
    );
  }

  return { version: DASHBOARD_VERSION, asOf: instant(nowMs), freshness, session, signals, accounts };
}

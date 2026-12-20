// View-model for /lab-ui (Obsidian Telemetry). Ren og læsende: ingen regler eller parametre ændres her.
// To kilder giver samme form: syntetisk snapshot + derive(), eller /api/snapshot + /api/dashboard.

import { CURRENCIES, STRESS_STOP_R, stressHeatUsd, type AccountSettings } from "../config";
import type { DashboardV1 } from "../dashboard-types";
import type { Derived } from "../derive";
import type { Snapshot, SymSnap } from "../snapshot";

/** Scan → trend/pullback-filter → FTMO-vagt → klar / blokeret / aktiv */
export type Stage = "scan" | "filter" | "ready" | "blocked" | "active";

export interface PairView {
  s: SymSnap;
  price: number;
  stage: Stage;
  side: 1 | -1 | 0;
  /** Kort forklaring til UI */
  why: string;
}

export interface PositionView {
  sym: string;
  side: 1 | -1;
  lots: number;
  riskUsd: number;
  pnlUsd: number | null;
}

/** Vagtværdier til visning. null = ikke kendt fra kilden. */
export interface GuardView {
  kCush: number | null;
  capPct: number | null;
  maxOpen: number;
  slotsUsed: number;
  stressOn: boolean;
  /** Gap-stress-loft i USD (samlet åben risiko), null når slået fra */
  stressCapUsd: number | null;
  dayLossPct: number | null;
  dayLossLimitUsd: number | null;
  /** Plads til dagens tabsgrænse ved nuværende saldo (før åben stop-risiko) */
  dayLossRoomUsd: number | null;
  openRiskUsd: number;
  cushionUsd: number | null;
  riskPerTradeUsd: number | null;
  acctSize: number;
  balanceUsd: number;
}

export interface CockpitView {
  pairs: PairView[];
  positions: PositionView[];
  guard: GuardView;
}

export const sideWord = (side: number) => (side > 0 ? "LONG" : side < 0 ? "SHORT" : "—");

/** Trendretning på næste bar ud fra dagens score (samme tærskel som motoren). */
export function trendSide(s: SymSnap, thr: number): 1 | -1 | 0 {
  if (s.score === null) return 0;
  return s.score > thr ? 1 : s.score < -thr ? -1 : 0;
}

/** Trin for et par uden signal og uden position. */
function idle(s: SymSnap, thr: number): Pick<PairView, "stage" | "side" | "why"> {
  const side = trendSide(s, thr);
  return side === 0
    ? { stage: "scan", side, why: "Ingen trend (|score| under tærskel)" }
    : { stage: "filter", side, why: `Trend ${sideWord(side)} · venter på pullback` };
}

const price = (s: SymSnap) => s.live?.c ?? s.close;

/** Fra snapshot + derive(): bruges til syntetiske data (rigtig motor, opdigtede kurser). */
export function viewFromDerived(snap: Snapshot, account: AccountSettings, d: Derived, dayLossRoomUsd: number): CockpitView {
  const thr = snap.params.regimeThr;
  const stressCapUsd = account.stressCap ? stressHeatUsd(account.acctSize, account.dayLossPct) : null;
  let free = account.maxOpen - d.slotsUsed;
  // Rækkefølgen (billigst først) afgør, hvem der får de ledige pladser
  const verdict = new Map<string, Pick<PairView, "stage" | "side" | "why">>();
  for (const t of d.tickets) {
    if (t.taken) continue;
    const block = !t.sizing.ok
      ? "Buffer rækker ikke til mindste lot"
      : t.clash
        ? `Valutaregel: ${t.clash} allerede i samme retning`
        : free <= 0
          ? `Max open ${account.maxOpen} er brugt`
          : stressCapUsd !== null && d.openRisk + t.sizing.riskUsd > stressCapUsd + 1e-9
            ? "Gap-stress-loftet ville blive overskredet"
            : null;
    if (!block) free -= 1;
    verdict.set(t.s.sym, { stage: block ? "blocked" : "ready", side: t.side, why: block ?? `${t.sizing.lots.toFixed(2)} lot · $${t.sizing.riskUsd.toFixed(0)} risiko` });
  }
  const open = new Map(d.open.map((p) => [p.t.symbol, p]));
  const pairs = snap.syms.map((s): PairView => {
    const p = open.get(s.sym);
    const v = p ? { stage: "active" as const, side: p.t.side, why: p.why } : (verdict.get(s.sym) ?? idle(s, thr));
    return { s, price: price(s), ...v };
  });
  return {
    pairs,
    positions: d.open.map((p) => ({ sym: p.t.symbol, side: p.t.side, lots: p.t.lots, riskUsd: p.t.risk_usd, pnlUsd: p.pnlUsd })),
    guard: {
      kCush: account.kCush,
      capPct: account.capPct,
      maxOpen: account.maxOpen,
      slotsUsed: d.slotsUsed,
      stressOn: account.stressCap,
      stressCapUsd,
      dayLossPct: account.dayLossPct,
      dayLossLimitUsd: (account.acctSize * account.dayLossPct) / 100,
      dayLossRoomUsd,
      openRiskUsd: d.openRisk,
      cushionUsd: d.budget.cushion,
      riskPerTradeUsd: d.budget.riskUsd,
      acctSize: account.acctSize,
      balanceUsd: account.balance,
    },
  };
}

/**
 * Fra de læsende API'er. Klienten regner ikke buffer eller tabsgrænser selv (dashboard-kontraktens regel);
 * kCush, loft og dagstabs-procent findes ikke i svaret og vises derfor som ukendte.
 * Returnerer null, hvis der ikke er en konto med buffer at vise.
 */
export function viewFromLive(snap: Snapshot, dash: DashboardV1): CockpitView | null {
  if (dash.accounts.state !== "ok") return null;
  const acct = dash.accounts.data[0];
  if (!acct || acct.buffer.state !== "ok") return null;
  const b = acct.buffer.data;
  const limits = acct.limits.state === "ok" ? acct.limits.data : null;
  const positions = acct.positions.state === "ok" ? acct.positions.data : [];
  const signals = acct.signals.state === "ok" ? acct.signals.data : [];
  const thr = snap.params.regimeThr;
  const open = new Map(positions.map((p) => [p.sym, p]));
  const sig = new Map(signals.filter((x) => !x.taken).map((x) => [x.sym, x]));
  const free = b.maxOpen - b.slotsUsed;
  const pairs = snap.syms.map((s): PairView => {
    const p = open.get(s.sym);
    const x = sig.get(s.sym);
    let v: Pick<PairView, "stage" | "side" | "why">;
    if (p) v = { stage: "active", side: p.side, why: p.why };
    else if (x) {
      const block = !x.sizingOk
        ? "Buffer rækker ikke til mindste lot"
        : x.clash
          ? `Valutaregel: ${x.clash} allerede i samme retning`
          : x.rank < 1 || x.rank > free
            ? `Max open ${b.maxOpen} er brugt`
            : null;
      v = { stage: block ? "blocked" : "ready", side: x.side, why: block ?? `${x.lots.toFixed(2)} lot · $${x.riskUsd.toFixed(0)} risiko` };
    } else v = idle(s, thr);
    return { s, price: price(s), ...v };
  });
  return {
    pairs,
    positions: positions.map((p) => ({ sym: p.sym, side: p.side, lots: p.lots, riskUsd: p.riskUsd, pnlUsd: p.pnlUsd })),
    guard: {
      kCush: null,
      capPct: null,
      maxOpen: b.maxOpen,
      slotsUsed: b.slotsUsed,
      stressOn: b.stressRoomUsd !== null,
      stressCapUsd: b.stressRoomUsd === null ? null : b.stressRoomUsd + b.openRiskUsd,
      dayLossPct: null,
      dayLossLimitUsd: limits?.dailyLossLimitUsd ?? null,
      dayLossRoomUsd: limits?.dailyLossRoomUsd ?? null,
      openRiskUsd: b.openRiskUsd,
      cushionUsd: b.cushionUsd,
      riskPerTradeUsd: b.riskPerNewTradeUsd,
      acctSize: b.acctSize,
      balanceUsd: b.balanceUsd,
    },
  };
}

export interface CcyExposure {
  ccy: string;
  /** Netto risiko i USD: positiv = lang valutaen */
  netUsd: number;
  /** Antal åbne ben i valutaen */
  legs: number;
}

/** Valutaeksponering: hver position giver +risiko på den købte valuta og −risiko på den solgte. */
export function currencyExposure(positions: PositionView[]): CcyExposure[] {
  const m = new Map<string, CcyExposure>(CURRENCIES.map((c) => [c, { ccy: c, netUsd: 0, legs: 0 }]));
  for (const p of positions) {
    for (const [ccy, sign] of [[p.sym.slice(0, 3), p.side], [p.sym.slice(3), -p.side]] as const) {
      const e = m.get(ccy);
      if (!e) continue;
      e.netUsd += sign * Math.max(0, p.riskUsd);
      e.legs += 1;
    }
  }
  return [...m.values()];
}

export interface Stress {
  /** Tab hvis alle åbne handler stopper med 1R gap */
  lossUsd: number;
  /** Andel af dagens tabsgrænse (null hvis grænsen er ukendt) */
  ofDayLimit: number | null;
  /** Samme tab i % af kontoen */
  pctOfAccount: number;
}

export function gapStress(g: Pick<GuardView, "openRiskUsd" | "dayLossLimitUsd" | "acctSize">): Stress {
  const lossUsd = g.openRiskUsd * STRESS_STOP_R;
  return {
    lossUsd,
    ofDayLimit: g.dayLossLimitUsd ? lossUsd / g.dayLossLimitUsd : null,
    pctOfAccount: g.acctSize > 0 ? (lossUsd / g.acctSize) * 100 : 0,
  };
}

export interface CorrLink {
  a: string;
  b: string;
  rho: number;
}

/** Parvise korrelationer over tærsklen, stærkeste først. */
export function corrLinks(corr: Snapshot["corr"], min: number): CorrLink[] {
  const out: CorrLink[] = [];
  for (let i = 0; i < corr.syms.length; i++) {
    for (let j = i + 1; j < corr.syms.length; j++) {
      const rho = corr.m[i]?.[j];
      if (typeof rho === "number" && Math.abs(rho) >= min) out.push({ a: corr.syms[i], b: corr.syms[j], rho });
    }
  }
  return out.sort((x, y) => Math.abs(y.rho) - Math.abs(x.rho));
}

// ── Struktur (kun visning; indgår IKKE i C1) ───────────────────────────────

export interface StructureLine {
  kind: "BOS" | "CHOCH";
  dir: 1 | -1;
  price: number;
  /** Bar-indeks for swing-punktet og for bruddet */
  from: number;
  to: number;
}

export interface Zone {
  kind: "demand" | "supply";
  top: number;
  bottom: number;
  from: number;
}

export interface Structure {
  lines: StructureLine[];
  zones: Zone[];
}

/**
 * Simpel swing-struktur: pivot = højeste/laveste i ±k bars (kendt k bars senere). Close gennem seneste pivot
 * er BOS i trendens retning, ellers CHOCH. Zonen er pivot-barens spænd ved seneste swing.
 */
export function structure(ch: { h: number[]; l: number[]; c: number[] }, k = 3, keep = 4): Structure {
  const { h, l, c } = ch;
  const lines: StructureLine[] = [];
  let hi: { i: number; broken: boolean } | null = null;
  let lo: { i: number; broken: boolean } | null = null;
  let dir: 1 | -1 | 0 = 0;
  for (let i = 0; i < c.length; i++) {
    const p = i - k;
    if (p >= k) {
      let isHi = true;
      let isLo = true;
      for (let j = p - k; j <= p + k; j++) {
        if (h[j] > h[p]) isHi = false;
        if (l[j] < l[p]) isLo = false;
      }
      if (isHi) hi = { i: p, broken: false };
      if (isLo) lo = { i: p, broken: false };
    }
    if (hi && !hi.broken && c[i] > h[hi.i]) {
      lines.push({ kind: dir === -1 ? "CHOCH" : "BOS", dir: 1, price: h[hi.i], from: hi.i, to: i });
      hi.broken = true;
      dir = 1;
    }
    if (lo && !lo.broken && c[i] < l[lo.i]) {
      lines.push({ kind: dir === 1 ? "CHOCH" : "BOS", dir: -1, price: l[lo.i], from: lo.i, to: i });
      lo.broken = true;
      dir = -1;
    }
  }
  const zones: Zone[] = [];
  if (lo && !lo.broken) zones.push({ kind: "demand", top: h[lo.i], bottom: l[lo.i], from: lo.i });
  if (hi && !hi.broken) zones.push({ kind: "supply", top: h[hi.i], bottom: l[hi.i], from: hi.i });
  return { lines: lines.slice(-keep), zones };
}

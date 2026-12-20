// Det, /lab-ui sender til klienten: cockpit-view, korrelationer og ur. Samme form for syntetiske og live data.

import type { Snapshot, SymSnap } from "../snapshot";
import type { CockpitView, GuardView, Stage } from "./model";
import { gapStress } from "./model";

export interface LabFeed {
  synthetic: boolean;
  view: CockpitView;
  corr: Snapshot["corr"];
  regimeThr: number;
  zIn: number;
  /** "Nu" da data blev lavet (syntetisk) eller hentet (live) */
  at: number;
  lastClosed: string;
  nextCloseMs: number;
}

const CHART_BARS = 110;

/** Kun de bars og felter, skærmen tegner (det fulde snapshot er ca. ti gange større). */
function slimSym(s: SymSnap): SymSnap {
  const c = s.chart;
  const from = Math.max(0, c.d.length - CHART_BARS);
  const cut = <T,>(a: T[]) => a.slice(from);
  return {
    ...s,
    spark: s.spark.slice(-40),
    chart: { d: cut(c.d), o: cut(c.o), h: cut(c.h), l: cut(c.l), c: cut(c.c), m10: [], m5: [], reg: [], z: [], mk: c.mk.filter(([i]) => i >= from).map(([i, g]) => [i - from, g]) },
  };
}

export function toFeed(snap: Snapshot, view: CockpitView, at: number, synthetic: boolean): LabFeed {
  return {
    synthetic,
    view: { ...view, pairs: view.pairs.map((p) => ({ ...p, s: slimSym(p.s) })) },
    corr: { syms: snap.corr.syms, m: snap.corr.m.map((r) => r.map((x) => Math.round(x * 100) / 100)) },
    regimeThr: snap.params.regimeThr,
    zIn: snap.params.zIn,
    at,
    lastClosed: snap.lastClosed,
    nextCloseMs: snap.nextCloseMs,
  };
}

/** Reference fra designoplægget, IKKE kontoens grænse: den læses altid fra kontoindstillingerne. */
export const REF_DAY_LOSS_PCT = 3;

/** Dagens tab lagt oven på hinanden, alt i USD. null når dagsgrænsen er ukendt. */
export interface LossLadder {
  limitUsd: number;
  limitPct: number;
  /** Allerede tabt i dag */
  usedUsd: number;
  /** Tab hvis alle åbne handler rammer stop */
  stopUsd: number;
  /** Ekstra tab hvis de samtidig gapper 1R */
  gapUsd: number;
  totalUsd: number;
  /** totalUsd / limitUsd */
  share: number;
  /** Total i % af kontoen */
  totalPct: number;
}

export function lossLadder(g: GuardView): LossLadder | null {
  if (!g.dayLossLimitUsd || g.dayLossRoomUsd === null || g.acctSize <= 0) return null;
  const limitUsd = g.dayLossLimitUsd;
  const usedUsd = Math.max(0, limitUsd - g.dayLossRoomUsd);
  const stopUsd = g.openRiskUsd;
  const gapUsd = Math.max(0, gapStress(g).lossUsd - stopUsd);
  const totalUsd = usedUsd + stopUsd + gapUsd;
  return { limitUsd, limitPct: (limitUsd / g.acctSize) * 100, usedUsd, stopUsd, gapUsd, totalUsd, share: totalUsd / limitUsd, totalPct: (totalUsd / g.acctSize) * 100 };
}

/** Hvor langt parret er nået; bruges til rækkefølge på bus og i kortbunken. */
const DEPTH: Record<Stage, number> = { active: 0, ready: 1, blocked: 2, filter: 3, scan: 4 };
export function byDepth<T extends { stage: Stage }>(pairs: T[]): T[] {
  return [...pairs].sort((a, b) => DEPTH[a.stage] - DEPTH[b.stage]);
}

export function stageCounts(pairs: { stage: Stage }[]): Record<Stage, number> {
  const n: Record<Stage, number> = { scan: 0, filter: 0, ready: 0, blocked: 0, active: 0 };
  for (const p of pairs) n[p.stage]++;
  return n;
}

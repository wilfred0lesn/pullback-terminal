// CRYPTO · TREND på serveren: daglig papirhandel efter samme regel som den låste test (research/trend).
// Beslutning ved dagens luk (UTC), handel til kursen, når jobbet kører. Ren logik uden netværk, wallet eller nøgler.
import type { AlertMessage } from "../alerts";
import { annualVol, trendShare } from "./paper";

export const DAY = 864e5;
export const CORE = ["BTC", "ETH", "SOL"] as const;
export type Core = (typeof CORE)[number];
export type PerCoin = Record<Core, number>;
export const START = 1000;
/** Samme antagelser som den låste test: 0,3 % pr. handel, bånd på 5 % af kontoen, 25 % udsvingsmål */
export const COST = 0.003;
const BAND = 0.05;
const VOL = 0.25;
/** Nødstop: sælg alt og stop ved så stort et fald fra start. Fandtes ikke i testen, hvor største fald var 10,4 %. */
export const MAX_LOSS = 0.2;
/** Otte uger i træk uden en misset dag, før rigtige penge overvejes */
export const CLEAN_GOAL = 56;

export interface TrendFill {
  day: string;
  t: number;
  sym: Core;
  /** Positiv = køb */
  qty: number;
  px: number;
  usd: number;
  cost: number;
}
export interface TrendState {
  v: 1;
  t0: number;
  /** Seneste lukkede dag, der er handlet på */
  day: string;
  cash: number;
  qty: PerCoin;
  /** Andel af de ni vinduer, der er købt */
  share: PerCoin;
  px: PerCoin;
  fills: TrendFill[];
  curve: [string, number][];
  /** Dage i træk uden udfald, og missede dage i alt */
  clean: number;
  missed: number;
  halted: boolean;
  /** Seneste dag, hvor en besked om handler nåede mindst én enhed */
  pushed: string | null;
}

export const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Seneste lukkede UTC-dag */
export const closedDay = (now: number) => dayKey(Math.floor(now / DAY) * DAY - DAY);
const per = (f: (s: Core) => number) => Object.fromEntries(CORE.map((s) => [s, f(s)])) as PerCoin;
export const equity = (s: Pick<TrendState, "cash" | "qty">, px: PerCoin) => CORE.reduce((e, c) => e + s.qty[c] * px[c], s.cash);

export function fresh(now: number): TrendState {
  const nul = per(() => 0);
  return { v: 1, t0: now, day: "", cash: START, qty: nul, share: nul, px: nul, fills: [], curve: [], clean: 0, missed: 0, halted: false, pushed: null };
}

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const coins = (x: unknown) => typeof x === "object" && x !== null && CORE.every((c) => num((x as PerCoin)[c]));
export function parseTrend(x: unknown): TrendState | null {
  const s = x as TrendState | null | undefined;
  if (!s || s.v !== 1 || typeof s.day !== "string" || typeof s.halted !== "boolean") return null;
  if (![s.t0, s.cash, s.clean, s.missed].every(num) || ![s.qty, s.share, s.px].every(coins)) return null;
  return Array.isArray(s.fills) && Array.isArray(s.curve) ? s : null;
}

/** Én dag. `closes` slutter med den lukkede dag, `px` er kursen nu. Samme dag to gange ændrer intet. */
export function step(prev: TrendState, closes: Record<Core, number[]>, px: PerCoin, now: number): TrendState {
  const day = closedDay(now);
  if (prev.day >= day) return prev;
  if (!CORE.every((c) => px[c] > 0 && closes[c].length > 0)) throw new Error("prices are missing");
  const gap = prev.day ? Math.round((Date.parse(day) - Date.parse(prev.day)) / DAY) - 1 : 0;
  const close = per((c) => closes[c][closes[c].length - 1]);
  const s: TrendState = { ...prev, day, qty: { ...prev.qty }, px, share: per((c) => trendShare(closes[c])), missed: prev.missed + gap, clean: gap > 0 ? 1 : prev.clean + 1 };
  const fills: TrendFill[] = [];
  const trade = (sym: Core, want: number) => {
    const dq = want > 0 ? Math.min(want, Math.max(0, s.cash) / (px[sym] * (1 + COST))) : want;
    if (!dq) return;
    const usd = dq * px[sym];
    const cost = Math.abs(usd) * COST;
    s.cash -= usd + cost;
    s.qty[sym] = want < 0 && s.qty[sym] + dq < 1e-12 ? 0 : s.qty[sym] + dq;
    fills.push({ day, t: now, sym, qty: dq, px: px[sym], usd, cost });
  };
  if (!s.halted && equity(prev, px) <= START * (1 - MAX_LOSS)) s.halted = true;
  const eq = equity(prev, close);
  const diff = per((c) => {
    if (s.halted) return -s.qty[c];
    // Under 91 lukkekurser kendes udsvinget ikke: ingen position
    const w = closes[c].length > 90 ? (s.share[c] * Math.min(1, VOL / (annualVol(closes[c]) || VOL))) / CORE.length : 0;
    const d = (w * eq) / close[c] - s.qty[c];
    return w === 0 || Math.abs(d) * close[c] > BAND * eq ? d : 0;
  });
  for (const c of CORE) if (diff[c] < 0) trade(c, diff[c]);
  for (const c of CORE) if (diff[c] > 0) trade(c, diff[c]);
  s.fills = [...prev.fills, ...fills].slice(-500);
  s.curve = [...prev.curve, [day, Math.round(equity(s, px) * 100) / 100] as [string, number]].slice(-1500);
  return s;
}

const kr = (x: number) => `$${Math.abs(x).toFixed(2)}`;
/** Beskeden om dagens handler, eller null når der ikke er noget nyt at fortælle */
export function composeTrend(s: TrendState): AlertMessage | null {
  const f = s.fills.filter((x) => x.day === s.day);
  if (!f.length || s.pushed === s.day) return null;
  const lines = f.map((x) => `${x.usd > 0 ? "Buy" : "Sell"} ${x.sym} for ${kr(x.usd)} at ${x.px.toFixed(2)}`);
  return {
    title: s.halted ? "TREND has stopped (paper)" : "TREND traded (paper)",
    body: `${lines.join("\n")}\nAccount: ${kr(equity(s, s.px))}. No real money.`,
    tag: `trend-${s.day}`,
    actionable: true,
    url: "/crypto",
  };
}

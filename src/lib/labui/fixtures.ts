// SYNTETISKE demo-data til /lab-ui: opdigtede kurser (seedet valutafaktor-model) kørt gennem den rigtige
// motor og derive(). Intet herfra er markedsdata, konti eller handler.

import { CURRENCIES, DEFAULT_ACCOUNT, LIVE_SYMBOLS, type AccountSettings } from "../config";
import { derive } from "../derive";
import type { Bar } from "../quant/engine";
import { buildSnapshot, type Snapshot } from "../snapshot";
import type { TradeRow } from "../store";
import { viewFromDerived, type CockpitView } from "./model";

/** Fast "nu" (fredag 18/12-2026 12:00 UTC), så server og klient viser det samme. */
export const DEMO_NOW = Date.UTC(2026, 11, 18, 12);
const BARS = 320;

/** USD-værdi pr. enhed ved start */
const START: Record<string, number> = { USD: 1, EUR: 1.09, GBP: 1.27, JPY: 0.0067, AUD: 0.66, NZD: 0.6, CAD: 0.73, CHF: 1.12 };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weekdays(n: number): string[] {
  const out: string[] = [];
  for (let t = DEMO_NOW - 86_400_000; out.length < n; t -= 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out.reverse();
}

export function demoSeries(seed = 259): Record<string, Bar[]> {
  const r = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const days = weekdays(BARS);
  // Hver valuta får skiftende trendfaser plus støj; parrene arver dermed rigtige korrelationer
  const logs: Record<string, number[]> = {};
  for (const c of CURRENCIES) {
    let x = Math.log(START[c]);
    let drift = 0;
    logs[c] = days.map((_, i) => {
      if (i % 70 === 0) drift = c === "USD" ? 0 : (r() - 0.5) * 0.0022;
      x += c === "USD" ? gauss() * 0.0012 : drift + gauss() * 0.0031;
      return x;
    });
  }
  const out: Record<string, Bar[]> = {};
  for (const s of LIVE_SYMBOLS) {
    const d = s.digits;
    const round = (v: number) => Number(v.toFixed(d));
    let prev = Math.exp(logs[s.base][0] - logs[s.quote][0]);
    out[s.sym] = days.map((day, i) => {
      const c = Math.exp(logs[s.base][i] - logs[s.quote][i]);
      const o = prev;
      prev = c;
      const wick = () => Math.abs(gauss()) * 0.0022 * c;
      return { d: day, o: round(o), h: round(Math.max(o, c) + wick()), l: round(Math.min(o, c) - wick()), c: round(c) };
    });
  }
  return out;
}

export interface DemoData {
  snapshot: Snapshot;
  view: CockpitView;
}

/** inTrade = med én illustrativ åben handel (viser AKTIV og max open-blokering); ellers flad konto. */
export function demoData(inTrade = true): DemoData {
  const snapshot = buildSnapshot({ series: demoSeries(), forming: {}, nowMs: DEMO_NOW, source: "SYNTHETIC" });
  const account: AccountSettings = { ...DEFAULT_ACCOUNT, balance: 10120 };
  // Én illustrativ åben handel på et par uden nyt signal
  const s = snapshot.syms.find((x) => x.sym === "EURJPY" && x.sig !== 1 && x.sig !== -1) ?? snapshot.syms.find((x) => x.sig === 0)!;
  const side: 1 | -1 = (s.score ?? 0) < 0 ? -1 : 1;
  const dist = s.stopDistNext;
  const lots = Math.max(0.01, Math.floor((150 / (dist * s.usdPerUnit * account.lotUnits)) * 100) / 100);
  const entry = s.close - side * dist * 0.25;
  const trade: TradeRow = {
    id: "demo-1",
    account_id: "demo",
    symbol: s.sym,
    side,
    lots,
    entry_px: entry,
    stop_px: entry - side * dist,
    risk_usd: Math.round(lots * dist * s.usdPerUnit * account.lotUnits * 100) / 100,
    signal_date: null,
    opened_at: `${snapshot.lastClosed}T21:05:00Z`,
    status: "open",
    exit_px: null,
    closed_at: null,
    pnl_usd: null,
    r_mult: null,
    exit_reason: null,
    note: "SYNTHETIC",
  };
  const d = derive(snapshot, account, inTrade ? [trade] : []);
  const dayLossRoom = (account.acctSize * account.dayLossPct) / 100 - (inTrade ? 42 : 0);
  return { snapshot, view: viewFromDerived(snapshot, account, d, dayLossRoom) };
}

// KUN TIL UDVIKLING: lokale testdata til MIN KANT. Bruges kun, når siden åbnes med ?mock=1 i
// udviklingstilstand (aldrig i produktion), og siden viser tydeligt "TESTDATA".
// Rapporten regnes med Quants egne funktioner på opdigtede journalhandler, så visningen testes mod
// præcis samme form som den rigtige.

import {
  currentReport,
  personalReport,
  type CurrentAccountRow,
  type CurrentTradeRow,
} from "@/lib/quant/personal";
import type { PersonalTrade } from "@/lib/quant/personal/types";
import type { ImportResp, PersonalAccount, PersonalResp } from "./types";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

const wall = (ms: number) => new Date(ms).toISOString();

function makeTrades(n: number, seed = 42): PersonalTrade[] {
  const r = rng(seed);
  const out: PersonalTrade[] = [];
  let t = Date.parse("2026-08-03T08:00:00Z");
  for (let i = 0; i < n; i++) {
    t += (10 + r() * 50) * 3600_000;
    const side = r() < 0.5 ? "buy" : "sell";
    const dir = side === "buy" ? 1 : -1;
    const entry = +(1.07 + r() * 0.03).toFixed(5);
    const stop = 0.0015 + r() * 0.001;
    const noSl = r() < 0.08;
    const riskTarget = 0.4 + r() * 1.9; // % af 10k
    const volume = +Math.max(
      0.01,
      ((riskTarget / 100) * 10000) / (stop * 100000),
    ).toFixed(2);
    const rr = r() < 0.46 ? 0.6 + r() * 2.2 : -1;
    const exit = +(entry + dir * stop * rr).toFixed(5);
    const profit = +((exit - entry) * dir * volume * 100000).toFixed(2);
    const dur = (0.5 + r() * 20) * 3600;
    out.push({
      ticket: String(81_000_000 + i * 7),
      symbol: "EURUSD",
      side,
      volume,
      openTime: wall(t),
      closeTime: wall(t + dur * 1000),
      openPrice: entry,
      closePrice: exit,
      sl: noSl ? null : +(entry - dir * stop).toFixed(5),
      tp: null,
      swap: 0,
      commission: -+(volume * 5).toFixed(2),
      profit,
      pips: +(((exit - entry) * dir) / 0.0001).toFixed(1),
      durationSec: Math.round(dur),
      mae: null,
      mfe: null,
    });
  }
  return out;
}

/** Opdigtede nuværende konti: én med nok handler, én med for få og én uden lukkede handler */
const CURRENT_ACCOUNTS: CurrentAccountRow[] = [
  {
    id: "mock-a",
    name: "TESTDATA 10K",
    settings: { phase: "Verification", acctSize: 10000, balance: 10240 },
  },
  {
    id: "mock-b",
    name: "TESTDATA 25K",
    settings: { phase: "Challenge", acctSize: 25000, balance: 24890 },
  },
  {
    id: "mock-c",
    name: "TESTDATA NY",
    settings: { phase: "Challenge", acctSize: 10000, balance: 10000 },
  },
];

function makeRows(
  account_id: string,
  n: number,
  open: number,
  riskUsd: number,
  seed: number,
): CurrentTradeRow[] {
  const r = rng(seed);
  let t = Date.parse("2026-11-02T08:00:00Z");
  return Array.from({ length: n + open }, (_, i) => {
    t += (8 + r() * 36) * 3600_000;
    const side = r() < 0.5 ? 1 : -1;
    const gbp = r() < 0.4;
    const entry = +((gbp ? 1.31 : 1.07) + r() * 0.03).toFixed(5);
    const stop = 0.002 + r() * 0.002;
    const risk = +(riskUsd * (0.7 + r() * 0.6)).toFixed(2);
    const rr = r() < 0.5 ? 0.5 + r() * 2 : -1;
    const closedMs = t + (1 + r() * 20) * 3600_000;
    const done = i < n;
    const pnl = +(risk * rr).toFixed(2);
    return {
      id: `${account_id}-${i + 1}`,
      account_id,
      symbol: gbp ? "GBPUSD" : "EURUSD",
      side,
      lots: +(risk / (stop * 100000)).toFixed(2),
      entry_px: entry,
      stop_px: +(entry - side * stop).toFixed(5),
      risk_usd: risk,
      opened_at: wall(t),
      status: done ? "closed" : "open",
      exit_px: done ? +(entry + side * stop * rr).toFixed(5) : null,
      closed_at: done ? wall(closedMs) : null,
      pnl_usd: done ? pnl : null,
      r_mult: done ? pnl / risk : null,
    };
  });
}

const CURRENT_ROWS = [
  ...makeRows("mock-a", 36, 1, 70, 7),
  ...makeRows("mock-b", 6, 0, 150, 11),
  ...makeRows("mock-c", 0, 1, 60, 13),
];

let state: {
  account: PersonalAccount | null;
  trades: PersonalTrade[];
  importedAt: string | null;
} = {
  account: { size: 10000, phase: 1, dailyLossPct: 5, maxLossPct: 10 },
  trades: makeTrades(22),
  importedAt: "2026-11-17T09:12:00Z",
};

const resp = (): PersonalResp => {
  const report = state.trades.length
    ? personalReport(state.trades, state.account)
    : null;
  return {
    ok: true,
    account: state.account,
    importedAt: state.importedAt,
    count: state.trades.length,
    report,
    current: {
      accounts: currentReport(
        CURRENT_ACCOUNTS,
        CURRENT_ROWS,
        report?.trades ?? [],
      ),
    },
  };
};

const delay = <T>(v: T) =>
  new Promise<T>((res) => setTimeout(() => res(v), 250));

export const mockApi = {
  get: () => delay(resp()),
  put: (account: PersonalAccount | null) => {
    state = { ...state, account };
    return delay(resp());
  },
  import: async (file: File): Promise<ImportResp> => {
    const lines = Math.max(
      0,
      (await file.text()).split(/\r?\n/).filter((l) => l.trim()).length - 1,
    );
    const added = Math.min(lines, 40);
    state = {
      ...state,
      trades: makeTrades(state.trades.length + added),
      importedAt: new Date().toISOString(),
    };
    const rejected = lines > 3 ? [{ line: 4, reason: "Mangler lukketid" }] : [];
    return delay({
      ok: true,
      added,
      duplicates: Math.max(0, lines - added),
      rejected,
      rejectedCount: rejected.length,
      total: state.trades.length,
    });
  },
  delete: () => {
    const deleted = state.trades.length;
    state = { account: state.account, trades: [], importedAt: null };
    return delay({ ok: true as const, deleted });
  },
};

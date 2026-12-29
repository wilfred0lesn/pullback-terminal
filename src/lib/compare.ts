// Tal til visningen "Sammenlign". Rene funktioner; intet her ændrer signaler, risiko eller lots.
import type { AccountView } from "./derive";
import type { DashboardV1 } from "./dashboard-types";
import type { Snapshot, SymSnap } from "./snapshot";
import { closeTimeMs, sessionClock } from "./time";

export interface AccountCol {
  id: string;
  name: string;
  phase: string;
  size: number;
  balance: number;
  /** Realiseret resultat siden start */
  pnl: number;
  floating: number;
  /** Andel af vejen til målet, 0–1. null = kontoen har intet mål. */
  toGoal: number | null;
  need: number | null;
  /** Plads til kontoens maks-tabsgrænse og andelen af hele tabsrammen. Anslået tab i åbne handler er trukket fra; gevinst er ikke lagt til. */
  floorRoom: number;
  floorShare: number;
  /** Det, kontoen kan tabe i dag: det mindste af dagens grænse og pladsen til gulvet. null = serveren har ikke leveret dagens tal */
  dayRoom: number | null;
  /** Pladsen til dagens grænse alene, kun til visning: så kan siden sige, at dagens grænse er brudt, også når gulvet er tættest på. null som dayRoom */
  dayOnly: number | null;
  dayLimit: number | null;
  pass: { p: number; lo: number; hi: number; survive: boolean } | null;
  risk: number;
  openRisk: number;
  slots: number;
  max: number;
  /** Det vigtigste, der venter på kontoen */
  todo: string | null;
}

export function accountCols(views: AccountView[], dash: DashboardV1 | null, now: number): AccountCol[] {
  const server = dash?.accounts.state === "ok" ? dash.accounts.data : [];
  const dayStart = closeTimeMs(sessionClock(now).lastClosed);
  return views.map(({ a, d }) => {
    const s = a.settings;
    const x = server.find((y) => y.id === a.id);
    const lim = x?.limits.state === "ok" ? x.limits.data : null;
    const p = x?.pass.state === "ok" ? x.pass.data : null;
    const goal = (s.acctSize * s.targetPct) / 100;
    const cap = (s.acctSize * s.maxLossPct) / 100;
    const loss = Math.min(0, d.floating);
    const floorRoom = s.balance - (s.acctSize - cap) + loss;
    // Serverens plads i dag gælder kun, hvis den er regnet på den balance, vi viser, og på den samme FTMO-dag
    const fresh = lim && lim.dayStartAt === dayStart && Math.abs(lim.currentValueUsd - s.balance) < 0.01;
    const dayOnly = fresh ? lim.dailyLossRoomUsd + (lim.includesFloating ? 0 : loss) : null;
    const take = d.tickets.filter((t) => t.rank > 0).sort((a, b) => a.rank - b.rank);
    const free = Math.max(0, s.maxOpen - (d.slotsUsed - d.exits.length));
    const more = Math.min(take.length, free) - 1;
    return {
      id: a.id,
      name: a.name,
      phase: s.phase,
      size: s.acctSize,
      balance: s.balance,
      pnl: s.balance - s.acctSize,
      floating: d.floating,
      toGoal: goal > 0 ? clamp((s.balance - s.acctSize) / goal) : null,
      need: goal > 0 ? Math.max(0, s.acctSize + goal - s.balance) : null,
      floorRoom,
      floorShare: cap > 0 ? clamp(floorRoom / cap) : 0,
      dayRoom: dayOnly == null ? null : Math.min(floorRoom, dayOnly),
      dayOnly,
      dayLimit: lim?.dailyLossLimitUsd ?? null,
      pass: p ? { p: p.p, lo: p.lo, hi: p.hi, survive: p.metric === "survive" } : null,
      risk: d.budget.riskUsd,
      openRisk: d.openRisk,
      slots: d.slotsUsed,
      max: s.maxOpen,
      todo: d.exits.length ? `Close ${d.exits.map((e) => e.t.symbol).join(", ")}` : take.length && free ? `${take[0].side > 0 ? "Buy" : "Sell"} ${take[0].s.sym}${more > 0 ? ` + ${more}` : ""}` : null,
    };
  });
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Kontoen med mindst plads til sin tabsgrænse, målt mod dens egen ramme. null, når der kun er én konto, eller de står lige. */
export function tightest(cols: AccountCol[]): string | null {
  if (cols.length < 2) return null;
  const by = [...cols].sort((a, b) => a.floorShare - b.floorShare);
  return by[1].floorShare - by[0].floorShare > 1e-9 ? by[0].id : null;
}

export interface PairLine {
  s: SymSnap;
  /** Ændring i % siden den første fælles dag */
  v: number[];
  last: number;
  /** Største fald fra en top i perioden, i % */
  dip: number;
  /** 60 dages korrelation med det første valgte par */
  corr: number | null;
}

/** Parrene på de samme dage, alle fra 0. En dag, et af parrene mangler, er ikke med. */
export function pairLines(snap: Snapshot, syms: string[], bars: number): { days: string[]; lines: PairLine[] } {
  const picked = syms.map((x) => snap.syms.find((s) => s.sym === x)).filter((s): s is SymSnap => !!s && s.chart.d.length > 1);
  if (!picked.length) return { days: [], lines: [] };
  const maps = picked.map((s) => new Map(s.chart.d.map((d, i) => [d, s.chart.c[i]])));
  const days = picked[0].chart.d.filter((d) => maps.every((m) => m.has(d))).slice(-(bars + 1));
  const at = (sym: string) => snap.corr.syms.indexOf(sym);
  const first = at(picked[0].sym);
  return {
    days,
    lines: days.length < 2
      ? []
      : picked.map((s, k) => {
          const c = days.map((d) => maps[k].get(d)!);
          const v = c.map((x) => (x / c[0] - 1) * 100);
          let top = c[0];
          let dip = 0;
          for (const x of c) {
            top = Math.max(top, x);
            dip = Math.min(dip, (x / top - 1) * 100);
          }
          const j = at(s.sym);
          return { s, v, last: v[v.length - 1], dip, corr: k === 0 || first < 0 || j < 0 ? null : (snap.corr.m[first]?.[j] ?? null) };
        }),
  };
}

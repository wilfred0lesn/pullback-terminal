// Round 4 · interest rates (OECD 3M interbank, monthly averages, % p.a.) with the protocol's fallback,
// extension and lag rules. Pure: callers pass parsed series.
import type { Ccy } from "./data";

export type MonthlySeries = Map<string, number>; // "YYYY-MM" → % p.a.

export const monthOf = (d: string) => d.slice(0, 7);
export function monthAdd(m: string, k: number): string {
  const [y, mo] = m.split("-").map(Number);
  const t = y * 12 + (mo - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Parse a FRED CSV ("observation_date,SERIES"; "." = missing) into (date, value) pairs. */
export function parseFredCsv(text: string): [string, number][] {
  const out: [string, number][] = [];
  for (const line of text.split(/\r?\n/).slice(1)) {
    const [d, v] = line.split(",");
    if (!d || v === undefined) continue;
    const x = Number(v);
    if (v.trim() === "." || v.trim() === "" || !Number.isFinite(x)) continue;
    out.push([d.trim(), x]);
  }
  return out;
}

/** Monthly series from observations: monthly files keep their value; daily files are averaged per month. */
export function toMonthly(obs: [string, number][]): MonthlySeries {
  const acc = new Map<string, [number, number]>();
  for (const [d, v] of obs) {
    const m = monthOf(d);
    const a = acc.get(m) ?? [0, 0];
    acc.set(m, [a[0] + v, a[1] + 1]);
  }
  return new Map([...acc.entries()].map(([m, [s, n]]) => [m, s / n]));
}

export interface RateInputs {
  /** Primary OECD 3M interbank per currency */
  oecd: Record<Ccy, MonthlySeries>;
  /** IRSTCI01 call-money series per currency (never used for CHF) */
  callMoney: Partial<Record<Ccy, MonthlySeries>>;
  /** Monthly averages of daily proxies used to extend EUR (ECBDFR) and GBP (IUDSOIA) after their last OECD month */
  proxy: Partial<Record<Ccy, MonthlySeries>>;
}

export class Rates {
  private full: Record<string, MonthlySeries> = {};
  readonly source: Record<string, Map<string, "oecd" | "call" | "ext" | "carry">> = {};

  constructor(inp: RateInputs, lastMonth = "2026-12") {
    for (const ccy of Object.keys(inp.oecd) as Ccy[]) {
      const o = inp.oecd[ccy];
      const cm = ccy === "CHF" ? undefined : inp.callMoney[ccy];
      const months = [...o.keys(), ...(cm ? [...cm.keys()] : [])].sort();
      if (!months.length) continue;
      const first = months[0];
      const lastOecd = [...o.keys()].sort().at(-1)!;
      const series: MonthlySeries = new Map();
      const src = new Map<string, "oecd" | "call" | "ext" | "carry">();
      let last = NaN;
      for (let m = first; m <= lastMonth; m = monthAdd(m, 1)) {
        let v: number | undefined;
        let s: "oecd" | "call" | "ext" | "carry" = "carry";
        if (o.has(m)) {
          v = o.get(m);
          s = "oecd";
        } else if (m > lastOecd && inp.proxy[ccy]?.has(m) && inp.proxy[ccy]?.has(lastOecd)) {
          v = o.get(lastOecd)! + (inp.proxy[ccy]!.get(m)! - inp.proxy[ccy]!.get(lastOecd)!);
          s = "ext";
        } else if (cm?.has(m)) {
          v = cm.get(m);
          s = "call";
        }
        if (v === undefined) v = last;
        if (Number.isFinite(v)) {
          series.set(m, v);
          src.set(m, s);
          last = v;
        }
      }
      this.full[ccy] = series;
      this.source[ccy] = src;
    }
  }

  /** Value for month `m` (walking back to the latest available month ≤ m). */
  private at(ccy: string, m: string): number {
    const s = this.full[ccy];
    if (!s) return NaN;
    for (let k = 0; k < 240; k++) {
      const v = s.get(monthAdd(m, -k));
      if (v !== undefined) return v;
    }
    return NaN;
  }

  /** Signal rate on date d: month m − lag (primary lag 2). */
  signal(ccy: string, d: string, lag = 2): number {
    return this.at(ccy, monthAdd(monthOf(d), -lag));
  }

  /** Accrual (swap) rate on date d: month m − 1. */
  accrual(ccy: string, d: string): number {
    return this.at(ccy, monthAdd(monthOf(d), -1));
  }
}

// Aktiesidens tal på engelsk (T, B, M, K), og fladen i et varmekort: jo lysere, jo mere steg den. Fortegnet står altid i feltet.
import { dk, isNum } from "@/lib/format";
import { signed } from "../personal/format";

type N = number | null | undefined;

export const pctDa = (v: N, d = 2) => (isNum(v) ? `${signed(v, d)}%` : "–");
export function capDa(usd: N): string {
  if (!isNum(usd)) return "–";
  if (usd >= 1e12) return `$${dk(usd / 1e12, 2)}T`;
  if (usd >= 1e9) return `$${dk(usd / 1e9, 1)}B`;
  return `$${dk(usd / 1e6)}M`;
}
export function volDa(v: N): string {
  if (!isNum(v)) return "–";
  if (v >= 1e9) return `${dk(v / 1e9, 2)}B`;
  if (v >= 1e6) return `${dk(v / 1e6, 1)}M`;
  if (v >= 1e3) return `${dk(v / 1e3)}K`;
  return dk(Math.round(v));
}

const LOW = 12;
const HIGH = 244;
/** Fladen fra bund (−max) til hvid (+max) og en tekstfarve, der altid kan læses på den */
export function heatTone(v: N, max: number): { background: string; color: string } {
  if (!isNum(v)) return { background: "var(--bg)", color: "var(--dim)" };
  const t = (Math.max(-1, Math.min(1, v / (max || 1))) + 1) / 2;
  const g = Math.round(LOW + (HIGH - LOW) * t);
  // Fra 118 og op har sort tekst den bedste kontrast (mindst 4,5:1 på begge sider)
  return { background: `rgb(${g},${g},${g})`, color: g >= 118 ? "#000" : "#fff" };
}

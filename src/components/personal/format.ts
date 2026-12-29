// Min kant: fælles formatering på engelsk. Fortegnet vælges efter afrunding, så nul aldrig får minus.
import { dk } from "@/lib/format";

export const f = (v: number, d: number) => dk(v, d);
export const pct = (v: number, d = 0) => `${f(v * 100, d)}%`;
export const sgnR = (v: number, d = 2) => {
  const s = f(v, d);
  return `${s.startsWith("−") ? "" : "+"}${s} R`;
};
/** Med plus foran, når det afrundede tal er over nul: "+5", "−0.12", "0" */
export const signed = (v: number, d: number) => {
  const s = f(v, d);
  return s.startsWith("−") || !/[1-9]/.test(s) ? s : `+${s}`;
};
export const usd = (v: number) => dk(Math.round(v)).replace(/^(−?)/, "$1$$");
/** Beløb som i appen (Fmt.money): cent vises, når der er nogen, og nul har intet fortegn */
export const money = (v: number, plus = false) => {
  if (Math.abs(v) < 0.005) return "$0";
  const d = Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2;
  return `${v < 0 ? "−" : plus ? "+" : ""}$${dk(Math.abs(v), d)}`;
};

/** Hvordan der rulles til en sektion: ingen glidning, når brugeren har slået bevægelse fra */
export const glide = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export { axisDays, monthYear } from "../drawing/axis";

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Copenhagen",
  day: "numeric",
  month: "short",
  year: "numeric",
});
// Nogle browsere skriver "Sept"
const date = (iso: string) => dateFmt.format(Date.parse(iso)).replace("Sept", "Sep");
/** "28 Nov 2025 – 9 Feb 2026" i dansk tid. null, når der ingen handler er */
export const period = (from: string | null, to: string | null) =>
  from && to
    ? `${date(from)} – ${date(to)}`
    : null;

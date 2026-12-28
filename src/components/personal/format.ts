// MIN KANT: fælles formatering (punktum som decimaltegn). Fortegnet vælges efter afrunding, så nul aldrig får minus.

export const f = (v: number, d: number) => {
  const s = v.toFixed(d);
  return Number(s) === 0 ? s.replace("-", "") : s;
};
export const pct = (v: number, d = 0) => `${f(v * 100, d)}%`;
export const sgnR = (v: number, d = 2) => {
  const s = f(v, d);
  return `${s.startsWith("-") ? "" : "+"}${s}R`;
};
/** Med plus foran, når det afrundede tal er over nul: "+5", "-0.12", "0" */
export const signed = (v: number, d: number) => {
  const s = f(v, d);
  return Number(s) > 0 ? `+${s}` : s;
};
export const usd = (v: number) => {
  const n = Math.round(v);
  return `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
};
/** Beløb som i appen (Fmt.money): cent vises, når der er nogen, og nul har intet fortegn */
export const money = (v: number, plus = false) => {
  if (Math.abs(v) < 0.005) return "$0";
  const d = Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2;
  const s = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  return `${v < 0 ? "-" : plus ? "+" : ""}$${s}`;
};

const dateFmt = new Intl.DateTimeFormat("da-DK", {
  timeZone: "Europe/Copenhagen",
  day: "numeric",
  month: "short",
  year: "numeric",
});
/** "28. nov. 2025 – 9. feb. 2026" i dansk tid. null, når der ingen handler er */
export const period = (from: string | null, to: string | null) =>
  from && to
    ? `${dateFmt.format(Date.parse(from))} – ${dateFmt.format(Date.parse(to))}`
    : null;

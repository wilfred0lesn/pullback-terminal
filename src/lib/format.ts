// Formatering. Punktum som decimaltegn, så kurser matcher MT5 tegn for tegn.

export const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function px(x: number | null | undefined, digits: number): string {
  return isNum(x) ? x.toFixed(digits) : "–";
}

export function usd(x: number | null | undefined, d = 2): string {
  if (!isNum(x)) return "–";
  const s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${x < 0 ? "-" : ""}$${s}`;
}

export function signedUsd(x: number | null | undefined, d = 2): string {
  if (!isNum(x)) return "–";
  const s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${x < 0 ? "-" : "+"}$${s}`;
}

export function rMult(x: number | null | undefined, d = 2): string {
  return isNum(x) ? `${x >= 0 ? "+" : ""}${x.toFixed(d)}R` : "–";
}

export function signed(x: number | null | undefined, d = 2): string {
  return isNum(x) ? `${x >= 0 ? "+" : ""}${x.toFixed(d)}` : "–";
}

/** En simuleret chance i hele procent. Et endeligt antal stier kan ikke vise en sikker ting, så 99,6 bliver ikke til 100. */
export function chance(p: number): string {
  if (p > 0 && p < 0.005) return "<1%";
  if (p < 1 && p >= 0.995) return ">99%";
  return pct(p * 100);
}

export function pct(x: number | null | undefined, d = 0): string {
  return isNum(x) ? `${x.toFixed(d)}%` : "–";
}

/** Kort tal med kun de nødvendige decimaler (højst 2): 2 → "2", 1.5 → "1.5", 2.25 → "2.25". */
export function short(x: number | null | undefined): string {
  return isNum(x) ? String(Number(x.toFixed(2))) : "–";
}

export function num(x: number | null | undefined, d = 2): string {
  return isNum(x) ? x.toFixed(d) : "–";
}

export function lots(x: number | null | undefined): string {
  return isNum(x) ? x.toFixed(2) : "–";
}

const WD = ["søn", "man", "tir", "ons", "tor", "fre", "lør"];
const MON = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** "2026-11-13" → "fre 13 nov" */
export function day(d: string | null | undefined, withWeekday = true): string {
  if (!d) return "–";
  const [y, m, dd] = d.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  return `${withWeekday ? WD[wd] + " " : ""}${dd} ${MON[m - 1]}`;
}

export function dayYear(d: string | null | undefined): string {
  if (!d) return "–";
  const [y, m, dd] = d.split("-").map(Number);
  return `${dd} ${MON[m - 1]} ${y}`;
}

const clockFmt = new Map<string, Intl.DateTimeFormat>();
/** Klokkeslæt i en tidszone, fx "23:04:10". */
export function clock(ms: number, tz: string, seconds = true): string {
  const key = `${tz}|${seconds}`;
  let f = clockFmt.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
    });
    clockFmt.set(key, f);
  }
  return f.format(new Date(ms));
}

const stampFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Copenhagen",
  hourCycle: "h23",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
/** Dansk tid, fx "13/11 22:14". */
export function stamp(ms: number | null | undefined): string {
  if (!isNum(ms)) return "–";
  return stampFmt.format(new Date(ms)).replace(",", "");
}

/** Nedtælling "03:12:44" eller "2d 03:12". */
export function countdown(ms: number): string {
  if (!(ms > 0)) return "00:00:00";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${p(h)}:${p(m)}` : `${p(h)}:${p(m)}:${p(ss)}`;
}

export function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${Math.round(s / 3600)}t`;
  return `${Math.round(s / 86400)}d`;
}

export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const tone = (x: number | null | undefined) => (!isNum(x) || x === 0 ? "dim" : x > 0 ? "up" : "dn");
/** Kursretning (rav op, is ned). P/L og tilstand bruger `tone`. */
export const move = (x: number | null | undefined) => (!isNum(x) || x === 0 ? "dim" : x > 0 ? "mv-up" : "mv-dn");

/** 10000 → "10k", 12500 → "12.5k" */
export function sizeLabel(n: number): string {
  if (!isNum(n) || n <= 0) return "–";
  return n >= 1000 ? `${Number((n / 1000).toFixed(1))}k` : String(Math.round(n));
}

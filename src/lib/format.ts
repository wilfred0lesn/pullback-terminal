// Formatering på engelsk: punktum som decimaltegn, komma mellem tusinder, rigtigt minus og intet mellemrum før procent (docs/design.md).
// Tekst til andre programmer (ordren til MT5, CSV) bruger ikke disse funktioner: den har almindelig bindestreg som minus.

export const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Et tal med faste decimaler. Fortegnet vælges efter afrunding, så nul aldrig får minus. */
export function dk(x: number, d = 0): string {
  const [int, dec] = Math.abs(x).toFixed(d).split(".");
  const zero = !/[1-9]/.test(int + (dec ?? ""));
  return `${x < 0 && !zero ? "−" : ""}${int.replace(/\B(?=(\d{3})+$)/g, ",")}${dec ? `.${dec}` : ""}`;
}
/** Med fortegn, også plus */
const plus = (x: number, d: number) => {
  const s = dk(x, d);
  return s.startsWith("−") ? s : `+${s}`;
};

/** En kurs. Intet tegn mellem tusinder, så cifrene er de samme som i MT5: 1547.25 */
export function px(x: number | null | undefined, digits: number): string {
  return isNum(x) ? x.toFixed(digits).replace("-", "−") : "–";
}

export function usd(x: number | null | undefined, d = 2): string {
  return isNum(x) ? dk(x, d).replace(/^(−?)/, "$1$$") : "–";
}

export function signedUsd(x: number | null | undefined, d = 2): string {
  return isNum(x) ? plus(x, d).replace(/^([+−])/, "$1$$") : "–";
}

export function rMult(x: number | null | undefined, d = 2): string {
  return isNum(x) ? `${plus(x, d)} R` : "–";
}

export function signed(x: number | null | undefined, d = 2): string {
  return isNum(x) ? plus(x, d) : "–";
}

/** En simuleret chance i hele procent. Et endeligt antal stier kan ikke vise en sikker ting, så 99.6 bliver ikke til 100. */
export function chance(p: number): string {
  if (p > 0 && p < 0.005) return "<1%";
  if (p < 1 && p >= 0.995) return ">99%";
  return pct(p * 100);
}

export function pct(x: number | null | undefined, d = 0): string {
  return isNum(x) ? `${dk(x, d)}%` : "–";
}

/** Kort tal med kun de nødvendige decimaler (højst 2): 2 → "2", 1.5 → "1.5", 2.25 → "2.25". */
export function short(x: number | null | undefined): string {
  return isNum(x) ? dk(x, 2).replace(/\.?0+$/, "") || "0" : "–";
}

export function num(x: number | null | undefined, d = 2): string {
  return isNum(x) ? dk(x, d) : "–";
}

export function lots(x: number | null | undefined): string {
  return isNum(x) ? dk(x, 2) : "–";
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-13" → "Fri 13 Nov" */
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

/** Dansk tid, fx "13 Nov 22:14". */
export function stamp(ms: number | null | undefined): string {
  if (!isNum(ms)) return "–";
  const d = new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Europe/Copenhagen" });
  return `${day(d, false)} ${clock(ms, "Europe/Copenhagen", false)}`;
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
  if (s < 172800) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const tone = (x: number | null | undefined) => (!isNum(x) || x === 0 ? "dim" : x > 0 ? "up" : "dn");
/** Kursretning: op er blæk, ned er grå. Gevinst og tilstand bruger `tone`. */
export const move = (x: number | null | undefined) => (!isNum(x) || x === 0 ? "dim" : x > 0 ? "mv-up" : "mv-dn");

/** 10000 → "10k", 12500 → "12.5k" */
export function sizeLabel(n: number): string {
  if (!isNum(n) || n <= 0) return "–";
  return n >= 1000 ? `${short(n / 1000)}k` : String(Math.round(n));
}

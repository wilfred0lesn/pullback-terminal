// CRYPTO · skattelog: rigtige handler fra offentlige adresser bliver til handelslog, FIFO og årstal.
// Ren logik uden netværk. Reglerne følger skat-regler.md (research, 20-12-2026):
// SPOT (FIFO pr. token, gevinst og tab hver for sig) og FC (perps + USDC/USDT, lagerprincip, ét nettotal).
// Det, der ikke kan prissættes, er null og markeres. Det bliver aldrig gættet eller sat til nul.

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
/** Navne på kendte tokens, slået op på mint-adressen (Jupiter, verificeret 20-12-2026). Ukendte vises med adressen, så et falsk navn ikke kan snyde. */
const KNOWN: Record<string, string> = {
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: "BONK",
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: "WIF",
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: "JUP",
  "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv": "PENGU",
  "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN": "TRUMP",
};
export const isStable = (a: string) => a === "USDC" || a === "USDT";
// "-modpart" er en gemt nøgle for en ukendt modpart; kun visningen er på engelsk
export const symbol = (a: string) => KNOWN[a] ?? (a.length > 30 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a.replace(/-modpart$/, "-counterpart"));

/** Noter gemt på dansk i ældre logge og backupper. Loggen selv ændres ikke; kun visningen er på engelsk. */
const OLD_NOTES: Record<string, string> = {
  "Transaktionen kunne ikke læses. Slå den op selv": "The transaction could not be read. Look it up yourself",
  "Transaktionen mislykkedes, men kostede gebyr": "The transaction failed but still cost a fee",
  "Token ind og et meget lille SOL-beløb ud: køb eller gratis uddeling. Gennemgå selv": "Token in and a very small SOL amount out: a buy or a free airdrop. Review it yourself",
  "Bytte, som walletten ikke selv har underskrevet. Gennemgå selv": "A swap the wallet did not sign itself. Review it yourself",
  "Flere tokens på én gang, fx likviditet. Gennemgå selv": "Several tokens at once, for example liquidity. Review it yourself",
};
const noteText = (n: string | undefined) => (n === undefined ? undefined : (OLD_NOTES[n] ?? n));

// ── Adresser ───────────────────────────────────────────────────────────────
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Antal bytes i en base58-streng, null hvis den ikke er base58 */
export function base58Bytes(s: string): number | null {
  if (!s || s.length > 120) return null;
  let n = BigInt(0);
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * BigInt(58) + BigInt(i);
  }
  const lead = s.length - s.replace(/^1+/, "").length;
  return lead + (n === BigInt(0) ? 0 : Math.ceil(n.toString(16).length / 2));
}
export const isSolAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) && base58Bytes(s) === 32;
export const isEvmAddress = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);

export type Input = { kind: "sol" | "evm"; address: string } | { kind: "secret" } | { kind: "bad" };
/** Kun offentlige adresser slipper igennem. Alt, der kan være en seed phrase eller en nøgle, afvises som hemmeligt. */
export function classifyInput(raw: string): Input {
  const s = raw.trim();
  if (isEvmAddress(s)) return { kind: "evm", address: s.toLowerCase() };
  if (isSolAddress(s)) return { kind: "sol", address: s };
  if (/[\s,;[\]]/.test(s)) return { kind: "secret" };
  if (/^(0x)?[0-9a-fA-F]{64,}$/.test(s) || s.length > 50) return { kind: "secret" };
  return { kind: "bad" };
}

// ── Hændelser ──────────────────────────────────────────────────────────────
export interface Leg {
  a: string;
  q: number;
}
interface Base {
  id: string;
  /** Millisekunder, UTC */
  t: number;
  addr: string;
  /** Transaktionens hash/signatur */
  ref: string;
  /** Rækkefølge inden for samme sekund */
  ord?: number;
}
/** `net`: gebyret er allerede trukket fra det modtagne antal */
export interface Fee extends Leg {
  net?: boolean;
}
export interface Chain extends Base {
  kind: "swap" | "in" | "out" | "fee" | "other";
  src: "sol" | "hl";
  out: Leg[];
  in: Leg[];
  fees: Fee[];
  /** SOL i USD på tidspunktet */
  solUsd?: number;
  note?: string;
}
export interface Perp extends Base {
  kind: "perp";
  coin: string;
  side: 1 | -1;
  sz: number;
  px: number;
  /** Position før handlen, med fortegn */
  start: number;
  /** Realiseret FØR gebyr (kontrolleret mod 161 rigtige fills 20-12-2026) */
  pnl: number;
  fee: number;
  feeA: string;
  dir: string;
  liq?: boolean;
}
export interface Funding extends Base {
  kind: "funding";
  coin: string;
  usd: number;
}
export type Entry = Chain | Perp | Funding;

export interface Scan {
  /** Nyeste signatur i den seneste fulde gennemgang */
  done?: string;
  /** Afbrudt gennemgang, der kan fortsættes */
  top?: string;
  before?: string;
}
export interface TaxState {
  v: 1;
  addrs: { a: string; k: "sol" | "evm" }[];
  entries: Entry[];
  scans: Record<string, Scan>;
  /** [dag, kr. pr. 1 USD], stigende */
  rates: [string, number][];
  /** Kurs ved årsskiftet for åbne perps: "2026:BTC" */
  marks: Record<string, number>;
  /** Adresser, hvor kilden kan have skåret gamle handler væk */
  cut: string[];
  syncedAt: number | null;
}
export const EMPTY: TaxState = { v: 1, addrs: [], entries: [], scans: {}, rates: [], marks: {}, cut: [], syncedAt: null };

export const byTime = (a: Entry, b: Entry) => a.t - b.t || (a.ord ?? 0) - (b.ord ?? 0);
/** Samme id = samme hændelse. Den nyeste udgave vinder, men en SOL-pris, vi allerede har, bevares. */
export function merge(old: Entry[], fresh: Entry[]): Entry[] {
  const m = new Map(old.map((e) => [e.id, e]));
  for (const e of fresh) {
    const was = m.get(e.id);
    m.set(e.id, was && "solUsd" in was && was.solUsd && !("solUsd" in e && e.solUsd) ? ({ ...e, solUsd: was.solUsd } as Entry) : e);
  }
  return [...m.values()].sort(byTime);
}

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const str = (x: unknown): x is string => typeof x === "string" && x.length < 300;
const legs = (x: unknown): x is Leg[] => Array.isArray(x) && x.every((l) => l && str(l.a) && num(l.q) && l.q >= 0);
function isEntry(e: unknown): e is Entry {
  const x = e as Record<string, unknown> | null;
  if (!x || !str(x.id) || !num(x.t) || x.t < 1e12 || x.t > 1e13 || !str(x.ref) || !str(x.addr)) return false;
  if (x.ord !== undefined && !num(x.ord)) return false;
  if (x.kind === "funding") return str(x.coin) && num(x.usd);
  if (x.kind === "perp") return str(x.coin) && (x.side === 1 || x.side === -1) && [x.sz, x.px, x.start, x.pnl, x.fee].every(num) && str(x.feeA) && str(x.dir);
  return (
    ["swap", "in", "out", "fee", "other"].includes(x.kind as string) &&
    (x.src === "sol" || x.src === "hl") &&
    legs(x.out) &&
    legs(x.in) &&
    (x.kind !== "swap" || (x.out.length === 1 && x.in.length === 1)) &&
    Array.isArray(x.fees) &&
    x.fees.every((f) => f && str(f.a) && num(f.q)) &&
    (x.solUsd === undefined || (num(x.solUsd) && x.solUsd > 0)) &&
    (x.note === undefined || str(x.note))
  );
}
/** Læs gemt log eller backup. Ugyldige dele smides væk; null, hvis det slet ikke er en log. */
export function readState(json: string): TaxState | null {
  try {
    const x = JSON.parse(json) as Partial<TaxState> | null;
    if (!x || x.v !== 1 || !Array.isArray(x.addrs) || !Array.isArray(x.entries)) return null;
    const addrs: TaxState["addrs"] = [];
    for (const r of x.addrs) {
      const c = classifyInput(String(r?.a ?? ""));
      if ("address" in c && !addrs.some((y) => y.a === c.address)) addrs.push({ a: c.address, k: c.kind });
    }
    const own = new Set(addrs.map((r) => r.a));
    const scans: TaxState["scans"] = {};
    for (const a of own) {
      const s = x.scans?.[a];
      if (s) scans[a] = Object.fromEntries((["done", "top", "before"] as const).filter((k) => str(s[k])).map((k) => [k, s[k]]));
    }
    return {
      v: 1,
      addrs,
      entries: merge([], x.entries.filter(isEntry).filter((e) => own.has(e.addr))),
      scans,
      rates: (Array.isArray(x.rates) ? x.rates : []).filter((r) => Array.isArray(r) && /^\d{4}-\d\d-\d\d$/.test(String(r[0])) && num(r[1]) && r[1] > 0),
      marks: Object.fromEntries(Object.entries(x.marks ?? {}).filter(([k, p]) => /^\d{4}:/.test(k) && num(p) && p > 0)),
      cut: (Array.isArray(x.cut) ? x.cut : []).filter((a) => own.has(a)),
      syncedAt: num(x.syncedAt) ? x.syncedAt : null,
    };
  } catch {
    return null;
  }
}
export function mergeStates(a: TaxState, b: TaxState): TaxState {
  return {
    ...a,
    addrs: [...a.addrs, ...b.addrs.filter((r) => !a.addrs.some((s) => s.a === r.a))],
    entries: merge(a.entries, b.entries),
    scans: { ...b.scans, ...a.scans },
    rates: mergeRates(a.rates, b.rates),
    marks: { ...b.marks, ...a.marks },
    cut: [...new Set([...a.cut, ...b.cut])],
  };
}

// ── Hyperliquid ────────────────────────────────────────────────────────────
export interface HlFill {
  coin: string;
  px: string;
  sz: string;
  side: string;
  time: number;
  startPosition: string;
  dir: string;
  closedPnl: string;
  hash: string;
  tid: number;
  fee: string;
  feeToken: string;
  liquidation?: { liquidatedUser?: string } | null;
}
export interface HlFunding {
  time: number;
  hash: string;
  delta: { coin: string; usdc: string };
}
export const isHlSpot = (coin: string) => coin.startsWith("@") || coin.includes("/");
const hlAsset = (name: string) => (isStable(name) ? name : `HL:${name}`);

/** `pairs`: spot-navn → [basis, modpart] fra spotMeta. Ukendte par giver en handel uden pris. */
export function fromFill(f: HlFill, addr: string, pairs: Record<string, [string, string]> = {}): Entry | null {
  const [px, sz, fee, pnl, start] = [f.px, f.sz, f.fee, f.closedPnl, f.startPosition].map(Number);
  if (![px, sz, fee, pnl, start, f.time].every(Number.isFinite) || sz <= 0 || typeof f.coin !== "string") return null;
  const buy = f.side === "B";
  const base = { id: `hl:${addr}:${f.time}:${f.coin}:${f.tid}:${f.side}`, t: f.time, addr, ref: String(f.hash ?? "") };
  if (!isHlSpot(f.coin)) {
    const liq = f.liquidation?.liquidatedUser?.toLowerCase() === addr;
    return { ...base, kind: "perp", coin: f.coin, side: buy ? 1 : -1, sz, px, start, pnl, fee, feeA: String(f.feeToken), dir: String(f.dir), ...(liq ? { liq } : {}) };
  }
  const [b, q] = (pairs[f.coin] ?? [f.coin, `${f.coin}-modpart`]).map(hlAsset);
  const feeA = hlAsset(String(f.feeToken));
  const got = buy ? b : q;
  const net = feeA === got;
  const recv = (buy ? sz : sz * px) - (net ? fee : 0);
  return { ...base, kind: "swap", src: "hl", out: [buy ? { a: q, q: sz * px } : { a: b, q: sz }], in: [{ a: got, q: Math.max(0, recv) }], fees: fee ? [{ a: feeA, q: fee, ...(net ? { net } : {}) }] : [] };
}
export function fromFunding(f: HlFunding, addr: string): Funding | null {
  const usd = Number(f.delta?.usdc);
  if (!Number.isFinite(usd) || !Number.isFinite(f.time) || typeof f.delta?.coin !== "string") return null;
  return { id: `hf:${addr}:${f.time}:${f.delta.coin}`, t: f.time, addr, ref: "", kind: "funding", coin: f.delta.coin, usd };
}

// ── Tid og valuta ──────────────────────────────────────────────────────────
const cph = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
/** "2026-12-20 20:15:03" i dansk tid */
export const dkTime = (t: number) => cph.format(t).replace(",", "");
export const dkYear = (t: number) => Number(dkTime(t).slice(0, 4));
/** Første millisekund i året, dansk tid (altid vintertid) */
export const yearStart = (y: number) => Date.UTC(y, 0, 1) - 3600000;

export function mergeRates(a: [string, number][], b: [string, number][]): [string, number][] {
  return [...new Map([...a, ...b])].sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
/** Nationalbankens svar (kr. pr. 100 USD) → [dag, kr. pr. 1 USD] */
export function parseNbRates(json: unknown): [string, number][] {
  const list = (json as { currencyRatesList?: { date?: unknown; rate?: unknown; currency?: { isoCode?: unknown } }[] } | null)?.currencyRatesList;
  if (!Array.isArray(list)) return [];
  const out: [string, number][] = [];
  for (const x of list) {
    const day = typeof x?.date === "string" ? x.date.slice(0, 10) : "";
    if (x?.currency?.isoCode !== "USD" || !/^\d{4}-\d\d-\d\d$/.test(day) || typeof x.rate !== "number" || !(x.rate > 100 && x.rate < 5000)) continue;
    out.push([day, Math.round(x.rate * 1e4) / 1e6]);
  }
  return mergeRates([], out);
}
/** Kursen på dagen, ellers den seneste bankdag før. Mere end 7 dage gammel: null. */
export function rateOn(rates: [string, number][], day: string): { day: string; r: number } | null {
  let lo = 0;
  let hi = rates.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (rates[m][0] <= day) lo = m + 1;
    else hi = m;
  }
  const x = rates[lo - 1];
  return x && Date.parse(day) - Date.parse(x[0]) <= 7 * 86400000 ? { day: x[0], r: x[1] } : null;
}

// ── Rapport ────────────────────────────────────────────────────────────────
export type EventType = "SWAP" | "DEPOSIT" | "WITHDRAW" | "INTERNAL_TRANSFER" | "FEE" | "OTHER" | "PERP_OPEN" | "PERP_CLOSE" | "PERP_LIQUIDATION" | "FUNDING" | "YEAR_END_MARK";
export interface Row {
  id: string;
  t: number;
  year: number;
  type: EventType;
  pool: "SPOT" | "FC" | "SPOT+FC" | "";
  e: Entry | null;
  usd: number | null;
  dkk: number | null;
  fx: { day: string; r: number } | null;
  feeDkk: number | null;
  /** Perps: gennemsnitlig indgangskurs før handlen */
  entry: number | null;
  pnlDkk: number | null;
  coin?: string;
  size?: number;
  mark?: number | null;
  notes: string[];
  review: boolean;
}
export interface Match {
  sell: string;
  buy: string;
  asset: string;
  q: number;
  tBuy: number | null;
  tSell: number;
  cost: number | null;
  proceeds: number | null;
  gain: number | null;
}
export interface YearSum {
  year: number;
  gains: number;
  losses: number;
  /** Delsalg uden kendt købspris eller værdi: antal og den del af salgssummen, der kendes */
  unknown: number;
  unknownProceeds: number;
  stable: number;
  realised: number;
  funding: number;
  perpFees: number;
  openStart: number;
  openEnd: number;
  fc: number;
  netFees: number;
  trades: number;
  review: number;
  /** Året er ikke slut: urealiseret ultimo mangler endnu */
  running: boolean;
}
export interface Report {
  rows: Row[];
  matches: Match[];
  years: number[];
  sum: (y: number) => YearSum;
  /** Perps åbne ved et afsluttet årsskifte, hvor kursen mangler */
  needMarks: { year: number; coin: string }[];
}

interface Lot {
  id: string;
  t: number | null;
  q: number;
  /** Kr. for hele resten af partiet; null = ukendt */
  cost: number | null;
}
const blank = (year: number, now: number): YearSum => ({ year, gains: 0, losses: 0, unknown: 0, unknownProceeds: 0, stable: 0, realised: 0, funding: 0, perpFees: 0, openStart: 0, openEnd: 0, fc: 0, netFees: 0, trades: 0, review: 0, running: dkYear(now) <= year });

export function buildReport(s: Pick<TaxState, "entries" | "rates" | "marks">, now: number): Report {
  const entries = [...s.entries].sort(byTime);
  const rows: Row[] = [];
  const matches: Match[] = [];
  const sums = new Map<number, YearSum>();
  const sumOf = (y: number) => {
    let x = sums.get(y);
    if (!x) sums.set(y, (x = blank(y, now)));
    return x;
  };
  const lots = new Map<string, Lot[]>();
  const pos = new Map<string, { coin: string; q: number; entry: number | null }>();
  /** Tokens, der har forladt de kendte wallets: FIFO-rækkefølgen kan være en anden */
  const left = new Set<string>();
  const needMarks: Report["needMarks"] = [];
  const carried = new Set<number>();

  // Samme transaktion set fra to af egne adresser er en intern overførsel, ikke ud + ind med ukendt pris
  const moved = new Map<string, { in: number; out: number }>();
  const moveKey = (ref: string, a: string) => `${ref}|${a}`;
  for (const e of entries) {
    if (e.kind !== "in" && e.kind !== "out") continue;
    for (const l of e[e.kind]) {
      const m = moved.get(moveKey(e.ref, l.a)) ?? { in: 0, out: 0 };
      m[e.kind] += l.q;
      moved.set(moveKey(e.ref, l.a), m);
    }
  }
  const internal = (e: Chain) => {
    const side = e.kind === "in" ? e.in : e.out;
    return (
      side.length > 0 &&
      side.every((l) => {
        const m = moved.get(moveKey(e.ref, l.a));
        return m && m.in > 0 && m.out > 0 && Math.abs(m.in - m.out) <= 1e-9 * m.out;
      })
    );
  };

  const flag = (row: Row, note: string) => {
    row.review = true;
    if (!row.notes.includes(note)) row.notes.push(note);
  };
  const add = (a: string, lot: Lot) => {
    const l = lots.get(a);
    if (l) l.push(lot);
    else lots.set(a, [lot]);
  };
  /** Tag `q` fra de ældste partier. Rækker de ikke, er resten købt, før loggen begynder (ukendt købspris). */
  const take = (a: string, q: number): Lot[] => {
    const l = lots.get(a) ?? [];
    const got: Lot[] = [];
    const eps = q * 1e-9;
    let rest = q;
    while (rest > eps && l.length) {
      const x = l[0];
      if (x.q <= rest + eps) {
        got.push(x);
        l.shift();
        rest -= x.q;
      } else {
        const cost = x.cost === null ? null : (x.cost * rest) / x.q;
        got.push({ ...x, q: rest, cost });
        x.q -= rest;
        if (x.cost !== null) x.cost -= cost!;
        rest = 0;
      }
    }
    if (rest > eps) got.push({ id: "", t: null, q: rest, cost: null });
    return got;
  };
  /** Afståelse. Stablecoins går i FC-puljen (netto), resten i SPOT med gevinst og tab hver for sig pr. delmatch. */
  const dispose = (row: Row, a: string, q: number, proceeds: number | null) => {
    const y = sumOf(row.year);
    let total: number | null = 0;
    for (const p of take(a, q)) {
      const part = proceeds === null ? null : (proceeds * p.q) / q;
      const gain = part === null || p.cost === null ? null : part - p.cost;
      total = total === null || gain === null ? null : total + gain;
      if (gain === null) {
        y.unknown++;
        y.unknownProceeds += part ?? 0;
        flag(row, p.cost === null ? `Cost price (købspris) is missing for ${symbol(a)}` : "Value in DKK is missing");
      } else if (isStable(a)) y.stable += gain;
      else if (gain > 0) y.gains += gain;
      else y.losses -= gain;
      if (!isStable(a)) matches.push({ sell: row.id, buy: p.id, asset: a, q: p.q, tBuy: p.t, tSell: row.t, cost: p.cost, proceeds: part, gain });
    }
    if (left.has(a) && !isStable(a)) flag(row, `${symbol(a)} has earlier been sent out of the wallet. If it went to your own wallet, the FIFO order may be different`);
    return total;
  };

  /** Årsskifte: FC-puljen gøres op til værdien 31/12, som også er næste års startværdi */
  const closeYear = (y: number) => {
    const t = yearStart(y + 1) - 1000;
    const fx = rateOn(s.rates, `${y}-12-31`);
    const mk = (id: string): Row => ({ id, t, year: y, type: "YEAR_END_MARK", pool: "FC", e: null, usd: null, dkk: null, fx, feeDkk: null, entry: null, pnlDkk: null, notes: [], review: false });
    for (const [a, l] of lots) {
      if (!isStable(a) || !l.length) continue;
      const q = l.reduce((n, x) => n + x.q, 0);
      const row = mk(`mark:${y}:${a}`);
      row.coin = a;
      row.size = q;
      row.usd = q;
      row.dkk = fx ? q * fx.r : null;
      const known = l.every((x) => x.cost !== null);
      row.pnlDkk = row.dkk !== null && known ? row.dkk - l.reduce((n, x) => n + x.cost!, 0) : null;
      if (row.pnlDkk === null) flag(row, "The holdings cannot be valued at 31 Dec");
      else sumOf(y).stable += row.pnlDkk;
      lots.set(a, [{ id: row.id, t, q, cost: row.dkk }]);
      rows.push(row);
    }
    for (const [k, p] of pos) {
      const mark = s.marks[`${y}:${p.coin}`] ?? null;
      if (mark === null && !needMarks.some((n) => n.year === y && n.coin === p.coin)) needMarks.push({ year: y, coin: p.coin });
      const row = mk(`mark:${y}:${k}`);
      Object.assign(row, { coin: p.coin, size: p.q, entry: p.entry, mark });
      row.usd = mark === null || p.entry === null ? null : p.q * (mark - p.entry);
      row.pnlDkk = row.usd !== null && fx ? row.usd * fx.r : null;
      if (row.pnlDkk === null) {
        flag(row, "An open position at year end cannot be valued");
        carried.add(y + 1);
      } else {
        sumOf(y).openEnd += row.pnlDkk;
        sumOf(y + 1).openStart += row.pnlDkk;
      }
      rows.push(row);
    }
  };

  let year = entries.length ? dkYear(entries[0].t) : dkYear(now);
  const first = year;
  const upTo = (y: number) => {
    for (; year < y; year++) closeYear(year);
  };

  for (const e of entries) {
    const at = dkTime(e.t);
    const y = Number(at.slice(0, 4));
    upTo(y);
    const ys = sumOf(y);
    const fx = rateOn(s.rates, at.slice(0, 10));
    const row: Row = { id: e.id, t: e.t, year: y, type: "OTHER", pool: "", e, usd: null, dkk: null, fx, feeDkk: null, entry: null, pnlDkk: null, notes: [], review: false };
    rows.push(row);
    const toDkk = (usd: number | null) => (usd === null || !fx ? null : usd * fx.r);
    if (!fx) flag(row, "Exchange rate is missing");

    if (e.kind === "funding") {
      Object.assign(row, { type: "FUNDING", pool: "FC", usd: e.usd, dkk: toDkk(e.usd), pnlDkk: toDkk(e.usd) });
      ys.funding += row.pnlDkk ?? 0;
      continue;
    }
    if (e.kind === "perp") {
      const k = `${e.addr}:${e.coin}`;
      const was = pos.get(k) ?? { coin: e.coin, q: 0, entry: null };
      const same = Math.abs(was.q - e.start) <= 1e-6 * Math.max(Math.abs(e.start), e.sz);
      const entry = same ? was.entry : null;
      const d = e.side * e.sz;
      const q = e.start + d;
      const grows = e.start === 0 || Math.sign(e.start) === Math.sign(d);
      row.type = e.liq ? "PERP_LIQUIDATION" : grows ? "PERP_OPEN" : "PERP_CLOSE";
      row.pool = "FC";
      row.entry = grows && e.start === 0 ? null : entry;
      row.usd = e.sz * e.px;
      row.dkk = toDkk(row.usd);
      const stable = isStable(e.feeA);
      row.feeDkk = stable ? toDkk(e.fee) : null;
      row.pnlDkk = stable ? toDkk(e.pnl) : null;
      if (!stable) flag(row, `Settled in ${e.feeA}, which has no price`);
      if (!same) flag(row, "The position began before the log does");
      if (Math.abs(q) <= 1e-9 * e.sz) pos.delete(k);
      else {
        const flips = !grows && Math.sign(q) === Math.sign(d);
        const next = e.start === 0 || flips ? e.px : !grows ? entry : entry === null ? null : (entry * Math.abs(e.start) + e.px * e.sz) / Math.abs(q);
        pos.set(k, { coin: e.coin, q, entry: next });
      }
      ys.trades++;
      ys.realised += row.pnlDkk ?? 0;
      ys.perpFees += row.feeDkk ?? 0;
      continue;
    }

    const usdOf = (l: Leg): number | null => (isStable(l.a) ? l.q : l.a === "SOL" && e.solUsd ? l.q * e.solUsd : null);
    // Gebyrer. SOL brugt på gebyr tages ud af beholdningen uden at blive gjort op som salg (uafklaret hos SKAT).
    for (const f of e.fees) {
      if (f.net) continue;
      const v = toDkk(usdOf(f));
      if (v !== null) row.feeDkk = (row.feeDkk ?? 0) + v;
      else flag(row, "The fee's value in DKK is missing");
    }
    const payFees = () => {
      for (const f of e.fees) if (!f.net && f.q > 0) take(f.a, f.q);
    };
    ys.netFees += row.feeDkk ?? 0;

    if (e.kind === "swap") {
      const [o, i] = [e.out[0], e.in[0]];
      row.type = "SWAP";
      row.pool = isStable(o.a) && isStable(i.a) ? "FC" : isStable(o.a) || isStable(i.a) ? "SPOT+FC" : "SPOT";
      // Samme værdi på begge sider: stablecoin-siden først, derefter SOL
      row.usd = isStable(o.a) ? o.q : isStable(i.a) ? i.q : (usdOf(o) ?? usdOf(i));
      row.dkk = toDkk(row.usd);
      if (row.usd === null) flag(row, "The value of the swap is missing");
      const fee = row.feeDkk ?? 0;
      // Gebyret tæller én gang: på salget, hvis der sælges en token, ellers på købet
      const onSale = !isStable(o.a);
      row.pnlDkk = dispose(row, o.a, o.q, row.dkk === null ? null : row.dkk - (onSale ? fee : 0));
      add(i.a, { id: e.id, t: e.t, q: i.q, cost: row.dkk === null ? null : row.dkk + (onSale ? 0 : fee) });
      payFees();
      ys.trades++;
    } else if ((e.kind === "in" || e.kind === "out") && internal(e)) {
      row.type = "INTERNAL_TRANSFER";
      row.notes.push("Between your own wallets");
      payFees();
    } else if (e.kind === "fee") {
      row.type = "FEE";
      row.notes.push(noteText(e.note) ?? "Network fee only");
      payFees();
    } else {
      row.type = e.kind === "in" ? "DEPOSIT" : e.kind === "out" ? "WITHDRAW" : "OTHER";
      const all = [...e.out, ...e.in];
      if (all.length && all.every((l) => isStable(l.a))) row.pool = "FC";
      if (all.length === 1) row.dkk = toDkk((row.usd = usdOf(all[0])));
      for (const l of e.out) {
        if (isStable(l.a)) row.pnlDkk = dispose(row, l.a, l.q, toDkk(l.q));
        else {
          take(l.a, l.q);
          left.add(l.a);
        }
      }
      for (const l of e.in) add(l.a, { id: e.id, t: e.t, q: l.q, cost: isStable(l.a) ? toDkk(l.q) : null });
      payFees();
      if (e.kind === "in") flag(row, e.in.every((l) => isStable(l.a)) ? "Transfer in. Set to the value on the day" : "Transfer in. The cost price (købspris) is not known: find it yourself");
      else if (e.kind === "out") flag(row, "Transfer out. If it was a payment or a gift, it is a sale");
      else flag(row, noteText(e.note) ?? "Could not be interpreted. Review it yourself");
    }
  }
  upTo(dkYear(now));

  for (const r of rows) if (r.review) sumOf(r.year).review++;
  for (const y of carried) sumOf(y).review++;
  const years: number[] = [];
  for (let y = dkYear(now); y >= first; y--) years.push(y);
  return {
    rows,
    matches,
    years,
    needMarks,
    sum: (y) => {
      const x = sums.get(y) ?? blank(y, now);
      return { ...x, fc: x.stable + x.realised + x.funding - x.perpFees + x.openEnd - x.openStart };
    },
  };
}

// ── CSV (dansk Excel) ──────────────────────────────────────────────────────
type CsvValue = string | number | boolean | null | undefined;
const plain = (x: number, d: number) => {
  const s = x.toFixed(d);
  const t = d ? s.replace(/\.?0+$/, "") : s;
  return (t === "-0" ? "0" : t).replace(".", ",");
};
/** Tal får komma. Tekst, som Excel kan læse som en formel, får en apostrof foran. */
export function csvCell(v: CsvValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? plain(v, 10) : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = /^\s*[=+\-@|\t\r\n]/.test(v) ? `'${v}` : v;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: CsvValue[][]) => `\uFEFF${rows.map((r) => r.map(csvCell).join(";")).join("\r\n")}\r\n`;
const kr = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100 + 0);
export const DRAFT = "Calculated draft. The choice between box 346 and 434 (rubrik 346 and 434) must be confirmed with the Danish Tax Agency (Skattestyrelsen).";

const LOG_HEAD = "event_id,timestamp_utc,timestamp_dk,income_year,venue,wallet_address,tx_hash,fill_id,event_type,pool,asset_out,mint_out,qty_out,asset_in,mint_in,qty_in,price_usd,valuation_asset,value_usd,fx_usd_dkk,fx_date,value_dkk,fee_asset,fee_qty,fee_dkk,perp_market,perp_side,perp_size,leverage,perp_entry_price,perp_exit_price,closed_pnl_usdc,funding_usdc,pnl_dkk,source,note,needs_review".split(",");

export function logCsv(r: Report, year: number): string {
  const join = <T,>(l: T[], f: (x: T) => string) => l.map(f).join(" + ");
  /** Flere ben i samme hændelse står som tekst; ét ben er et rigtigt tal */
  const qty = (l: Leg[]): CsvValue => (l.length === 1 ? l[0].q : join(l, (x) => plain(x.q, 10)));
  const mint = (l: Leg[]) => join(l, (x) => (x.a === "USDC" ? USDC : x.a === "USDT" ? USDT : x.a.length > 30 ? x.a : ""));
  const out = r.rows
    .filter((x) => x.year === year)
    .map((x): CsvValue[] => {
      const e = x.e;
      const chain = e && e.kind !== "perp" && e.kind !== "funding" ? e : null;
      const perp = e?.kind === "perp" ? e : null;
      const sol = chain?.src === "sol";
      const closes = perp && x.type !== "PERP_OPEN";
      const coinLeg = chain?.kind === "swap" ? (isStable(chain.out[0].a) ? chain.in[0] : chain.out[0]) : null;
      const val = perp ? "USDC" : chain?.kind === "swap" && x.usd !== null ? ([...chain.out, ...chain.in].find((l) => isStable(l.a))?.a ?? "SOL") : null;
      const markPerp = x.type === "YEAR_END_MARK" && x.mark !== undefined;
      const size = perp ? perp.sz : x.size !== undefined ? Math.abs(x.size) : null;
      // Faste værdier i filen, som i tidligere hentede logge. De oversættes ikke
      const side = perp ? (perp.side > 0 ? "KØB" : "SALG") : markPerp ? (x.size! > 0 ? "LONG" : "SHORT") : null;
      return [
        x.id, new Date(x.t).toISOString(), dkTime(x.t), x.year,
        sol ? "Solana" : e || markPerp ? "Hyperliquid" : "", e?.addr, e?.ref || null, e && !sol ? e.id : null, x.type, x.pool,
        chain && join(chain.out, (l) => symbol(l.a)), chain && mint(chain.out), chain?.out.length ? qty(chain.out) : null,
        chain && join(chain.in, (l) => symbol(l.a)), chain && mint(chain.in), chain?.in.length ? qty(chain.in) : null,
        coinLeg ? (x.usd === null || !coinLeg.q ? null : x.usd / coinLeg.q) : (perp?.px ?? x.mark), val, x.usd, x.fx?.r, x.fx?.day, kr(x.dkk),
        chain ? (chain.fees.length ? join(chain.fees, (f) => symbol(f.a)) : null) : perp?.feeA, chain ? (chain.fees.length ? qty(chain.fees) : null) : perp?.fee, kr(x.feeDkk),
        perp?.coin ?? (e?.kind === "funding" ? e.coin : x.coin && symbol(x.coin)), side, size, null, x.entry, closes ? perp.px : null, perp?.pnl, e?.kind === "funding" ? e.usd : null, kr(x.pnlDkk),
        sol ? "Solana RPC; SOL price Coinbase; exchange rate Nationalbanken" : x.type === "YEAR_END_MARK" ? "Calculated; exchange rate Nationalbanken" : "Hyperliquid API; exchange rate Nationalbanken",
        x.notes.join(". "), x.review,
      ];
    });
  return toCsv([LOG_HEAD, ...out, LOG_HEAD.map((h) => (h === "note" ? DRAFT : null))]);
}

/** Én række pr. FIFO-delmatch i SPOT. Ukendt købspris står tom (SKAT kan sætte den til 0) og skal gennemgås. */
export function fifoCsv(r: Report, year: number): string {
  const head = "disposal_event_id,acquisition_event_id,asset,mint,qty,acquired_at,disposed_at,cost_dkk,proceeds_dkk,gain_dkk,loss_dkk,needs_review".split(",");
  const review = new Set(r.rows.filter((x) => x.review).map((x) => x.id));
  const rows = r.matches
    .filter((m) => dkYear(m.tSell) === year)
    .map((m): CsvValue[] => [
      m.sell, m.buy || null, symbol(m.asset), m.asset.length > 30 ? m.asset : "", m.q, m.tBuy === null ? null : dkTime(m.tBuy), dkTime(m.tSell), kr(m.cost), kr(m.proceeds),
      m.gain === null ? null : kr(Math.max(0, m.gain)), m.gain === null ? null : kr(Math.max(0, -m.gain)), m.gain === null || review.has(m.sell),
    ]);
  return toCsv([head, ...rows, head.map((h, i) => (i === 0 ? DRAFT : null))]);
}

/** Årsopgørelsen som felt;beløb;forklaring, så den kan læses direkte i Excel. Nøglerne er på dansk og må ikke ændres: gamle og nye filer skal passe sammen række for række. */
export function yearCsv(r: Report, year: number, now: number, cut = false): string {
  const s = r.sum(year);
  const warn = [s.unknown > 0 && `${s.unknown} ${s.unknown === 1 ? "sale has" : "sales have"} no cost price or value and ${s.unknown === 1 ? "is" : "are"} NOT included in box 20/58 (rubrik 20/58)`, s.running && "The year is not over, so open perps are not valued yet", cut && "The source may be missing older trades"].filter(Boolean).join(". ");
  return toCsv([
    ["felt", "beloeb_dkk", "forklaring"],
    ["income_year", year, DRAFT],
    ["status", s.review || warn ? "NEEDS REVIEW" : "Draft", warn || "Basis for the tax return, not tax advice"],
    ["rubrik_20_spot_gevinst", Math.round(s.gains), "Sum of all gains on tokens (gevinst). May not be offset against the losses"],
    ["rubrik_58_spot_tab", Math.round(s.losses), "Sum of all losses on tokens (tab), as a positive number"],
    ["salg_uden_koebspris_antal", s.unknown, "Partial sales where the cost price or value is missing. Without documentation the cost price (købspris) can be set to 0"],
    ["salg_uden_koebspris_salgssum", kr(s.unknownProceeds), "The part of the sales proceeds (salgssum) that is known"],
    ["fc_stable_netto", kr(s.stable), "USDC and USDT, marked to market (lagerprincippet)"],
    ["fc_perp_realiseret", kr(s.realised), "Closed perps, before fees"],
    ["fc_perp_funding", kr(s.funding), "Funding received minus paid"],
    ["fc_perp_fees", kr(s.perpFees), "Trading fees on perps. Deducted"],
    ["fc_perp_urealiseret_primo", kr(s.openStart), "Open perps at the start of the year. Deducted"],
    ["fc_perp_urealiseret_ultimo", s.running ? null : kr(s.openEnd), "Open perps at the end of the year"],
    ["fc_andre_kontrakter_manuel", null, "Fill in yourself: other financial contracts (finansielle kontrakter), for example CFDs"],
    ["fc_netto", kr(s.fc), "Perps and stablecoins together, before losses from earlier years"],
    ["fc_tidligere_nettogevinster_rest_manuel", null, "Fill in yourself: what is left of net gains from earlier years"],
    ["fc_tab_primo_manuel", null, "Fill in yourself: losses from earlier years"],
    ["rubrik_346_eller_434", s.fc >= 0 ? Math.round(s.fc) : null, s.fc >= 0 ? "Only if you have no losses from earlier years or other contracts. The amount may only be entered in one place" : "Loss: depends on gains in earlier years. Fill in yourself"],
    ["rubrik_85_tab_ultimo", null, "Fill in yourself: losses to carry forward (tab til fremførsel)"],
    ["netvaerksgebyrer_spot", kr(s.netFees), "For information. Already included in cost prices and sales proceeds"],
    ["antal_needs_review", s.review, "Rows in the trade log you need to look at yourself"],
    ["beregnet_at", dkTime(now), "Copenhagen time"],
  ]);
}

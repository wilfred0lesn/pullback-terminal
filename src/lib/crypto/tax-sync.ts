// CRYPTO · skattelog, hentning i browseren. Hyperliquid kaldes direkte (åbent API med CORS);
// Solana, kurser og SOL-priser går gennem egne ruter under /api/crypto. Hver runde flettes ind efter id,
// så gamle handler bliver i loggen, også når kilden ikke længere viser dem.
import { buildReport, dkTime, fromFill, fromFunding, isHlSpot, merge, mergeRates, yearStart, type Chain, type Entry, type HlFill, type HlFunding, type TaxState } from "./tax";

const HL = "https://api.hyperliquid.xyz/info";
/** Hyperliquid viser kun de seneste 10.000 fills (docs, dec 2026) */
export const HL_FILL_CAP = 10000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SyncHooks {
  /** Kort status til skærmen */
  step: (text: string) => void;
  /** Gem undervejs, så et afbrudt forløb ikke taber det hentede */
  save: (s: TaxState) => void;
  signal?: AbortSignal;
  now?: () => number;
}

async function hl<T>(body: object, signal?: AbortSignal): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(HL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (r.ok) return (await r.json()) as T;
    if (r.status !== 429 || i >= 3) throw new Error(`Hyperliquid answered ${r.status}`);
    await wait(5000 * (i + 1));
  }
}
async function own<T>(path: string, signal?: AbortSignal): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(path, { signal, cache: "no-store" });
    const j = (await r.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
    if (r.ok && j?.ok) return j;
    if (r.status === 429 && i < 3) {
      await wait(1000 * Math.min(60, Number(r.headers.get("Retry-After")) || 20));
      continue;
    }
    throw new Error(j?.error ?? `The server answered ${r.status}`);
  }
}

/** Alle fills og al funding for én EVM-adresse fra seneste kendte tidspunkt og frem */
async function syncHl(s: TaxState, addr: string, h: SyncHooks): Promise<TaxState> {
  const mine = s.entries.filter((e) => e.addr === addr);
  const last = (k: Entry["kind"] | "spot") => Math.max(0, ...mine.filter((e) => (k === "spot" ? e.kind === "swap" : e.kind === k)).map((e) => e.t));
  const fromScratch = !mine.some((e) => e.kind !== "funding");
  let start = Math.max(last("perp"), last("spot"));
  const fresh: Entry[] = [];
  const seen = new Set<string>();
  let pairs: Record<string, [string, string]> | null = null;
  let total = 0;
  for (let page = 0; page < 20; page++) {
    h.step(`Hyperliquid: loading trades (${fresh.length})`);
    const fills = await hl<HlFill[]>({ type: "userFillsByTime", user: addr, startTime: start, aggregateByTime: false }, h.signal);
    if (!Array.isArray(fills) || !fills.length) break;
    total += fills.length;
    if (!pairs && fills.some((f) => isHlSpot(f.coin))) {
      const meta = await hl<{ tokens: { name: string; index: number }[]; universe: { name: string; tokens: [number, number] }[] }>({ type: "spotMeta" }, h.signal);
      const name = new Map(meta.tokens.map((t) => [t.index, t.name]));
      pairs = Object.fromEntries(meta.universe.flatMap((u) => (name.has(u.tokens[0]) && name.has(u.tokens[1]) ? [[u.name, [name.get(u.tokens[0])!, name.get(u.tokens[1])!]]] : [])));
    }
    const before = fresh.length;
    for (const f of fills) {
      const e = fromFill(f, addr, pairs ?? {});
      if (e && !seen.has(e.id)) {
        seen.add(e.id);
        fresh.push(e);
      }
    }
    const end = Math.max(...fills.map((f) => f.time));
    if (fills.length < 2000 || fresh.length === before) break;
    start = end;
    await wait(300);
  }
  // Startede vi fra begyndelsen og fik loftet fuldt, kan de ældste mangle
  const cut = fromScratch && total >= HL_FILL_CAP;
  let fstart = last("funding") + 1;
  for (let page = 0; page < 200; page++) {
    h.step(`Hyperliquid: loading funding (${page * 500})`);
    const rows = await hl<HlFunding[]>({ type: "userFunding", user: addr, startTime: fstart }, h.signal);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) {
      const e = fromFunding(r, addr);
      if (e) fresh.push(e);
    }
    if (rows.length < 500) break;
    fstart = Math.max(...rows.map((r) => r.time));
    await wait(300);
  }
  return { ...s, entries: merge(s.entries, fresh), cut: cut && !s.cut.includes(addr) ? [...s.cut, addr] : s.cut };
}

/** Solana: fortsæt en afbrudt gennemgang, ellers hent det nye siden sidst */
async function syncSol(s: TaxState, addr: string, h: SyncHooks): Promise<TaxState> {
  let scan = { ...(s.scans[addr] ?? {}) };
  let state = s;
  let n = 0;
  for (let page = 0; page < 200; page++) {
    const q = new URLSearchParams({ address: addr });
    if (scan.before) q.set("before", scan.before);
    if (scan.done) q.set("until", scan.done);
    h.step(`Solana: reading transactions (${n})`);
    const r = await own<{ entries: Chain[]; top: string | null; next: string | null }>(`/api/crypto/solana?${q}`, h.signal);
    n += r.entries.length;
    if (!scan.top && r.top) scan.top = r.top;
    scan = r.next ? { ...scan, before: r.next } : { done: scan.top ?? scan.done };
    state = { ...state, entries: merge(state.entries, r.entries), scans: { ...state.scans, [addr]: scan } };
    h.save(state);
    if (!r.next) break;
  }
  return state;
}

/** SOL-pris på hver Solana-hændelse, der mangler den. Pris = lukkekursen for de 5 minutter, handlen faldt i. */
async function solPrices(s: TaxState, h: SyncHooks): Promise<TaxState> {
  const need = s.entries.filter((e): e is Chain => e.kind !== "perp" && e.kind !== "funding" && e.src === "sol" && !e.solUsd);
  const days = [...new Set(need.map((e) => new Date(e.t).toISOString().slice(0, 10)))].sort();
  const got = new Map<string, number>();
  for (let i = 0; i < days.length && i < 400; i += 4) {
    h.step(`SOL prices: ${Math.min(days.length, i + 4)} of ${days.length} days`);
    const r = await own<{ prices: Record<string, [number, number][]> }>(`/api/crypto/sol-price?days=${days.slice(i, i + 4).join(",")}`, h.signal);
    for (const e of need) {
      const list = r.prices[new Date(e.t).toISOString().slice(0, 10)];
      if (!list) continue;
      const sec = e.t / 1000;
      let best: [number, number] | null = null;
      for (const c of list) if (c[0] <= sec && sec - c[0] < 900) best = c;
      if (best) got.set(e.id, best[1]);
    }
  }
  return { ...s, entries: s.entries.map((e) => (got.has(e.id) ? ({ ...e, solUsd: got.get(e.id) } as Entry) : e)) };
}

/** Kurs ved årsskiftet for perps, der stod åbne 31/12: dagens lukkekurs (UTC) på Hyperliquid */
async function yearMarks(s: TaxState, now: number, h: SyncHooks): Promise<TaxState> {
  const marks = { ...s.marks };
  for (const { year, coin } of buildReport(s, now).needMarks) {
    const t = yearStart(year + 1) - 1;
    h.step(`Price on 31 Dec ${year}: ${coin}`);
    const c = await hl<{ t: number; c: string }[]>({ type: "candleSnapshot", req: { coin, interval: "1d", startTime: Date.UTC(year, 11, 31), endTime: Date.UTC(year, 11, 31) + 1 } }, h.signal).catch(() => []);
    const px = Number(c.find((x) => x.t <= t)?.c);
    if (px > 0) marks[`${year}:${coin}`] = px;
  }
  return { ...s, marks };
}

/** Hele runden. Kaster ved fejl; det, der nåede at blive hentet, er allerede gemt via `save`. */
export async function syncAll(start: TaxState, h: SyncHooks): Promise<TaxState> {
  const now = h.now ?? Date.now;
  let s = start;
  for (const { a, k } of s.addrs) {
    s = k === "evm" ? await syncHl(s, a, h) : await syncSol(s, a, h);
    h.save(s);
  }
  h.step("Exchange rates from the Danish central bank");
  const r = await own<{ rates: [string, number][] }>("/api/crypto/rates", h.signal);
  s = { ...s, rates: mergeRates(s.rates, r.rates.filter(([d]) => d >= "2015-01-01")) };
  s = await solPrices(s, h);
  s = await yearMarks(s, now(), h);
  s = { ...s, syncedAt: now() };
  h.save(s);
  h.step(`Done ${dkTime(now()).slice(11, 16)}`);
  return s;
}

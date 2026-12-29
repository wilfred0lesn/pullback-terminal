// Dagslys og kurser fra Coinbase Exchange, samme kilde som den låste test. Offentlige adresser uden nøgle.
import { closesFilled, type Candle } from "./market";
import { closedDay, CORE, DAY, dayKey, type Core, type PerCoin } from "./trend-paper";

const API = "https://api.exchange.coinbase.com/products";
const PAGES = 4;
export type GetJson = (url: string) => Promise<unknown>;

/** Coinbases rækker [tid, lav, høj, åbning, luk, omsætning], nyeste først. Den åbne dag tages ikke med. */
export function closesFrom(rows: unknown[], now: number): number[] {
  const today = Math.floor(now / DAY) * DAY;
  const seen = new Map<number, Candle>();
  for (const r of rows as number[][]) {
    const t = Number(r?.[0]) * 1000;
    const [l, h, , c] = r.slice(1).map(Number);
    if (!(t > 0) || !(l > 0) || !(c >= l) || !(c <= h)) continue;
    if (t < today) seen.set(t, { t, h, l, c });
  }
  const list = [...seen.values()].sort((a, b) => a.t - b.t);
  const last = list.at(-1);
  if (!last || dayKey(last.t) !== closedDay(now)) throw new Error("yesterday's candle is not ready yet");
  if (list.length < 400) throw new Error(`too little history: ${list.length} days`);
  return closesFilled(list, DAY, now);
}

export function priceFrom(json: unknown, close: number, now: number): number {
  const x = (json ?? {}) as { bid?: string; ask?: string; time?: string };
  const [bid, ask] = [Number(x.bid), Number(x.ask)];
  if (!(bid > 0) || !(ask >= bid) || (ask - bid) / bid > 0.01) throw new Error("invalid price");
  if (!(Math.abs(now - Date.parse(x.time ?? "")) < 10 * 60000)) throw new Error("the price is too old");
  const mid = (bid + ask) / 2;
  if (Math.abs(mid / close - 1) > 0.4) throw new Error("the price is more than 40% from yesterday's close");
  return mid;
}

export async function loadMarket(get: GetJson, now: number): Promise<{ closes: Record<Core, number[]>; px: PerCoin }> {
  const end = Math.floor(now / DAY) * DAY - DAY;
  const closes = {} as Record<Core, number[]>;
  const px = {} as PerCoin;
  // Én mønt ad gangen, så vi holder os langt under grænsen for kald
  for (const c of CORE) {
    const rows: unknown[] = [];
    for (let i = 0; i < PAGES; i++) {
      const to = end - i * 300 * DAY;
      const r = await get(`${API}/${c}-USD/candles?granularity=86400&start=${new Date(to - 299 * DAY).toISOString()}&end=${new Date(to).toISOString()}`);
      if (!Array.isArray(r)) throw new Error("unknown response");
      rows.push(...r);
    }
    closes[c] = closesFrom(rows, now);
  }
  for (const c of CORE) px[c] = priceFrom(await get(`${API}/${c}-USD/ticker`), closes[c].at(-1)!, now);
  return { closes, px };
}

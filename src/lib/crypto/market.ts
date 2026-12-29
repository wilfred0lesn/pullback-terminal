// CRYPTO · markedet: ordrebøger, lys og møntliste. Ren logik uden netværk.
export interface Coin {
  sym: string;
  /** Navn i Krakens REST-adresse */
  rest: string;
  kind: "major" | "meme";
  /** Jupiters gebyr pr. side, hvis handlen gik gennem Phantom, i andel (docs, dec 2026) */
  fee: number;
}
const MAJOR = 0.001;
export const COINS: Coin[] = [
  { sym: "BTC", rest: "XBTUSD", kind: "major", fee: MAJOR },
  { sym: "ETH", rest: "ETHUSD", kind: "major", fee: MAJOR },
  { sym: "SOL", rest: "SOLUSD", kind: "major", fee: 0.0002 },
  { sym: "XRP", rest: "XRPUSD", kind: "major", fee: MAJOR },
  { sym: "DOGE", rest: "XDGUSD", kind: "meme", fee: MAJOR },
  { sym: "PEPE", rest: "PEPEUSD", kind: "meme", fee: MAJOR },
  { sym: "FARTCOIN", rest: "FARTCOINUSD", kind: "meme", fee: MAJOR },
  { sym: "PENGU", rest: "PENGUUSD", kind: "meme", fee: MAJOR },
  { sym: "TRUMP", rest: "TRUMPUSD", kind: "meme", fee: MAJOR },
  { sym: "WIF", rest: "WIFUSD", kind: "meme", fee: MAJOR },
  { sym: "BONK", rest: "BONKUSD", kind: "meme", fee: MAJOR },
];
export const coin = (sym: string) => COINS.find((c) => c.sym === sym)!;

export type Level = [px: number, qty: number];
export const DEPTH = 25;
export class Book {
  bids: Level[] = [];
  asks: Level[] = [];
  /** Seneste ændring, ms */
  at = 0;
  set(bids: Level[], asks: Level[], at: number) {
    this.bids = bids;
    this.asks = asks;
    this.at = at;
  }
  /** Antal 0 sletter niveauet; kun de abonnerede niveauer beholdes */
  update(bids: Level[], asks: Level[], at: number) {
    put(this.bids, bids, -1);
    put(this.asks, asks, 1);
    this.at = at;
  }
  get ok() {
    return this.bids.length > 0 && this.asks.length > 0 && this.bids[0][0] < this.asks[0][0];
  }
  get mid() {
    return (this.bids[0][0] + this.asks[0][0]) / 2;
  }
  /** Spread som andel af kursen */
  get spread() {
    return (this.asks[0][0] - this.bids[0][0]) / this.mid;
  }
  /** Købspres i de fem bedste niveauer: 1 = kun købere, −1 = kun sælgere */
  get press() {
    const usd = (l: Level[]) => l.slice(0, 5).reduce((s, [p, q]) => s + p * q, 0);
    const b = usd(this.bids);
    const a = usd(this.asks);
    return b + a > 0 ? (b - a) / (b + a) : 0;
  }
}
/** dir 1 = stigende priser (sælgere), −1 = faldende (købere) */
function put(side: Level[], up: Level[], dir: 1 | -1) {
  for (const [p, q] of up) {
    let i = 0;
    while (i < side.length && (side[i][0] - p) * dir < 0) i++;
    const hit = i < side.length && side[i][0] === p;
    if (q === 0) {
      if (hit) side.splice(i, 1);
    } else if (hit) side[i][1] = q;
    else side.splice(i, 0, [p, q]);
  }
  if (side.length > DEPTH) side.length = DEPTH;
}

export interface Fill {
  qty: number;
  usd: number;
  /** Kun en del kunne handles på de synlige niveauer */
  part: boolean;
}
/** Køb for et beløb gennem sælgernes niveauer */
export function buyUsd(b: Book, usd: number): Fill {
  let left = usd;
  let qty = 0;
  for (const [p, q] of b.asks) {
    const take = Math.min(left, p * q);
    qty += take / p;
    left -= take;
    if (left <= 1e-9) break;
  }
  return { qty, usd: usd - Math.max(0, left), part: left > 1e-9 };
}
export function sellQty(b: Book, want: number): Fill {
  let left = want;
  let usd = 0;
  for (const [p, q] of b.bids) {
    const take = Math.min(left, q);
    usd += take * p;
    left -= take;
    if (left <= want * 1e-12) break;
  }
  const part = left > want * 1e-9;
  return { qty: part ? want - left : want, usd, part };
}

export interface Candle {
  /** Start, ms */
  t: number;
  h: number;
  l: number;
  c: number;
}
/** Krakens OHLC-svar. Det sidste lys er ikke lukket og tages ikke med. */
export function parseOhlc(json: unknown): Candle[] {
  const r = (json as { error?: string[]; result?: Record<string, unknown> } | null) ?? {};
  if (r.error?.length || !r.result) throw new Error(r.error?.[0] ?? "empty response");
  const rows = Object.entries(r.result).find(([k]) => k !== "last")?.[1];
  if (!Array.isArray(rows)) throw new Error("unknown response");
  const out = (rows as unknown[][]).slice(0, -1).map((x) => ({ t: Number(x[0]) * 1000, h: Number(x[2]), l: Number(x[3]), c: Number(x[4]) }));
  if (out.some((x) => !(x.c > 0) || !(x.t > 0))) throw new Error("invalid prices");
  return out;
}
/** Lukkekurser pr. interval til og med det seneste lukkede; uden handel gælder forrige kurs */
export function closesFilled(c: Candle[], step: number, now: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < c.length; i++) {
    const next = i + 1 < c.length ? c[i + 1].t : Math.floor(now / step) * step;
    for (let t = c[i].t; t < next && out.length < 5000; t += step) out.push(c[i].c);
  }
  return out;
}

// CRYPTO · Hyperliquids åbne kursdata: børsen bag Phantoms perps. Kun læsning, ingen konto og ingen nøgler.
import { Book, type Level } from "./market";
import type { Link } from "./feed";

const WS = "wss://api.hyperliquid.xyz/ws";
const INFO = "https://api.hyperliquid.xyz/info";

export interface Perp {
  sym: string;
  /** Børsens eget loft over gearing */
  lev: number;
  /** Omsætning i døgnet, dollars */
  vol: number;
  /** Ændring siden i går, andel */
  chg: number;
  /** Funding pr. time, andel. Positiv: de, der satser på op, betaler */
  fund: number;
}
const CORE = ["BTC", "ETH", "SOL"];
export const PERPS = 16;

/** BTC, ETH og SOL plus de mønter, der har rykket sig mest det seneste døgn, blandt dem der kan handles billigt */
export function pickPerps(json: unknown, n = PERPS, minVol = 5e6): Perp[] {
  const [m, c] = json as [{ universe: { name: string; maxLeverage: number; isDelisted?: boolean }[] }, { dayNtlVlm: string; prevDayPx: string; markPx: string | null; funding: string }[]];
  if (!Array.isArray(m?.universe) || !Array.isArray(c)) throw new Error("unknown response");
  const all = m.universe
    .map((u, i) => ({ sym: u.name, lev: u.maxLeverage, vol: Number(c[i]?.dayNtlVlm), chg: Number(c[i]?.markPx) / Number(c[i]?.prevDayPx) - 1, fund: Number(c[i]?.funding), del: u.isDelisted }))
    .filter((x) => !x.del && x.lev > 0 && x.vol > 0 && Number.isFinite(x.chg) && Number.isFinite(x.fund));
  const core = all.filter((x) => CORE.includes(x.sym));
  const wild = all.filter((x) => !CORE.includes(x.sym) && x.vol >= minVol).sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg));
  return [...core, ...wild].slice(0, n).map((x) => ({ sym: x.sym, lev: x.lev, vol: x.vol, chg: x.chg, fund: x.fund }));
}

interface L {
  px: string;
  sz: string;
}
const lv = (x: L[]): Level[] => x.map((l) => [Number(l.px), Number(l.sz)]);

/** Ny bedste pris oven på den seneste fulde bog: niveauer, der er handlet væk, fjernes */
export function setTop(b: Book, bid: Level | null, ask: Level | null, now: number) {
  if (bid) b.bids = [bid, ...b.bids.filter((l) => l[0] < bid[0])].slice(0, 25);
  if (ask) b.asks = [ask, ...b.asks.filter((l) => l[0] > ask[0])].slice(0, 25);
  if (bid && ask) {
    b.bids = b.bids.filter((l) => l[0] < ask[0]);
    b.asks = b.asks.filter((l) => l[0] > bid[0]);
  }
  b.at = now;
}

export class HyperFeed {
  link: Link = "connecting";
  msgs = 0;
  perps: Perp[] = [];
  books = new Map<string, Book>();
  onBook: ((sym: string, now: number) => void) | null = null;
  private stamp = new Map<string, number>();
  private ws: WebSocket | null = null;
  private tries = 0;
  private lastMsg = 0;
  private lastPing = 0;
  private timer = 0;
  private closed = false;

  /** `ready` kaldes én gang, når møntlisten er hentet */
  constructor(private ready: (p: Perp[]) => void) {}
  start() {
    void this.boot();
    this.timer = window.setInterval(() => this.watch(), 2000);
  }
  stop() {
    this.closed = true;
    window.clearInterval(this.timer);
    this.ws?.close();
  }
  private async boot() {
    while (!this.closed) {
      try {
        const r = await fetch(INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }), signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(String(r.status));
        this.perps = pickPerps(await r.json());
        if (!this.perps.length) throw new Error("no coins");
        for (const p of this.perps) this.books.set(p.sym, new Book());
        if (this.closed) return;
        this.ready(this.perps);
        this.open();
        return;
      } catch {
        this.link = "down";
        await new Promise((ok) => window.setTimeout(ok, 10000));
      }
    }
  }
  private open() {
    if (this.closed) return;
    this.link = "connecting";
    this.lastMsg = Date.now();
    const ws = new WebSocket(WS);
    this.ws = ws;
    ws.onopen = () => {
      for (const p of this.perps) for (const type of ["l2Book", "bbo"]) ws.send(JSON.stringify({ method: "subscribe", subscription: { type, coin: p.sym } }));
    };
    ws.onmessage = (ev) => {
      const now = Date.now();
      this.lastMsg = now;
      let m: { channel?: string; data?: { coin?: string; time?: number; levels?: [L[], L[]]; bbo?: [L | null, L | null] } };
      try {
        m = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const d = m.data;
      const b = d?.coin ? this.books.get(d.coin) : undefined;
      if (!d?.coin || !b) return;
      const t = d.time ?? 0;
      // To strømme: en ældre besked må ikke overskrive en nyere
      if (t < (this.stamp.get(d.coin) ?? 0)) return;
      if (m.channel === "l2Book" && d.levels) b.set(lv(d.levels[0]), lv(d.levels[1]), now);
      else if (m.channel === "bbo" && d.bbo) setTop(b, d.bbo[0] && lv([d.bbo[0]])[0], d.bbo[1] && lv([d.bbo[1]])[0], now);
      else return;
      this.stamp.set(d.coin, t);
      this.msgs++;
      this.link = "live";
      this.tries = 0;
      this.onBook?.(d.coin, now);
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.link = "down";
      for (const b of this.books.values()) b.set([], [], 0);
      this.stamp.clear();
      window.setTimeout(() => this.open(), Math.min(30000, 1000 * 2 ** this.tries++));
    };
  }
  private watch() {
    const now = Date.now();
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    if (now - this.lastPing > 30000) {
      this.lastPing = now;
      this.ws.send(JSON.stringify({ method: "ping" }));
    }
    // Stille mønter er ikke forældede, så længe forbindelsen selv lever
    if (now - this.lastMsg < 4000) for (const b of this.books.values()) if (b.ok) b.at = now;
    if (now - this.lastMsg > 10000) this.ws.close();
  }
}

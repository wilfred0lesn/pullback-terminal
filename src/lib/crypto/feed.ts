// CRYPTO · forbindelsen til Krakens åbne markedsdata (WebSocket v2 + lys over REST). Kun læsning, ingen nøgler.
import { closesFilled, COINS, DEPTH, parseOhlc, type Level } from "./market";
import type { Engine } from "./paper";

const WS = "wss://ws.kraken.com/v2";
const REST = "https://api.kraken.com/0/public/OHLC";
const HOUR = 3600000;
const DAY = 24 * HOUR;
export type Link = "connecting" | "live" | "down";
interface Msg {
  channel?: string;
  type?: string;
  data?: { symbol: string; bids: { price: number; qty: number }[]; asks: { price: number; qty: number }[] }[];
}
const lv = (l: { price: number; qty: number }[]): Level[] => l.map((x) => [x.price, x.qty]);

export class Feed {
  link: Link = "connecting";
  /** Beskeder i alt, til måleren på skærmen */
  msgs = 0;
  candleError = "";
  /** Kaldes, hver gang en mønts ordrebog er ændret */
  onBook: ((sym: string, now: number) => void) | null = null;
  private ws: WebSocket | null = null;
  private tries = 0;
  private lastMsg = 0;
  private timers: number[] = [];
  private closed = false;
  private hourDone = 0;
  private dayDone = 0;
  private loading = false;
  private retryAt = 0;

  constructor(private e: Engine) {}
  start() {
    this.open();
    this.timers.push(window.setInterval(() => this.watch(), 2000));
  }
  stop() {
    this.closed = true;
    this.timers.forEach((t) => window.clearInterval(t));
    this.ws?.close();
  }

  private open() {
    if (this.closed) return;
    this.link = "connecting";
    this.lastMsg = Date.now();
    const ws = new WebSocket(WS);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ method: "subscribe", params: { channel: "book", symbol: COINS.map((c) => `${c.sym}/USD`), depth: DEPTH } }));
    ws.onmessage = (ev) => {
      const now = Date.now();
      this.lastMsg = now;
      let m: Msg;
      try {
        m = JSON.parse(String(ev.data)) as Msg;
      } catch {
        return;
      }
      if (m.channel !== "book" || !m.data) return;
      this.msgs++;
      this.link = "live";
      this.tries = 0;
      for (const d of m.data) {
        const sym = d.symbol.split("/")[0];
        const b = this.e.books.get(sym);
        if (!b) continue;
        if (m.type === "snapshot") b.set(lv(d.bids), lv(d.asks), now);
        else b.update(lv(d.bids), lv(d.asks), now);
        this.onBook?.(sym, now);
      }
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.link = "down";
      // Bogen er forkert, når der mangler beskeder; den bygges op igen fra et nyt øjebliksbillede
      for (const b of this.e.books.values()) b.set([], [], 0);
      // Krakens grænse er cirka 150 forsøg på 10 minutter
      window.setTimeout(() => this.open(), Math.min(30000, 1000 * 2 ** this.tries++));
    };
  }

  private watch() {
    const now = Date.now();
    if (this.ws?.readyState === WebSocket.OPEN) {
      // Stille mønter er ikke forældede, så længe forbindelsen selv lever
      if (now - this.lastMsg < 5000) for (const b of this.e.books.values()) if (b.ok) b.at = now;
      if (now - this.lastMsg > 10000) this.ws.close();
    }
    // 15 sekunder efter hver hele time er timelyset lukket hos Kraken
    const hour = Math.floor((now - 15000) / HOUR);
    if (!this.loading && now >= this.retryAt && (hour !== this.hourDone || this.e.min.size === 0)) void this.candles(hour, Math.floor((now - 15000) / DAY));
  }

  private async get(rest: string, interval: number) {
    const r = await fetch(`${REST}?pair=${rest}&interval=${interval}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Kraken answered ${r.status}`);
    const c = parseOhlc(await r.json());
    await new Promise((ok) => window.setTimeout(ok, 1100));
    return c;
  }
  private async candles(hour: number, day: number) {
    this.loading = true;
    try {
      if (day !== this.dayDone) {
        for (const c of COINS.slice(0, 3)) this.e.setDay(c.sym, (await this.get(c.rest, 1440)).map((x) => x.c));
        this.dayDone = day;
      }
      for (const c of COINS) {
        if (this.closed) return;
        if (c.kind === "meme" && !this.e.min.has(c.sym)) this.e.min.set(c.sym, closesFilled(await this.get(c.rest, 1), 60000, Date.now()).slice(-90));
      }
      for (const c of COINS) {
        if (this.closed) return;
        this.e.setHour(c.sym, await this.get(c.rest, 60));
      }
      this.e.hoursReady();
      this.hourDone = hour;
      this.candleError = "";
    } catch (err) {
      this.candleError = err instanceof Error ? err.message : "Candles could not be loaded";
      this.retryAt = Date.now() + 30000;
    } finally {
      this.loading = false;
    }
  }
}

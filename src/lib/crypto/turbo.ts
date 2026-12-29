// CRYPTO TURBO · papirhandel med gearing, både op og ned. Regner ved hver eneste kursændring, ikke på et ur.
// Egne konti, adskilt fra de rolige robotter. Er en konto brændt af, får robotten en ny, og det tælles.
import type { Book } from "./market";

/** Mønt og børsens loft over gearing */
export interface TCoin {
  sym: string;
  lev: number;
}

export const TURBO = {
  start: 1000,
  /** Phantom perps: 0,05 % til Phantom + 0,045 % til Hyperliquid, pr. side (docs, dec 2026) */
  fee: 0.00095,
  /** Antaget tid fra beslutning til handel */
  delayMs: 300,
  staleMs: 5000,
  slots: 3,
  /** Andel af kontoen bag hver handel; tre ad gangen giver 90 % */
  stake: 0.3,
  /** Under så meget er kontoen brændt af */
  bust: 250,
  /** Mønter med bredere spread handles ikke */
  maxSpread: 0.0006,
} as const;
export const GEARS = [3, 10, 25] as const;
export type Gear = (typeof GEARS)[number];

export type TurboId = "lynx" | "jagt" | "mod" | "flok" | "terning";
export interface TurboInfo {
  id: TurboId;
  name: string;
  rule: string;
  hold: number;
}
export const TURBOS: TurboInfo[] = [
  { id: "lynx", name: "FLASH X", rule: "Follows the order book: up when buyers dominate, down when sellers do. Out after 8 seconds or when the pressure turns.", hold: 8000 },
  { id: "jagt", name: "CHASE", rule: "Jumps on a sudden move in the same direction. Out after 15 seconds.", hold: 15000 },
  { id: "mod", name: "COUNTER", rule: "Does the exact opposite of CHASE and bets that the move turns. Out after 15 seconds.", hold: 15000 },
  { id: "flok", name: "FLOCK", rule: "When BTC moves first, trades the coins that have not followed yet. Out after 5 seconds.", hold: 5000 },
  { id: "terning", name: "DICE", rule: "Random coin, random direction. Out after 8 seconds. The yardstick for pure luck.", hold: 8000 },
];

interface TPos {
  side: 1 | -1;
  qty: number;
  /** Handlet beløb ved åbning og ved midterkursen */
  usd: number;
  midUsd: number;
  fee: number;
  t: number;
  /** Gearing i denne handel og møntens loft */
  lev: number;
  max: number;
}
export interface TBot {
  cash: number;
  pos: Record<string, TPos>;
  busts: number;
  /** Handler, børsen tvangslukkede */
  liqs: number;
  /** Afsluttede handler; summer er i andel af det handlede beløb og er derfor uafhængige af gearing */
  n: number;
  wins: number;
  gross: number;
  net: number;
  net2: number;
  /** Dollars over alle konti */
  pnl: number;
  cost: number;
  volume: number;
  curve: number[];
}
export interface Shot {
  id: number;
  bot: TurboId;
  sym: string;
  side: 1 | -1;
  usd: number;
  t0: number;
  /** null = åben */
  t1: number | null;
  pnl: number;
  /** Bane i radaren, 0 til slots − 1 */
  lane: number;
}
export interface TurboState {
  v: 1;
  seq: number;
  ran: number;
  bots: Record<TurboId, TBot>;
}
const freshBot = (): TBot => ({ cash: TURBO.start, pos: {}, busts: 0, liqs: 0, n: 0, wins: 0, gross: 0, net: 0, net2: 0, pnl: 0, cost: 0, volume: 0, curve: [TURBO.start] });
export const freshTurbo = (): TurboState => ({ v: 1, seq: 0, ran: 0, bots: Object.fromEntries(TURBOS.map((b) => [b.id, freshBot()])) as TurboState["bots"] });

const fin = (x: unknown) => typeof x === "number" && Number.isFinite(x);
export function parseTurbo(raw: string): TurboState | null {
  try {
    const s = JSON.parse(raw) as TurboState;
    if (s?.v !== 1 || !fin(s.seq) || !fin(s.ran)) return null;
    for (const { id } of TURBOS) {
      const b = s.bots?.[id];
      if (!b || !Array.isArray(b.curve) || !b.curve.every(fin)) return null;
      if (![b.cash, b.busts, b.liqs, b.n, b.wins, b.gross, b.net, b.net2, b.pnl, b.cost, b.volume].every(fin)) return null;
      // Åbne sekundhandler giver ingen mening efter en genindlæsning: annulleres uden resultat
      b.pos = {};
    }
    return s;
  } catch {
    return null;
  }
}

/** Handl et antal gennem bogen. Rækker de synlige niveauer ikke, tages resten til det dårligste af dem. */
export function cross(b: Book, side: 1 | -1, qty: number): number {
  const lv = side > 0 ? b.asks : b.bids;
  let left = qty;
  let usd = 0;
  for (const [p, q] of lv) {
    const take = Math.min(left, q);
    usd += take * p;
    left -= take;
    if (left <= 0) return usd;
  }
  return usd + left * lv[lv.length - 1][0];
}

interface Order {
  bot: TurboId;
  sym: string;
  side: 1 | -1;
  open: boolean;
  at: number;
}
interface Track {
  t: number[];
  p: number[];
  /** Typisk 3-sekunders ryk, glidende */
  typ: number;
  n: number;
}
/** Kursen for `ms` siden, eller null hvis historikken er for kort */
function ago(k: Track, now: number, ms: number): number | null {
  const want = now - ms;
  if (!k.t.length || k.t[0] > want) return null;
  let i = k.t.length - 1;
  while (i > 0 && k.t[i] > want) i--;
  return k.p[i];
}

export class Turbo {
  gear: Gear = 10;
  /** Handler til radaren, nyeste sidst. Gemmes ikke. */
  shots: Shot[] = [];
  private tracks = new Map<string, Track>();
  private queue: Order[] = [];
  private cool = new Map<string, number>();
  private lastT = 0;
  private lastDice = 0;
  private lastCurve = 0;
  constructor(public s: TurboState, private books: Map<string, Book>, private coins: TCoin[], private rand: () => number = Math.random) {}

  setCoins(c: TCoin[]) {
    this.coins = c;
  }
  reset() {
    this.s = freshTurbo();
    this.queue = [];
    this.shots = [];
    this.cool.clear();
  }
  private live(sym: string, now: number) {
    const b = this.books.get(sym);
    return !!b?.ok && now - b.at < TURBO.staleMs;
  }
  equity(id: TurboId): number {
    const b = this.s.bots[id];
    let e = b.cash;
    for (const [sym, p] of Object.entries(b.pos)) {
      const k = this.books.get(sym);
      if (!k?.ok) continue;
      const out = cross(k, p.side > 0 ? -1 : 1, p.qty);
      e += p.side * (out - p.usd) - out * TURBO.fee;
    }
    return e;
  }
  private send(o: Omit<Order, "at">, now: number) {
    if (!this.queue.some((q) => q.bot === o.bot && q.sym === o.sym)) this.queue.push({ ...o, at: now + TURBO.delayMs });
  }
  private want(bot: TurboId, sym: string, side: 1 | -1, now: number) {
    const b = this.s.bots[bot];
    if (b.pos[sym] || (this.cool.get(bot + sym) ?? 0) > now || !this.live(sym, now)) return;
    if (this.books.get(sym)!.spread > TURBO.maxSpread) return;
    if (Object.keys(b.pos).length + this.queue.filter((q) => q.bot === bot && q.open).length >= TURBO.slots) return;
    this.send({ bot, sym, side, open: true }, now);
  }
  flat(now: number) {
    this.queue = this.queue.filter((q) => !q.open);
    for (const { id } of TURBOS) for (const [sym, p] of Object.entries(this.s.bots[id].pos)) this.send({ bot: id, sym, side: p.side > 0 ? -1 : 1, open: false }, now);
  }

  /** Kaldes ved hver kursændring (sym) og på et ur (uden sym). `frozen`: ingen nye handler, men åbne lukkes som normalt. */
  pump(now: number, sym: string | null, frozen = false) {
    const gap = now - this.lastT;
    if (this.lastT && gap > 0 && gap < 5000 && !frozen) this.s.ran += gap;
    // Efter en pause er kurshistorikken hullet
    if (this.lastT && gap > 3000) this.tracks.clear();
    this.lastT = now;
    if (this.queue.length) this.execute(now);
    this.exits(now);
    if (sym && this.live(sym, now)) {
      this.track(sym, now);
      if (!frozen) this.signals(sym, now);
    }
    if (!frozen && now - this.lastDice >= 250) {
      this.lastDice = now;
      if (this.coins.length && this.rand() < 0.15) this.want("terning", this.coins[Math.floor(this.rand() * this.coins.length)].sym, this.rand() < 0.5 ? 1 : -1, now);
    }
    if (now - this.lastCurve >= 2000) {
      this.lastCurve = now;
      for (const { id } of TURBOS) {
        const b = this.s.bots[id];
        const e = this.equity(id);
        if (!frozen || b.curve[b.curve.length - 1] !== Math.round(e)) b.curve.push(Math.round(e));
        if (b.curve.length > 300) b.curve.splice(0, b.curve.length - 300);
        if (e < TURBO.bust) this.burn(id, now);
      }
    }
  }

  private track(sym: string, now: number) {
    const k = this.tracks.get(sym) ?? { t: [], p: [], typ: 0, n: 0 };
    this.tracks.set(sym, k);
    const mid = this.books.get(sym)!.mid;
    if (k.t.length && now - k.t[k.t.length - 1] < 100) {
      k.p[k.p.length - 1] = mid;
      return;
    }
    k.t.push(now);
    k.p.push(mid);
    while (k.t.length > 2 && k.t[1] < now - 12000) {
      k.t.shift();
      k.p.shift();
    }
    const was = ago(k, now, 3000);
    if (was === null) return;
    k.n++;
    k.typ += (Math.abs(mid / was - 1) - k.typ) * Math.max(1 / k.n, 0.005);
  }

  private signals(sym: string, now: number) {
    const k = this.tracks.get(sym)!;
    const b = this.books.get(sym)!;
    const mid = b.mid;
    const s2 = ago(k, now, 2000);
    if (s2 !== null) {
      const r = mid / s2 - 1;
      if (b.press > 0.6 && r > 0) this.want("lynx", sym, 1, now);
      else if (b.press < -0.6 && r < 0) this.want("lynx", sym, -1, now);
    }
    const s3 = ago(k, now, 3000);
    if (s3 !== null && k.n >= 50) {
      const r = mid / s3 - 1;
      if (Math.abs(r) > Math.max(0.0005, 3 * k.typ, b.spread)) {
        this.want("jagt", sym, r > 0 ? 1 : -1, now);
        this.want("mod", sym, r > 0 ? -1 : 1, now);
      }
    }
    if (sym === "BTC" && s2 !== null && k.n >= 20) {
      const r = mid / s2 - 1;
      if (Math.abs(r) > 0.0003)
        for (const c of this.coins) {
          const a = this.tracks.get(c.sym);
          const was = a && ago(a, now, 2000);
          if (c.sym === "BTC" || !was) continue;
          const moved = this.books.get(c.sym)!.mid / was - 1;
          if (moved * Math.sign(r) < Math.abs(r) / 3) this.want("flok", c.sym, r > 0 ? 1 : -1, now);
        }
    }
  }

  private exits(now: number) {
    for (const { id, hold } of TURBOS)
      for (const [sym, p] of Object.entries(this.s.bots[id].pos)) {
        // Børsen lukker straks, når sikkerheden er faldet til halvdelen af kravet ved højeste gearing
        if (this.live(sym, now) && p.side * (this.books.get(sym)!.mid * p.qty - p.usd) <= -p.usd * (1 / p.lev - 1 / (2 * p.max))) {
          this.queue = this.queue.filter((q) => q.bot !== id || q.sym !== sym);
          this.s.bots[id].liqs++;
          this.close(id, sym, now);
          continue;
        }
        const turned = id === "lynx" && now - p.t > 1000 && this.live(sym, now) && this.books.get(sym)!.press * p.side < -0.3;
        if (now - p.t >= hold || turned) this.send({ bot: id, sym, side: p.side > 0 ? -1 : 1, open: false }, now);
      }
  }

  private execute(now: number) {
    const due = this.queue.filter((o) => o.at <= now);
    if (!due.length) return;
    this.queue = this.queue.filter((o) => o.at > now);
    for (const o of due) {
      if (!this.live(o.sym, now)) {
        // Uden frisk kurs kan der ikke lukkes endnu; nye handler droppes
        if (!o.open) this.queue.push({ ...o, at: now + TURBO.delayMs });
        continue;
      }
      if (o.open) this.open(o, now);
      else this.close(o.bot, o.sym, now);
    }
  }
  private open(o: Order, now: number) {
    const b = this.s.bots[o.bot];
    const k = this.books.get(o.sym)!;
    // Højst det, der ligger på de synlige niveauer
    const depth = (o.side > 0 ? k.asks : k.bids).reduce((s, [, q]) => s + q, 0);
    const max = this.coins.find((c) => c.sym === o.sym)?.lev ?? 1;
    const lev = Math.min(this.gear, max);
    const qty = Math.min((Math.max(0, this.equity(o.bot)) * TURBO.stake * lev) / k.mid, depth);
    if (qty * k.mid < 10) return;
    const usd = cross(k, o.side, qty);
    const fee = usd * TURBO.fee;
    b.cash -= fee;
    b.pos[o.sym] = { side: o.side, qty, usd, midUsd: qty * k.mid, fee, t: now, lev, max };
    const used = this.shots.filter((x) => x.bot === o.bot && x.t1 === null).map((x) => x.lane);
    const lane = [0, 1, 2].find((x) => !used.includes(x)) ?? 0;
    this.shots.push({ lane, id: ++this.s.seq, bot: o.bot, sym: o.sym, side: o.side, usd, t0: now, t1: null, pnl: 0 });
    if (this.shots.length > 600) this.shots.splice(0, 100);
  }
  private close(bot: TurboId, sym: string, now: number) {
    const b = this.s.bots[bot];
    const p = b.pos[sym];
    if (!p) return;
    const k = this.books.get(sym)!;
    const out = cross(k, p.side > 0 ? -1 : 1, p.qty);
    const fee = out * TURBO.fee;
    const move = p.side * (out - p.usd);
    const gross = p.side * (p.qty * k.mid - p.midUsd);
    const pnl = move - fee - p.fee;
    b.cash += move - fee;
    b.n++;
    if (pnl > 0) b.wins++;
    b.gross += gross / p.midUsd;
    b.net += pnl / p.midUsd;
    b.net2 += (pnl / p.midUsd) ** 2;
    b.pnl += pnl;
    b.cost += gross - pnl;
    b.volume += p.usd + out;
    delete b.pos[sym];
    this.cool.set(bot + sym, now + 1000);
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.bot === bot && s.sym === sym && s.t1 === null) {
        s.t1 = now;
        s.pnl = pnl;
        break;
      }
    }
  }
  private burn(id: TurboId, now: number) {
    const b = this.s.bots[id];
    if (Object.keys(b.pos).some((s) => !this.live(s, now))) return;
    for (const s of Object.keys(b.pos)) this.close(id, s, now);
    this.queue = this.queue.filter((o) => o.bot !== id);
    b.busts++;
    b.cash = TURBO.start;
    b.curve.push(TURBO.start);
  }
}

export interface TLine {
  id: TurboId;
  eq: number;
  /** Basispoint pr. handel: kursbevægelsen, omkostningen og det, der er tilbage */
  gross: number | null;
  cost: number | null;
  net: number | null;
  t: number | null;
  b: TBot;
}
export function tline(e: Turbo, id: TurboId): TLine {
  const b = e.s.bots[id];
  const m = b.n ? b.net / b.n : 0;
  const v = b.n > 1 ? (b.net2 - b.n * m * m) / (b.n - 1) : 0;
  return {
    id,
    eq: e.equity(id),
    gross: b.n ? (b.gross / b.n) * 1e4 : null,
    cost: b.n ? ((b.gross - b.net) / b.n) * 1e4 : null,
    net: b.n ? m * 1e4 : null,
    t: b.n >= 30 && v > 0 ? (m / Math.sqrt(v)) * Math.sqrt(b.n) : null,
    b,
  };
}

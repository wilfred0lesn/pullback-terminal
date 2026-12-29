// CRYPTO · papirhandel. Fem robotter med hver sin legetøjskonto handler på den samme live-ordrebog med forsinkelse,
// spread, gebyrer og fejlede transaktioner. Ingen wallet, ingen nøgler, ingen rigtige ordrer. Tiden gives udefra, så alt kan testes.
import { Book, buyUsd, coin, COINS, sellQty, type Candle } from "./market";

export const START_USD = 1000;
/** Antagelser, der ikke kan måles uden rigtige handler */
export const REAL = { delayMs: 1000, network: 0.005, failPct: 0.02, staleMs: 8000 } as const;
/** Dansk skat, groft: gevinst op til 53 %, fradrag for tab cirka 26 %, og de to modregnes ikke */
export const TAX = { gain: 0.53, loss: 0.26 } as const;

export type BotId = "trend" | "hour" | "spurt" | "flash" | "coin";
export interface BotInfo {
  id: BotId;
  name: string;
  tempo: string;
  rule: string;
  proof: string;
  /** Stoppes ved så stort et fald fra start */
  maxLoss: number;
  /** Handler, før gennemsnittet bedømmes */
  judge: number;
}
export const BOTS: BotInfo[] = [
  { id: "trend", name: "TREND", tempo: "days", rule: "Holds BTC, ETH and SOL when the daily price has made a new high in nine windows from 5 to 360 days. Sells below the middle of the window. Tested on 2022–2026, which the rule had never seen: +9.3% a year against −9.9% from just holding, and a largest fall of 10% against 77%. Almost all of the profit came in 2023–24.", proof: "Passed a sealed test, 2022–2026", maxLoss: 0.2, judge: 200 },
  { id: "hour", name: "BREAKOUT", tempo: "hours", rule: "Buys when an hour closes above the last 24 and the price is higher than a week ago. Sells below the middle.", proof: "Little evidence", maxLoss: 0.15, judge: 400 },
  { id: "spurt", name: "SPURT", tempo: "minutes", rule: "Buys memecoins that jump to a new hourly high. Out at +1.5%, −1% or after 30 minutes.", proof: "No evidence", maxLoss: 0.3, judge: 200 },
  { id: "flash", name: "FLASH", tempo: "seconds", rule: "Buys when the order book is full of buyers and the price rises. Out after 20 seconds or when the pressure turns.", proof: "Expected to lose", maxLoss: 0.3, judge: 200 },
  { id: "coin", name: "COIN TOSS", tempo: "seconds", rule: "Buys at random and sells after 20 seconds. Same coins and amounts as FLASH.", proof: "Pure chance", maxLoss: 0.3, judge: 200 },
];
const FAST = ["BTC", "ETH", "SOL", "XRP", "DOGE"];
const MEMES = COINS.filter((c) => c.kind === "meme").map((c) => c.sym);
const CORE = ["BTC", "ETH", "SOL"];
const WINDOWS = [5, 10, 20, 30, 60, 90, 150, 250, 360];

export interface Pos {
  qty: number;
  /** Betalt i alt inkl. gebyrer */
  cost: number;
  /** Værdi til midterkurs ved køb */
  midUsd: number;
  t: number;
  stop?: number;
}
export interface BotState {
  cash: number;
  pos: Record<string, Pos>;
  fills: number;
  fails: number;
  /** Afsluttede handler og deres afkast i andel af beløbet */
  n: number;
  wins: number;
  sum: number;
  sum2: number;
  gains: number;
  losses: number;
  fees: number;
  /** Tabt på spread og dybde mod midterkursen */
  slip: number;
  /** Stoppet, fordi tabsgrænsen er ramt */
  halted: boolean;
  curve: [number, number][];
}
export interface Tape {
  id: number;
  t: number;
  bot: BotId;
  sym: string;
  side: 1 | -1;
  usd: number;
  px: number;
  /** Resultat efter alle omkostninger, kun ved salg */
  pnl?: number;
  fail?: boolean;
}
export interface State {
  v: 1;
  t0: number;
  solStart: number | null;
  /** Samlet tid, robotterne har kørt, ms */
  ran: number;
  bots: Record<BotId, BotState>;
  tape: Tape[];
  seq: number;
}
const freshBot = (): BotState => ({ cash: START_USD, pos: {}, fills: 0, fails: 0, n: 0, wins: 0, sum: 0, sum2: 0, gains: 0, losses: 0, fees: 0, slip: 0, halted: false, curve: [] });
export const freshState = (now: number): State => ({ v: 1, t0: now, solStart: null, ran: 0, bots: Object.fromEntries(BOTS.map((b) => [b.id, freshBot()])) as State["bots"], tape: [], seq: 0 });

const fin = (x: unknown) => typeof x === "number" && Number.isFinite(x);
/** Gemt tilstand fra browseren. Ugyldig eller ældre form giver null. */
export function parseState(raw: string): State | null {
  try {
    const s = JSON.parse(raw) as State;
    if (s?.v !== 1 || !fin(s.t0) || !fin(s.ran) || !fin(s.seq) || !Array.isArray(s.tape)) return null;
    for (const b of BOTS) {
      const x = s.bots?.[b.id];
      if (!x || !Array.isArray(x.curve) || typeof x.pos !== "object" || x.pos === null) return null;
      if (![x.cash, x.fills, x.fails, x.n, x.wins, x.sum, x.sum2, x.gains, x.losses, x.fees, x.slip].every(fin)) return null;
      if (!Object.entries(x.pos).every(([k, p]) => COINS.some((c) => c.sym === k) && fin(p.qty) && fin(p.cost) && fin(p.midUsd) && fin(p.t))) return null;
    }
    return s;
  } catch {
    return null;
  }
}

/** Donchian-ensemblet: andel af de ni vinduer, der er købt, efter at hele historikken er afspillet */
export function trendShare(closes: number[]): number {
  let on = 0;
  for (const w of WINDOWS) {
    let stop: number | null = null;
    for (let i = w; i < closes.length; i++) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = i - w + 1; j <= i; j++) {
        hi = Math.max(hi, closes[j]);
        lo = Math.min(lo, closes[j]);
      }
      const mid = (hi + lo) / 2;
      if (stop === null) stop = closes[i] >= hi ? mid : null;
      else if (closes[i] < stop) stop = null;
      else stop = Math.max(stop, mid);
    }
    if (stop !== null) on++;
  }
  return on / WINDOWS.length;
}
/** Årligt udsving fra de seneste n daglige afkast */
export function annualVol(closes: number[], n = 90): number {
  const r = closes.slice(-n - 1).map((c, i, a) => (i ? Math.log(c / a[i - 1]) : 0)).slice(1);
  const m = r.reduce((a, b) => a + b, 0) / (r.length || 1);
  return Math.sqrt((r.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, r.length - 1)) * 365);
}

interface Order {
  bot: BotId;
  sym: string;
  side: 1 | -1;
  /** Køb: dollars. Salg: andel af positionen (0–1). */
  size: number;
  at: number;
  stop?: number;
}

export class Engine {
  books = new Map(COINS.map((c) => [c.sym, new Book()]));
  day = new Map<string, number[]>();
  hour = new Map<string, number[]>();
  /** Minutlukninger af midterkursen */
  min = new Map<string, number[]>();
  /** Minutter i træk med egne livekurser. Historikken er handelskurser, som kan være gamle i stille mønter. */
  private liveMin = new Map<string, number>();
  private sec = new Map<string, number[]>();
  private queue: Order[] = [];
  private cool = new Map<string, number>();
  private last = { t: 0, min: 0, hour: 0, curve: 0 };
  private trendDue = false;
  private hourDue = false;
  constructor(public s: State, private rand: () => number = Math.random) {}

  /** Ny start med 1.000 dollars i hver robot. Kurser og lys beholdes. */
  reset(now: number) {
    this.s = freshState(now);
    this.queue = [];
    this.cool.clear();
    this.trendDue = CORE.every((c) => this.day.has(c));
  }
  setDay(sym: string, closes: number[]) {
    this.day.set(sym, closes);
    if (CORE.every((c) => this.day.has(c))) this.trendDue = true;
  }
  setHour(sym: string, c: Candle[]) {
    this.hour.set(sym, c.map((x) => x.c));
  }
  /** Alle mønter har fået den nye time: vurdér timereglen én gang */
  hoursReady() {
    this.hourDue = true;
  }
  live(sym: string, now: number) {
    const b = this.books.get(sym)!;
    return b.ok && now - b.at < REAL.staleMs;
  }
  equity(id: BotId): number {
    const b = this.s.bots[id];
    let e = b.cash;
    // Åbne positioner regnes til det, de kan sælges for nu
    for (const [sym, p] of Object.entries(b.pos)) {
      const k = this.books.get(sym)!;
      e += k.ok ? sellQty(k, p.qty).usd * (1 - coin(sym).fee) : p.cost;
    }
    return e;
  }
  busy(id: BotId, sym: string) {
    return this.queue.some((o) => o.bot === id && o.sym === sym);
  }
  private send(o: Omit<Order, "at">, now: number) {
    if (this.busy(o.bot, o.sym)) return;
    this.queue.push({ ...o, at: now + REAL.delayMs });
  }

  /** Kaldes cirka fire gange i sekundet. `frozen` stopper nye beslutninger, men lader sendte ordrer blive færdige. */
  tick(now: number, frozen = false) {
    const gap = this.last.t ? now - this.last.t : 0;
    if (gap > 0 && gap < 5000 && !frozen) this.s.ran += gap;
    this.last.t = now;
    if (this.s.solStart === null && this.live("SOL", now)) this.s.solStart = this.books.get("SOL")!.mid;
    this.execute(now);
    const second = Math.floor(now / 1000);
    if (this.lastSecond !== second) {
      // Efter en pause er de gamle sekundkurser ikke længere de seneste
      if (second - this.lastSecond > 3) this.sec.clear();
      this.lastSecond = second;
      this.onSecond(now, frozen);
    }
  }
  private lastSecond = 0;

  private onSecond(now: number, frozen: boolean) {
    for (const c of COINS) {
      if (!this.live(c.sym, now)) continue;
      const l = this.sec.get(c.sym) ?? [];
      l.push(this.books.get(c.sym)!.mid);
      if (l.length > 60) l.shift();
      this.sec.set(c.sym, l);
    }
    const minute = Math.floor(now / 60000);
    const newMin = this.last.min !== 0 && minute !== this.last.min;
    // Huller i minutkurserne (siden har sovet) ville ligne et spring: hent dem forfra
    if (newMin && minute - this.last.min > 1) {
      this.min.clear();
      this.liveMin.clear();
    }
    else if (newMin)
      for (const c of COINS) {
        const l = this.min.get(c.sym);
        if (!l || !this.books.get(c.sym)!.ok) continue;
        l.push(this.books.get(c.sym)!.mid);
        this.liveMin.set(c.sym, (this.liveMin.get(c.sym) ?? 0) + 1);
        if (l.length > 120) l.shift();
      }
    this.last.min = minute;
    if (now - this.last.curve >= 10000) {
      this.last.curve = now;
      for (const b of BOTS) {
        const x = this.s.bots[b.id];
        x.curve.push([now, Math.round(this.equity(b.id) * 100) / 100]);
        // Halver opløsningen, når kurven bliver lang
        if (x.curve.length > 400) x.curve = x.curve.filter((_, i) => i % 2 === 0 || i === x.curve.length - 1);
      }
    }
    if (frozen) return;
    for (const b of BOTS) this.guard(b, now);
    this.exits(now);
    if (this.trendDue && this.trend(now)) this.trendDue = false;
    if (this.hourDue && this.hourly(now)) this.hourDue = false;
    if (newMin) this.spurt(now);
    this.flash(now);
  }

  private guard(b: BotInfo, now: number) {
    const x = this.s.bots[b.id];
    if (this.equity(b.id) <= START_USD * (1 - b.maxLoss)) x.halted = true;
    if (x.halted) this.flat(b.id, now);
  }
  /** Sælg alt i en robot */
  flat(id: BotId, now: number) {
    for (const sym of Object.keys(this.s.bots[id].pos)) this.send({ bot: id, sym, side: -1, size: 1 }, now);
  }
  private open(id: BotId) {
    return Object.keys(this.s.bots[id].pos).length + this.queue.filter((o) => o.bot === id && o.side === 1).length;
  }
  private free(id: BotId, sym: string, now: number) {
    const x = this.s.bots[id];
    return !x.halted && !x.pos[sym] && !this.busy(id, sym) && this.live(sym, now) && (this.cool.get(id + sym) ?? 0) <= now;
  }

  private exits(now: number) {
    for (const [sym, p] of Object.entries(this.s.bots.spurt.pos)) {
      if (!this.live(sym, now)) continue;
      const r = this.books.get(sym)!.mid / (p.midUsd / p.qty) - 1;
      if (r >= 0.015 || r <= -0.01 || now - p.t >= 30 * 60000) this.send({ bot: "spurt", sym, side: -1, size: 1 }, now);
    }
    for (const id of ["flash", "coin"] as const)
      for (const [sym, p] of Object.entries(this.s.bots[id].pos)) if (now - p.t >= 20000 || (id === "flash" && this.live(sym, now) && this.books.get(sym)!.press < -0.3)) this.send({ bot: id, sym, side: -1, size: 1 }, now);
  }

  private trend(now: number): boolean {
    const x = this.s.bots.trend;
    if (x.halted) return true;
    if (!CORE.every((c) => this.live(c, now))) return false;
    const eq = this.equity("trend");
    for (const sym of CORE) {
      const c = this.day.get(sym)!;
      const want = (eq * trendShare(c) * Math.min(1, 0.25 / (annualVol(c) || 1))) / CORE.length;
      const have = (x.pos[sym]?.qty ?? 0) * this.books.get(sym)!.mid;
      if (want < 1 && have > 0) this.send({ bot: "trend", sym, side: -1, size: 1 }, now);
      // Samme bånd på 5 % af kontoen som i den lukkede test (research/trend)
      else if (want - have > 0.05 * eq) this.send({ bot: "trend", sym, side: 1, size: want - have }, now);
      else if (have - want > 0.05 * eq) this.send({ bot: "trend", sym, side: -1, size: 1 - want / have }, now);
    }
    return true;
  }

  private hourly(now: number): boolean {
    const x = this.s.bots.hour;
    if (COINS.some((c) => !this.hour.has(c.sym))) return false;
    const eq = this.equity("hour");
    for (const { sym, fee } of COINS) {
      const c = this.hour.get(sym)!;
      if (c.length < 170) continue;
      const cur = c[c.length - 1];
      const before = c.slice(-25, -1);
      const hi = Math.max(...before);
      const lo = Math.min(...before);
      const mid = (Math.max(hi, cur) + Math.min(lo, cur)) / 2;
      const p = x.pos[sym];
      if (p) {
        p.stop = Math.max(p.stop ?? 0, mid);
        if (cur < p.stop) this.send({ bot: "hour", sym, side: -1, size: 1 }, now);
        continue;
      }
      // Nye køb kun lige efter timen er lukket. Åbnes siden senere, er chancen passeret.
      if (now % 3600000 > 10 * 60000 || !this.free("hour", sym, now)) continue;
      const cost = this.books.get(sym)!.spread + 2 * fee;
      if (cur <= hi || cur <= c[c.length - 169] || (hi - lo) / cur < 10 * cost || cost > 0.004) continue;
      const usd = Math.min(eq * 0.33, (eq * 0.005) / Math.max(0.001, 1 - mid / cur), x.cash * 0.98 - this.pending("hour"));
      if (usd >= 20) this.send({ bot: "hour", sym, side: 1, size: usd, stop: mid }, now);
    }
    return true;
  }
  private pending(id: BotId) {
    return this.queue.filter((o) => o.bot === id && o.side === 1).reduce((s, o) => s + o.size, 0);
  }

  private spurt(now: number) {
    for (const sym of MEMES) {
      const m = this.min.get(sym);
      if (!m || m.length < 62 || (this.liveMin.get(sym) ?? 0) < 6 || !this.free("spurt", sym, now) || this.open("spurt") >= 3) continue;
      const cur = m[m.length - 1];
      const hour = m.slice(-61, -1);
      const five: number[] = [];
      for (let i = 5; i < hour.length; i++) five.push(hour[i] / hour[i - 5] - 1);
      const sd = Math.sqrt(five.reduce((a, b) => a + b * b, 0) / five.length);
      const jump = cur / m[m.length - 6] - 1;
      if (cur > Math.max(...hour) && jump >= 0.003 && jump >= 3 * sd) this.send({ bot: "spurt", sym, side: 1, size: 200 }, now);
    }
  }

  private flash(now: number) {
    for (const sym of FAST) {
      const s = this.sec.get(sym);
      const b = this.books.get(sym)!;
      if (s && s.length >= 6 && this.free("flash", sym, now) && this.open("flash") < 4 && b.spread <= 0.0005 && b.press > 0.5 && s[s.length - 1] > s[s.length - 6]) this.send({ bot: "flash", sym, side: 1, size: 200 }, now);
      if (this.free("coin", sym, now) && this.open("coin") < 4 && this.rand() < 1 / 15) this.send({ bot: "coin", sym, side: 1, size: 200 }, now);
    }
  }

  private log(t: Omit<Tape, "id">) {
    this.s.tape.unshift({ id: ++this.s.seq, ...t });
    if (this.s.tape.length > 60) this.s.tape.length = 60;
  }

  private execute(now: number) {
    const due = this.queue.filter((o) => o.at <= now);
    if (!due.length) return;
    this.queue = this.queue.filter((o) => o.at > now);
    for (const o of due) {
      const b = this.books.get(o.sym)!;
      const x = this.s.bots[o.bot];
      // Ingen frisk kurs: salg prøves igen, køb droppes
      if (!this.live(o.sym, now)) {
        if (o.side < 0 && x.pos[o.sym]) this.queue.push({ ...o, at: now + REAL.delayMs });
        continue;
      }
      const fee = coin(o.sym).fee;
      if (this.rand() < REAL.failPct) {
        // Fejlede transaktioner koster netværksgebyr. Robotten opdager det og prøver selv igen.
        x.cash -= REAL.network;
        x.fees += REAL.network;
        x.fails++;
        this.log({ t: now, bot: o.bot, sym: o.sym, side: o.side, usd: 0, px: b.mid, fail: true });
        if (o.side < 0 && x.pos[o.sym]) this.queue.push({ ...o, at: now + REAL.delayMs });
        continue;
      }
      if (o.side > 0) {
        const f = buyUsd(b, Math.min(o.size, (x.cash - REAL.network) / (1 + fee)));
        if (f.usd < 1) continue;
        const paid = f.usd * (1 + fee) + REAL.network;
        const p = (x.pos[o.sym] ??= { qty: 0, cost: 0, midUsd: 0, t: now });
        p.qty += f.qty;
        p.cost += paid;
        p.midUsd += f.qty * b.mid;
        if (o.stop) p.stop = o.stop;
        x.cash -= paid;
        x.fees += paid - f.usd;
        x.slip += f.usd - f.qty * b.mid;
        x.fills++;
        this.log({ t: now, bot: o.bot, sym: o.sym, side: 1, usd: f.usd, px: f.usd / f.qty });
      } else {
        const p = x.pos[o.sym];
        if (!p) continue;
        const f = sellQty(b, p.qty * Math.min(1, o.size));
        if (!(f.qty > 0)) continue;
        const got = f.usd * (1 - fee) - REAL.network;
        const part = f.qty / p.qty;
        const cost = p.cost * part;
        const pnl = got - cost;
        x.cash += got;
        x.fees += f.usd - got;
        x.slip += f.qty * b.mid - f.usd;
        x.fills++;
        x.n++;
        const r = pnl / cost;
        x.sum += r;
        x.sum2 += r * r;
        if (pnl > 0) {
          x.wins++;
          x.gains += pnl;
        } else x.losses -= pnl;
        if (part > 1 - 1e-9) delete x.pos[o.sym];
        else {
          p.qty -= f.qty;
          p.cost -= cost;
          p.midUsd *= 1 - part;
        }
        this.cool.set(o.bot + o.sym, now + (o.bot === "spurt" ? 10 * 60000 : 5000));
        this.log({ t: now, bot: o.bot, sym: o.sym, side: -1, usd: f.usd, px: f.usd / f.qty, pnl });
      }
    }
  }
}

export interface Line {
  id: BotId;
  eq: number;
  net: number;
  /** Uden spread og gebyrer */
  gross: number;
  cost: number;
  tax: number;
  /** t-værdi af afkast pr. afsluttet handel */
  t: number | null;
  b: BotState;
}
export function line(e: Engine, id: BotId): Line {
  const b = e.s.bots[id];
  const eq = e.equity(id);
  const net = eq - START_USD;
  // Det, det ville koste at lukke de åbne positioner nu, ligger allerede i eq
  let exit = 0;
  for (const [sym, p] of Object.entries(b.pos)) {
    const k = e.books.get(sym)!;
    if (k.ok) exit += p.qty * k.mid - sellQty(k, p.qty).usd * (1 - coin(sym).fee);
  }
  const cost = b.fees + b.slip + exit;
  const m = b.n ? b.sum / b.n : 0;
  const v = b.n > 1 ? (b.sum2 - b.n * m * m) / (b.n - 1) : 0;
  return { id, eq, net, gross: net + cost, cost, tax: Math.max(0, b.gains * TAX.gain - b.losses * TAX.loss), t: b.n >= 30 && v > 0 ? (m / Math.sqrt(v)) * Math.sqrt(b.n) : null, b };
}

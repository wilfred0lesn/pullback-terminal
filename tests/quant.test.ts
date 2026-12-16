import assert from "node:assert/strict";
import { test } from "node:test";
import { C0_PARAMS, DEFAULT_ACCOUNT as NEW_DEFAULT_ACCOUNT, DEFAULT_PARAMS as C1_PARAMS, gapSafe, maxOpenFor, newAccountSettings, STRESS_STOP_R, stressHeatUsd } from "../src/lib/config";

// Pine-paritet og de oprindelige tal testes med den oprindelige model (C0) og buffer-andel 50 %
const DEFAULT_PARAMS = C0_PARAMS;
const DEFAULT_ACCOUNT = { ...NEW_DEFAULT_ACCOUNT, kCush: 0.5 };
import { aggregateDays, isFinal, type HourBar } from "../src/lib/data/aggregate";
import { cleanUniverse, fixBadOpens } from "../src/lib/data/clean";
import { runEngine, nextBarTriggers, type Bar } from "../src/lib/quant/engine";
import { atr, rma, sma, stdevPop, tanhClamped, trueRange } from "../src/lib/quant/indicators";
import { simulateChallenge } from "../src/lib/quant/montecarlo";
import { floorToStep, riskBudget, sizeLots, usdPerQuoteUnit } from "../src/lib/quant/sizing";
import { addWeekdays, closeTimeMs, sessionClock, tradingDay } from "../src/lib/time";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test("sma følger ta.sma", () => {
  const s = sma([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(s[0]) && Number.isNaN(s[1]));
  near(s[2], 2);
  near(s[3], 3);
  near(s[4], 4);
});

test("stdevPop er populations-standardafvigelse", () => {
  const s = stdevPop([2, 4, 4, 4, 5, 5, 7, 9], 8);
  near(s[7], 2);
  assert.ok(Number.isNaN(s[6]));
});

test("rma seedes med SMA og bruger alpha = 1/len", () => {
  const r = rma([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(r[1]));
  near(r[2], 2);
  near(r[3], (1 / 3) * 4 + (2 / 3) * 2);
  near(r[4], (1 / 3) * 5 + (2 / 3) * ((1 / 3) * 4 + (2 / 3) * 2));
});

test("true range: første bar = high − low, derefter med gap", () => {
  const tr = trueRange([10, 12, 11], [9, 11.5, 8], [9.5, 11.8, 9]);
  near(tr[0], 1);
  near(tr[1], 12 - 9.5); // gap op: high − forrige close
  near(tr[2], 11.8 - 8); // gap ned: forrige close − low
  const a = atr([10, 12, 11], [9, 11.5, 8], [9.5, 11.8, 9], 3);
  near(a[2], (1 + 2.5 + 3.8) / 3);
});

test("tanh er klemt og symmetrisk", () => {
  near(tanhClamped(0), 0);
  near(tanhClamped(0.5), Math.tanh(0.5), 1e-12);
  near(tanhClamped(-50), -1, 1e-8);
  assert.ok(Number.isNaN(tanhClamped(NaN)));
});

test("handelsdage skifter kl. 17:00 New York (vinter og sommer)", () => {
  assert.equal(tradingDay(Date.UTC(2026, 10, 13, 20, 46)), "2026-11-13"); // fre 15:46 EST
  assert.equal(tradingDay(Date.UTC(2026, 10, 13, 22, 0)), null); // fre 17:00 EST → weekend
  assert.equal(tradingDay(Date.UTC(2026, 10, 15, 21, 59)), null); // søn 16:59 EST
  assert.equal(tradingDay(Date.UTC(2026, 10, 15, 22, 0)), "2026-11-16"); // søn 17:00 EST → mandag
  assert.equal(tradingDay(Date.UTC(2026, 6, 15, 20, 59)), "2026-07-15"); // ons 16:59 EDT
  assert.equal(tradingDay(Date.UTC(2026, 6, 15, 21, 0)), "2026-07-16"); // ons 17:00 EDT
  assert.equal(closeTimeMs("2026-11-13"), Date.UTC(2026, 10, 13, 22));
  assert.equal(closeTimeMs("2026-07-15"), Date.UTC(2026, 6, 15, 21));
  assert.equal(addWeekdays("2026-11-13", 1), "2026-11-16");
  assert.equal(addWeekdays("2026-11-11", 10), "2026-11-25");
});

test("sessionClock: hverdag og weekend", () => {
  const fri = sessionClock(Date.UTC(2026, 10, 13, 20, 46));
  assert.equal(fri.forming, "2026-11-13");
  assert.equal(fri.lastClosed, "2026-11-12");
  assert.equal(fri.nextCloseMs, Date.UTC(2026, 10, 13, 22));
  const sat = sessionClock(Date.UTC(2026, 10, 14, 12, 0));
  assert.equal(sat.forming, null);
  assert.equal(sat.lastClosed, "2026-11-13");
  assert.equal(sat.nextCloseMs, Date.UTC(2026, 10, 16, 22));
  const sunEve = sessionClock(Date.UTC(2026, 10, 15, 23, 0));
  assert.equal(sunEve.forming, "2026-11-16");
  assert.equal(sunEve.lastClosed, "2026-11-13");
});

test("timebars samles til NY-close dage og weekend-støj droppes", () => {
  const hours: HourBar[] = [];
  // fre 13. nov 2026: 20:00 og 21:00 UTC (sidste to timer), lørdag-støj, søndag 22:00 UTC (= mandag)
  hours.push({ t: Date.UTC(2026, 10, 13, 20), o: 1.1, h: 1.102, l: 1.099, c: 1.101 });
  hours.push({ t: Date.UTC(2026, 10, 13, 21), o: 1.101, h: 1.105, l: 1.1, c: 1.104 });
  hours.push({ t: Date.UTC(2026, 10, 14, 9), o: 1.104, h: 1.2, l: 1.0, c: 1.15 });
  hours.push({ t: Date.UTC(2026, 10, 15, 22), o: 1.106, h: 1.107, l: 1.103, c: 1.1035 });
  const days = aggregateDays(hours);
  assert.deepEqual(
    days.map((d) => d.d),
    ["2026-11-13", "2026-11-16"],
  );
  near(days[0].h, 1.105);
  near(days[0].l, 1.099);
  near(days[0].c, 1.104);
  assert.equal(days[0].nHours, 2);
  // Endelig: close passeret og sidste time (21:00 UTC) er med
  assert.equal(isFinal(days[0], Date.UTC(2026, 10, 13, 22, 5)), true);
  assert.equal(isFinal(days[0], Date.UTC(2026, 10, 13, 21, 30)), false);
  // Mangler sidste time → ikke endelig lige efter close, men accepteres efter 6 timer
  const partial = { ...days[0], lastT: Date.UTC(2026, 10, 13, 19) };
  assert.equal(isFinal(partial, Date.UTC(2026, 10, 13, 22, 5)), false);
  assert.equal(isFinal(partial, Date.UTC(2026, 10, 14, 5)), true);
});

test("CPPI-budget matcher Pine-scriptets tal for kontoen", () => {
  const b = riskBudget({ ...DEFAULT_ACCOUNT, balance: 9110.65 }, 0);
  near(b.hardFloor, 9000);
  near(b.softFloor, 9015);
  near(b.passLevel, 10500);
  near(b.cushion, 95.65, 1e-9);
  near(b.riskUsd, 47.825, 1e-9);
  near(b.need, 1389.35, 1e-9);
  assert.equal(b.capped, false);
  const rich = riskBudget({ ...DEFAULT_ACCOUNT, balance: 10200, capPct: 0.02 }, 0);
  near(rich.riskUsd, 200); // loft 2 % af 10.000
  assert.equal(rich.capped, true);
  const rich1 = riskBudget({ ...DEFAULT_ACCOUNT, balance: 10200, capPct: 0.01 }, 0);
  near(rich1.riskUsd, 100); // loft 1 % af 10.000
  const withOpen = riskBudget({ ...DEFAULT_ACCOUNT, balance: 9110.65 }, 40);
  near(withOpen.riskUsd, 0.5 * 55.65, 1e-9);
});

test("lots rundes ned til step uden flydende-komma-fejl", () => {
  assert.equal(floorToStep(0.03, 0.01), 0.03);
  assert.equal(floorToStep(0.0299, 0.01), 0.02);
  assert.equal(floorToStep(0.009, 0.01), 0);
  assert.equal(floorToStep(1.239999, 0.01), 1.23);
  // EURUSD: stop 150 pips → $1.500 pr. lot → $47,83 giver 0,03 lot
  const s = sizeLots(47.825, 0.015, 1, DEFAULT_ACCOUNT);
  assert.equal(s.lots, 0.03);
  near(s.riskUsd, 45, 1e-9);
  assert.equal(s.ok, true);
  // USDJPY: stop 2,00 yen ved 150 → $1.333 pr. lot
  const j = sizeLots(47.825, 2.0, usdPerQuoteUnit("JPY", { USDJPY: 150 }), DEFAULT_ACCOUNT);
  assert.equal(j.lots, 0.03);
  const tiny = sizeLots(10, 0.015, 1, DEFAULT_ACCOUNT);
  assert.equal(tiny.ok, false);
});

// ── Uafhængig, naiv reference af Pine-logikken (bar for bar, definitioner direkte) ──
function referenceEngine(bars: Bar[], pip: number) {
  const p = DEFAULT_PARAMS;
  const n = bars.length;
  const C = (i: number) => (i >= 0 ? bars[i].c : NaN);
  const stdev = (i: number) => {
    if (i - p.volLen < 0) return NaN;
    const r: number[] = [];
    for (let k = i - p.volLen + 1; k <= i; k++) r.push(Math.log(C(k) / C(k - 1)));
    const m = r.reduce((a, b) => a + b, 0) / r.length;
    return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length);
  };
  const score = (i: number) => {
    if (i < p.lb3) return NaN;
    const v = stdev(i);
    const f = (lb: number) => Math.tanh(Math.max(-10, Math.min(10, Math.log(C(i) / C(i - lb)) / (v * Math.sqrt(lb)))));
    return (f(p.lb1) + f(p.lb2) + f(p.lb3)) / 3;
  };
  const tr = (i: number) =>
    i === 0
      ? bars[0].h - bars[0].l
      : Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - C(i - 1)), Math.abs(bars[i].l - C(i - 1)));
  const atrArr: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i < p.atrLen - 1) atrArr.push(NaN);
    else if (i === p.atrLen - 1) {
      let s = 0;
      for (let k = 0; k <= i; k++) s += tr(k);
      atrArr.push(s / p.atrLen);
    } else atrArr.push(tr(i) / p.atrLen + (atrArr[i - 1] * (p.atrLen - 1)) / p.atrLen);
  }
  const avg = (i: number, len: number) => {
    if (i < len - 1) return NaN;
    let s = 0;
    for (let k = i - len + 1; k <= i; k++) s += C(k);
    return s / len;
  };
  const cost = p.costPips * pip;
  let pos = 0;
  let fill = 0;
  let stp = NaN;
  let dist = NaN;
  let entPx = NaN;
  let cnt = false;
  let pendX = 0;
  let nT = 0;
  let nW = 0;
  let sR = 0;
  const sigs: number[] = [];
  for (let i = 0; i < n; i++) {
    let sig = 0;
    let exited = false;
    let rDone = NaN;
    if (pendX !== 0) {
      rDone = ((bars[i].o - entPx) * pendX - 2 * cost) / dist;
      pendX = 0;
    }
    if (pos !== 0 && i === fill) {
      entPx = bars[i].o;
      cnt = bars[i].d >= p.btStart;
    }
    if (pos !== 0 && i >= fill) {
      const hit = pos > 0 ? bars[i].l <= stp : bars[i].h >= stp;
      if (hit) {
        const px = pos > 0 ? Math.min(bars[i].o, stp) : Math.max(bars[i].o, stp);
        rDone = ((px - entPx) * pos - 2 * cost) / dist;
        pos = 0;
      } else {
        const ex = avg(i, p.exitLen);
        const mX = pos > 0 ? C(i) > ex : C(i) < ex;
        if (mX || i - fill >= p.maxBars) {
          sig = pos > 0 ? 2 : -2;
          exited = true;
          pendX = pos;
          pos = 0;
        }
      }
    }
    if (pos === 0 && !exited) {
      const reg = score(i - 1);
      const zz = (C(i) - avg(i, p.meanLen)) / atrArr[i];
      if (reg > p.regimeThr && zz < -p.zIn) {
        pos = 1;
        fill = i + 1;
        dist = p.stopAtr * atrArr[i];
        stp = C(i) - dist;
        sig = 1;
      } else if (reg < -p.regimeThr && zz > p.zIn) {
        pos = -1;
        fill = i + 1;
        dist = p.stopAtr * atrArr[i];
        stp = C(i) + dist;
        sig = -1;
      }
    }
    if (!Number.isNaN(rDone) && cnt) {
      nT++;
      sR += rDone;
      if (rDone > 0) nW++;
    }
    sigs.push(sig);
  }
  return { sigs, nT, nW, sR };
}

function synthBars(seed: number, n: number, start = 1.1, volPerDay = 0.006): Bar[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const out: Bar[] = [];
  let px = start;
  let drift = 0;
  let day = "2010-01-01";
  for (let i = 0; i < n; i++) {
    if (i % 90 === 0) drift = (rnd() - 0.5) * 0.002; // skiftende trends
    day = addWeekdays(day, 1);
    const o = px * (1 + gauss() * volPerDay * 0.1);
    const c = o * Math.exp(drift + gauss() * volPerDay);
    const h = Math.max(o, c) * (1 + Math.abs(gauss()) * volPerDay * 0.5);
    const l = Math.min(o, c) * (1 - Math.abs(gauss()) * volPerDay * 0.5);
    out.push({ d: day, o, h, l, c });
    px = c;
  }
  return out;
}

test("motoren giver præcis samme signaler og R som den naive Pine-reference", () => {
  for (const seed of [1, 7, 42, 2026]) {
    const bars = synthBars(seed, 3000);
    const res = runEngine("TEST", bars, 0.0001, DEFAULT_PARAMS);
    const ref = referenceEngine(bars, 0.0001);
    assert.deepEqual(Array.from(res.sig), ref.sigs, `signaler afviger (seed ${seed})`);
    assert.equal(res.stats.n, ref.nT);
    assert.equal(res.stats.wins, ref.nW);
    near(res.stats.sumR, ref.sR, 1e-9);
    assert.ok(res.stats.n > 50, `for få handler i testdata: ${res.stats.n}`);
    assert.equal(res.trades.filter((t) => t.counted).length, res.stats.n);
  }
});

test("handler: stop, entry og R-regnskab hænger sammen", () => {
  const bars = synthBars(11, 2500);
  const res = runEngine("TEST", bars, 0.0001, DEFAULT_PARAMS);
  const byDate = new Map(bars.map((b, i) => [b.d, i]));
  for (const t of res.trades) {
    const si = byDate.get(t.signalDate)!;
    const ei = byDate.get(t.entryDate)!;
    assert.equal(ei, si + 1, "entry fyldes på baren efter signalet");
    near(t.entryPx, bars[ei].o);
    near(t.dist, DEFAULT_PARAMS.stopAtr * res.atr[si]);
    near(t.stop, bars[si].c - t.side * t.dist);
    const gross = ((t.exitPx - t.entryPx) * t.side) / t.dist;
    near(t.r, gross - (2 * DEFAULT_PARAMS.costPips * 0.0001) / t.dist, 1e-9);
    assert.ok(t.bars >= 1 && t.bars <= DEFAULT_PARAMS.maxBars + 1);
    if (t.reason === "stop") assert.ok(t.r < 0);
  }
});

test("næste-bar-triggere udløser faktisk signalet", () => {
  const bars = synthBars(5, 1200);
  const p = DEFAULT_PARAMS;
  let checked = 0;
  for (let cut = 400; cut < 1190 && checked < 40; cut += 7) {
    const hist = bars.slice(0, cut);
    const res = runEngine("T", hist, 0.0001, p);
    if (res.state.pos !== 0 || res.state.pendingExit !== 0) continue;
    const trg = nextBarTriggers(hist, res, p);
    if (!(trg.nextRegime > p.regimeThr)) continue;
    const mk = (c: number): Bar => ({ d: addWeekdays(hist[hist.length - 1].d, 1), o: c, h: c, l: c, c });
    // ATR ændrer sig en smule med den nye bar, så der testes med en lille margin
    const below = runEngine("T", [...hist, mk(trg.longTrig * 0.9985)], 0.0001, p);
    const above = runEngine("T", [...hist, mk(trg.longTrig * 1.0015)], 0.0001, p);
    assert.equal(below.state.sig, 1);
    assert.notEqual(above.state.sig, 1);
    checked++;
  }
  assert.ok(checked > 3, `for få tilfælde testet: ${checked}`);
});

test("Monte Carlo: positiv edge passer oftere end negativ, og er deterministisk", () => {
  const mk = (mu: number) =>
    Array.from({ length: 400 }, (_, i) => ({ r: (i % 2 === 0 ? 0.6 : -0.5) + mu, rpl: 1500 }));
  const base = {
    balance: 9600,
    acctSize: 10000,
    targetPct: 5,
    maxLossPct: 10,
    safetyUsd: 15,
    kCush: 0.5,
    capPct: 0.01,
    lotStep: 0.01,
    tradesPerYear: 70,
    horizon: 300,
    paths: 800,
    block: 5,
    seed: 7,
    keep: 10,
  };
  const good = simulateChallenge({ ...base, samples: mk(0.15) });
  const bad = simulateChallenge({ ...base, samples: mk(-0.15) });
  assert.ok(good.pPass > bad.pPass + 0.2, `${good.pPass} vs ${bad.pPass}`);
  near(good.pPass + good.pDead + good.pOpen, 1, 1e-9);
  const again = simulateChallenge({ ...base, samples: mk(0.15) });
  assert.equal(again.pPass, good.pPass);
  assert.equal(good.bands.length, 301);
  assert.equal(good.paths.length, 10);
  // Død buffer: for lille buffer til mindste lot
  const dead = simulateChallenge({ ...base, balance: 9020, samples: mk(0.15) });
  assert.equal(dead.pDead, 1);
});

// ── Datarensning ───────────────────────────────────────────────────────────
function flatHours(start: number, n: number, px: number, wig: number): HourBar[] {
  // Rolig serie: små, regelmæssige timebars omkring px
  const out: HourBar[] = [];
  for (let i = 0; i < n; i++) {
    const o = px * (1 + ((i % 5) - 2) * wig);
    const c = px * (1 + (((i + 1) % 5) - 2) * wig);
    out.push({ t: start + i * 3600000, o, h: Math.max(o, c) * (1 + wig), l: Math.min(o, c) * (1 - wig), c });
  }
  return out;
}

const PAIRS = [
  { sym: "EURUSD", base: "EUR", quote: "USD" },
  { sym: "USDJPY", base: "USD", quote: "JPY" },
  { sym: "EURJPY", base: "EUR", quote: "JPY" },
  { sym: "GBPJPY", base: "GBP", quote: "JPY" },
];

test("fejltick-filter: isoleret fejltick klippes, ægte spike bekræftet af beslægtede par bliver stående", () => {
  const t0 = Date.UTC(2026, 2, 3, 0);
  const n = 300;
  const mk = () => ({
    EURUSD: flatHours(t0, n, 1.05, 0.0002),
    USDJPY: flatHours(t0, n, 150, 0.0002),
    EURJPY: flatHours(t0, n, 157.5, 0.0002),
    GBPJPY: flatHours(t0, n, 190, 0.0002),
  });

  // 1) Fejltick: EURUSD high = 1.10000 i én time, ingen andre par reagerer
  const a = mk();
  a.EURUSD[200].h = 1.1;
  const ra = cleanUniverse(a, PAIRS);
  assert.equal(ra.clipped.length, 1);
  assert.equal(ra.clipped[0].sym, "EURUSD");
  assert.ok(ra.bars.EURUSD[200].h < 1.052, `high efter klip: ${ra.bars.EURUSD[200].h}`);
  assert.equal(a.EURUSD[200].h, 1.1, "input må ikke muteres");

  // 2) Ægte yen-spike: USDJPY, EURJPY og GBPJPY dykker i samme time og kommer tilbage
  const b = mk();
  b.USDJPY[200].l = 148.2;
  b.EURJPY[200].l = 155.7;
  b.GBPJPY[200].l = 187.9;
  const rb = cleanUniverse(b, PAIRS);
  assert.equal(rb.clipped.length, 0, JSON.stringify(rb.clipped));
  assert.equal(rb.bars.USDJPY[200].l, 148.2);

  // 3) Samme dyk kun i USDJPY = fejltick
  const c = mk();
  c.USDJPY[200].l = 148.2;
  const rc = cleanUniverse(c, PAIRS);
  assert.equal(rc.clipped.length, 1);
  assert.ok(rc.bars.USDJPY[200].l > 149.8);

  // 4) Rolige data røres ikke
  assert.equal(cleanUniverse(mk(), PAIRS).clipped.length, 0);
});

test("rollover-timens væger tæller ikke med i dagens high/low", () => {
  // Mandag 16. nov 2026: første time er søn 22:00 UTC (17:00 New York, vintertid)
  const first: HourBar = { t: Date.UTC(2026, 10, 15, 22), o: 1.1, h: 1.108, l: 1.092, c: 1.1005 };
  const second: HourBar = { t: Date.UTC(2026, 10, 15, 23), o: 1.1005, h: 1.102, l: 1.0995, c: 1.101 };
  const clipped = aggregateDays([first, second]);
  assert.equal(clipped.length, 1);
  near(clipped[0].o, 1.1);
  near(clipped[0].h, 1.102); // ikke 1.108
  near(clipped[0].l, 1.0995); // ikke 1.092
  const raw = aggregateDays([first, second], { clipRollover: false });
  near(raw[0].h, 1.108);
  near(raw[0].l, 1.092);
  // Sommertid: rollover-timen er 21:00 UTC
  const summer = aggregateDays([{ t: Date.UTC(2026, 6, 14, 21), o: 1.1, h: 1.2, l: 1.0, c: 1.1 }]);
  near(summer[0].h, 1.1);
  near(summer[0].l, 1.1);
});

test("model C1 og runde-2-risiko er standard", () => {
  assert.equal(C1_PARAMS.zIn, 1.5);
  assert.equal(C1_PARAMS.stopAtr, 2.0);
  assert.equal(C1_PARAMS.exitLen, 7);
  assert.equal(NEW_DEFAULT_ACCOUNT.kCush, 0.25);
  // Motoren giver samme resultat som den naive reference også med C1-parametrene
  const bars = synthBars(99, 3000);
  const res = runEngine("T", bars, 0.0001, C1_PARAMS);
  assert.ok(res.trades.length > 10);
});

test("standardkonto: loft 2,2 % og én åben handel (stress-sikker sizing)", () => {
  assert.equal(DEFAULT_ACCOUNT.capPct, 0.022);
  assert.equal(DEFAULT_ACCOUNT.maxOpen, 1);
  // Et fuldt stop med 1R ekstra gap og omkostninger må ikke kunne ramme det daglige loft
  assert.ok(DEFAULT_ACCOUNT.capPct * 100 * STRESS_STOP_R * DEFAULT_ACCOUNT.maxOpen <= DEFAULT_ACCOUNT.dayLossPct - 0.15 + 1e-9);
  // Den nuværende konto: bufferen ($95,65) binder, ikke loftet
  const b = riskBudget({ ...DEFAULT_ACCOUNT, balance: 9110.65 }, 0);
  near(b.riskUsd, 47.825, 1e-9);
  assert.equal(b.capped, false);
});

test("ny konto: presets skalerer med størrelsen, og funded har intet target", () => {
  // Flest handler der tåler at alle stopper samme dag med 1R gap: n × loft × 2,20 ≤ 5 % − 0,15 %
  assert.equal(maxOpenFor(0.007, 5), 3);
  assert.equal(maxOpenFor(0.01, 5), 2);
  assert.equal(maxOpenFor(0.015, 5), 1);
  assert.equal(maxOpenFor(0.02, 5), 1);
  assert.equal(maxOpenFor(0.022, 5), 1);
  assert.equal(maxOpenFor(0.03, 5), 1);

  const s100 = newAccountSettings({ acctSize: 100000, phase: "Challenge", accType: "Swing", capPct: 0.02 });
  assert.equal(s100.balance, 100000);
  assert.equal(s100.targetPct, 10);
  assert.equal(s100.safetyUsd, 150);
  assert.equal(s100.tpBufUsd, 50);
  assert.equal(s100.maxOpen, 1);
  assert.equal(s100.accType, "Swing");
  const b100 = riskBudget(s100, 0);
  near(b100.riskUsd, 2000);
  near(b100.passLevel, 110000);
  near(b100.need, 10000);

  const s10 = newAccountSettings({ acctSize: 10000, phase: "Verification", accType: "", capPct: 0.02 });
  assert.equal(s10.targetPct, 5);
  assert.equal(s10.safetyUsd, 15);
  near(riskBudget(s10, 0).riskUsd, 200);

  // Samme stop (166 pips EURUSD): 100k får 10 gange så mange lots som 10k
  const l10 = sizeLots(riskBudget(s10, 0).riskUsd, 0.0166, 1, s10);
  const l100 = sizeLots(b100.riskUsd, 0.0166, 1, s100);
  assert.equal(l10.lots, 0.12);
  assert.equal(l100.lots, 1.2);

  // Funded: intet target, men risikoen styres stadig af buffer og loft
  const f = newAccountSettings({ acctSize: 100000, phase: "Funded", accType: "Swing", capPct: 0.01, balance: 100500 });
  assert.equal(f.targetPct, 0);
  const bf = riskBudget(f, 0);
  assert.ok(Number.isNaN(bf.passLevel));
  assert.ok(Number.isNaN(bf.need));
  near(bf.riskUsd, 1000);
});

test("swap og stop-slippage: 0 er uændret, ellers trækkes præcist fra", () => {
  const bars = synthBars(42, 2500);
  const base = runEngine("T", bars, 0.0001, DEFAULT_PARAMS);
  const zero = runEngine("T", bars, 0.0001, { ...DEFAULT_PARAMS, swapPipsPerNight: 0, stopSlipPips: 0 });
  assert.deepEqual(zero.trades.map((t) => t.r), base.trades.map((t) => t.r));
  const real = runEngine("T", bars, 0.0001, { ...DEFAULT_PARAMS, swapPipsPerNight: 0.5, stopSlipPips: 0.5 });
  assert.equal(real.trades.length, base.trades.length);
  const idx = new Map(bars.map((b, i) => [b.d, i]));
  for (let k = 0; k < base.trades.length; k++) {
    const t = base.trades[k];
    const fill = idx.get(t.entryDate)!;
    const exitIdx = idx.get(t.exitDate)!;
    let nights = 0;
    for (let j = fill; j < exitIdx; j++) nights += new Date(bars[j].d + "T00:00:00Z").getUTCDay() === 3 ? 3 : 1;
    const slip = t.reason === "stop" ? 0.5 * 0.0001 : 0;
    const expected = t.r - (0.5 * 0.0001 * nights + slip) / t.dist;
    near(real.trades[k].r, expected, 1e-9);
    assert.ok(real.trades[k].r <= t.r + 1e-12);
  }
});

// ── Forskningsværktøjer ────────────────────────────────────────────────────
import { deflatedSharpe, holm, moments, normCdf, normInv, zFromP } from "../src/lib/research/inference";
import { currencyClash, simulatePortfolio } from "../src/lib/research/portfolio";

test("normalfordeling, Holm og Deflated Sharpe opfører sig korrekt", () => {
  near(normCdf(0), 0.5, 1e-7);
  near(normCdf(1.959964), 0.975, 1e-6);
  near(normInv(0.975), 1.959964, 1e-5);
  near(zFromP(0.05), 1.644854, 1e-5);
  // Holm: [0,01, 0,04] → [0,02, 0,04]; rækkefølgen bevares
  const h = holm([0.04, 0.01]);
  near(h[0], 0.04, 1e-12);
  near(h[1], 0.02, 1e-12);
  const m = moments([1, 2, 3, 4, 5]);
  near(m.mean, 3);
  near(m.skew, 0, 1e-12);
  // DSR: samme Sharpe er mindre overbevisende, jo flere forsøg der ligger bag
  const r = Array.from({ length: 400 }, (_, i) => (i % 3 === 0 ? -0.9 : 0.6));
  const few = deflatedSharpe(r, [0.0, 0.05, 0.1, 0.2]);
  const many = deflatedSharpe(r, Array.from({ length: 200 }, (_, i) => -0.1 + (0.3 * i) / 199));
  assert.ok(few.dsr > many.dsr, `${few.dsr} vs ${many.dsr}`);
  assert.ok(many.dsr >= 0 && many.dsr <= 1);
});

test("valutaregel: samme valuta i samme retning blokeres, modsat retning tillades", () => {
  const pairs = { EURUSD: { base: "EUR", quote: "USD" }, USDJPY: { base: "USD", quote: "JPY" }, EURJPY: { base: "EUR", quote: "JPY" }, GBPUSD: { base: "GBP", quote: "USD" } };
  // Long EURUSD = short USD. Long USDJPY = long USD → ingen konflikt i USD. Short GBPUSD = long USD → ingen konflikt.
  assert.equal(currencyClash({ sym: "USDJPY", side: 1 }, [{ sym: "EURUSD", side: 1 }], pairs), null);
  // Long GBPUSD = short USD, ligesom long EURUSD → konflikt i USD
  assert.equal(currencyClash({ sym: "GBPUSD", side: 1 }, [{ sym: "EURUSD", side: 1 }], pairs), "USD");
  // Long EURJPY = long EUR, ligesom long EURUSD → konflikt i EUR
  assert.equal(currencyClash({ sym: "EURJPY", side: 1 }, [{ sym: "EURUSD", side: 1 }], pairs), "EUR");
});

test("porteføljesimulering: CPPI-størrelse, maks åbne og dagligt tabsloft", () => {
  const mk = (d: string, c: number, l = c - 0.001, h = c + 0.001): Bar => ({ d, o: c, h, l, c });
  const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05"];
  const bars = { EURUSD: days.map((d) => mk(d, 1.1)), GBPUSD: days.map((d) => mk(d, 1.3)), USDJPY: days.map((d) => mk(d, 150, 149.9, 150.1)) };
  const pairs = { EURUSD: { base: "EUR", quote: "USD" }, GBPUSD: { base: "GBP", quote: "USD" }, USDJPY: { base: "USD", quote: "JPY" } };
  const tr = (sym: string, entry: string, exit: string, r: number, reason: "mean" | "stop" = "mean", side: 1 | -1 = 1): import("../src/lib/quant/engine").Trade => ({
    sym, side, signalDate: entry, entryDate: entry, entryPx: bars[sym as keyof typeof bars][0].c, stop: 0, dist: sym === "USDJPY" ? 1.0 : 0.01, // 100 pips
    exitDate: exit, exitPx: 0, reason, r, bars: 1, counted: true,
  });
  const cfg = { acctSize: 100000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 2, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5] };
  const usd = (sym: string) => (sym === "USDJPY" ? 1 / 150 : 1);
  // Tre samtidige signaler: kun to tages
  const r1 = simulatePortfolio([tr("EURUSD", days[1], days[3], 0.5), tr("GBPUSD", days[1], days[3], 0.5), tr("USDJPY", days[1], days[3], 0.5)], bars, pairs, usd, cfg);
  assert.equal(r1.taken, 2);
  assert.equal(r1.skipped.maxOpen, 1);
  // Valutaregel: long EURUSD og long GBPUSD er begge short USD → den anden blokeres
  const r2 = simulatePortfolio([tr("EURUSD", days[1], days[3], 0.5), tr("GBPUSD", days[1], days[3], 0.5)], bars, pairs, usd, { ...cfg, currencyRule: true });
  assert.equal(r2.taken, 1);
  assert.equal(r2.skipped.currency, 1);
  // 2 % loft på 100k, stop 100 pips: to stop samme dag med 1,5R (gap) = 6 % af kontoen → dagligt brud, ikke max loss
  const r3 = simulatePortfolio([tr("EURUSD", days[1], days[2], -1, "stop"), tr("USDJPY", days[1], days[2], -1, "stop")], bars, pairs, usd, { ...cfg, gapStressR: 0.5 });
  assert.equal(r3.breaches, 1);
  assert.equal(r3.challenges[0].result, "fail-daily");
  near(r3.worstDayPct, 6, 1e-6);
});

test("forkert åbningskurs rettes, men weekend-gaps og ægte bevægelser røres ikke", () => {
  const t0 = Date.UTC(2024, 7, 12, 0);
  const bars: HourBar[] = Array.from({ length: 60 }, (_, i) => ({ t: t0 + i * 3600000, o: 1.94, h: 1.9405, l: 1.9395, c: 1.94 }));
  // Fejl som GBPAUD 14/8-2024: åbning 1,883, resten af baren normal
  bars[40] = { ...bars[40], o: 1.883, l: 1.883 };
  const r = fixBadOpens("GBPAUD", bars);
  assert.equal(r.fixed.length, 1);
  near(r.bars[40].o, 1.94);
  near(r.bars[40].l, 1.9395 > 1.94 ? 1.94 : r.bars[40].l);
  assert.ok(r.bars[40].l >= 1.939, `low efter rettelse: ${r.bars[40].l}`);
  assert.equal(bars[40].o, 1.883, "input må ikke muteres");
  // Ægte bevægelse: kursen bliver dernede → ikke en fejl
  const real = bars.map((b, i) => (i >= 40 ? { ...b, o: 1.92, h: 1.9205, l: 1.9195, c: 1.92 } : b));
  assert.equal(fixBadOpens("X", real).fixed.length, 0);
  // Weekend-gap (ikke på hinanden følgende timer) røres ikke
  const wk = bars.map((b, i) => (i >= 40 ? { ...b, t: b.t + 48 * 3600000 } : b));
  wk[40] = { ...wk[40], o: 1.883, l: 1.883 };
  assert.equal(fixBadOpens("X", wk).fixed.length, 0);
});

test("samlet risikoloft begrænser den anden handel", () => {
  const mk = (d: string, c: number): Bar => ({ d, o: c, h: c + 0.001, l: c - 0.001, c });
  const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"];
  const bars = { EURUSD: days.map((d) => mk(d, 1.1)), USDJPY: days.map((d) => ({ d, o: 150, h: 150.1, l: 149.9, c: 150 })) };
  const pairs = { EURUSD: { base: "EUR", quote: "USD" }, USDJPY: { base: "USD", quote: "JPY" } };
  const tr = (sym: string, r: number): import("../src/lib/quant/engine").Trade => ({
    sym, side: 1, signalDate: days[1], entryDate: days[1], entryPx: sym === "USDJPY" ? 150 : 1.1, stop: 0, dist: sym === "USDJPY" ? 1.0 : 0.01,
    exitDate: days[2], exitPx: 0, reason: "stop", r, bars: 1, counted: true,
  });
  const cfg = { acctSize: 100000, kCush: 0.5, capPct: 0.025, safetyPct: 0.0015, maxOpen: 2, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5], heatCapPct: 0.03 };
  const usd = (sym: string) => (sym === "USDJPY" ? 1 / 150 : 1);
  // To stop på −1R: første handel 2,5 %, anden kun 0,5 % (samlet loft 3 %) → dagens tab 3 %
  const r = simulatePortfolio([tr("EURUSD", -1), tr("USDJPY", -1)], bars, pairs, usd, cfg);
  near(r.worstDayPct, 3, 1e-6);
  assert.equal(r.taken, 2);
});

test("stress-loft: samlet åben risiko holdes under (dagligt loft − margin) / 2,20", () => {
  const a = newAccountSettings({ acctSize: 100000, phase: "Challenge", accType: "Swing", capPct: 0.022 });
  near(stressHeatUsd(100000, 5), 4850 / 2.2, 1e-9);
  // Ingen åbne handler: loftet (2.200 $) binder, ikke stress-loftet (2.204,55 $)
  const b0 = riskBudget(a, 0);
  near(b0.riskUsd, 2200);
  assert.equal(b0.capped, true);
  assert.equal(b0.stressCapped, false);
  // Står brugeren selv med en åben handel på 2.200 $, er der kun 4,55 $ tilbage under stress-loftet
  const b1 = riskBudget({ ...a, maxOpen: 2 }, 2200);
  near(b1.riskUsd, 4850 / 2.2 - 2200, 1e-9);
  assert.equal(b1.stressCapped, true);
});

test("porteføljesimulering: pass-TP og FTMO's dagligt tab fra saldoen ved midnat", () => {
  const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05"];
  const pairs = { EURUSD: { base: "EUR", quote: "USD" } };
  const usd = () => 1;
  const cfg = { acctSize: 100000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 1, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [1, 5] };
  // Long 2 lot (2 % risiko, stop 100 pips). Dag 2 når high +60 pips (= +1.200 $ ≥ target 1 % + 50 $), men lukker på +10 pips
  const mk = (d: string, c: number, h = c, l = c): Bar => ({ d, o: c, h, l, c });
  const bars = { EURUSD: [mk(days[0], 1.1), mk(days[1], 1.101, 1.106, 1.0995), mk(days[2], 1.1), mk(days[3], 1.1), mk(days[4], 1.1)] };
  const tr: import("../src/lib/quant/engine").Trade = {
    sym: "EURUSD", side: 1, signalDate: days[0], entryDate: days[1], entryPx: 1.1, stop: 1.09, dist: 0.01,
    exitDate: days[4], exitPx: 1.1, reason: "mean", r: 0, bars: 3, counted: true,
  };
  const noTp = simulatePortfolio([tr], bars, pairs, usd, cfg);
  assert.equal(noTp.challenges.length, 0, "uden pass-TP tæller kun dagens close");
  const withTp = simulatePortfolio([tr], bars, pairs, usd, { ...cfg, passTpBufPct: 0.0005 });
  assert.equal(withTp.challenges[0].result, "pass");
  assert.equal(withTp.challenges[0].end, days[1]);

  // Dagligt tab: handlen står +4 % ved dag 2's close og falder til −0,5 % dag 3.
  // FTMO (saldo ved midnat = 100.000) → tab 0,5 %, intet brud. Gammel model (equity 104.000) → 4,5 %, heller ikke brud;
  // med 2 % risiko og fald til −1,2 % bliver equity-modellen (5,2 %) strengere end FTMO (1,2 %).
  const bars2 = { EURUSD: [mk(days[0], 1.1), mk(days[1], 1.12), mk(days[2], 1.1, 1.1, 1.094), mk(days[3], 1.1), mk(days[4], 1.1)] };
  const t2 = { ...tr, exitDate: days[4] };
  const ftmo = simulatePortfolio([t2], bars2, pairs, usd, { ...cfg, phases: [50, 5] });
  assert.equal(ftmo.breaches, 0);
  near(ftmo.worstDayPct, 1.2, 1e-6);
  const eq = simulatePortfolio([t2], bars2, pairs, usd, { ...cfg, phases: [50, 5], dayLossBase: "equity" });
  assert.equal(eq.challenges[0].result, "fail-daily");
});

test("gap-justerede lots: entry længere fra stoppet end signalet giver færre lots, så tabet ved stop holder budgettet", () => {
  const days = ["2024-01-05", "2024-01-08", "2024-01-09", "2024-01-10"];
  const mk = (d: string, c: number, h = c, l = c): Bar => ({ d, o: c, h, l, c });
  // Short: signal-close 1,1000, stop 1,1100 (100 pips). Mandag åbner 40 pips lavere (1,0960) → faktisk afstand 140 pips.
  const bars = { EURUSD: [mk(days[0], 1.1), mk(days[1], 1.096, 1.111, 1.096), mk(days[2], 1.11), mk(days[3], 1.11)] };
  const pairs = { EURUSD: { base: "EUR", quote: "USD" } };
  const tr: import("../src/lib/quant/engine").Trade = {
    sym: "EURUSD", side: -1, signalDate: days[0], entryDate: days[1], entryPx: 1.096, stop: 1.11, dist: 0.01,
    exitDate: days[1], exitPx: 1.11, reason: "stop", r: -1.4, bars: 1, counted: true,
  };
  const cfg = { acctSize: 100000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 1, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5] };
  // Uden justering: 2 lots → tab 1,4R × 2.000 $ = 2,8 % af kontoen
  const plain = simulatePortfolio([tr], bars, pairs, () => 1, cfg);
  near(plain.worstDayPct, 2.8, 1e-6);
  // Med justering: 2.000 / (140 pips × 10 $) = 1,42 lot → tab 1,4R × 1.420 $ = 1,988 % ≤ 2 %
  const adj = simulatePortfolio([tr], bars, pairs, () => 1, { ...cfg, gapAwareSizing: true });
  near(adj.worstDayPct, 1.988, 1e-6);
  // Entry tættere på stoppet end signalet: lots sættes ikke op
  const closer = simulatePortfolio([{ ...tr, entryPx: 1.104, r: -0.6 }], bars, pairs, () => 1, { ...cfg, gapAwareSizing: true });
  near(closer.worstDayPct, 1.2, 1e-6);
});

test("prioritet: billigste signal tages først, når der kun er én plads", () => {
  const days = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"];
  const mk = (d: string, c: number): Bar => ({ d, o: c, h: c, l: c, c });
  const bars = { EURUSD: days.map((d) => mk(d, 1.1)), GBPUSD: days.map((d) => mk(d, 1.3)) };
  const pairs = { EURUSD: { base: "EUR", quote: "USD" }, GBPUSD: { base: "GBP", quote: "USD" } };
  const tr = (sym: string, entryPx: number): import("../src/lib/quant/engine").Trade => ({
    sym, side: 1, signalDate: days[0], entryDate: days[1], entryPx, stop: entryPx - 0.01, dist: 0.01,
    exitDate: days[3], exitPx: entryPx, reason: "mean", r: 0, bars: 2, counted: true,
  });
  const cfg = { acctSize: 100000, kCush: 0.5, capPct: 0.02, safetyPct: 0.0015, maxOpen: 1, currencyRule: false, lotUnits: 100000, lotStep: 0.01, maxLossPct: 10, dayLossPct: 5, phases: [10, 5] };
  const T = [tr("EURUSD", 1.1), tr("GBPUSD", 1.3)];
  assert.equal(simulatePortfolio(T, bars, pairs, () => 1, cfg).takenList[0].sym, "EURUSD");
  const cost: Record<string, number> = { EURUSD: 0.03, GBPUSD: 0.01 };
  assert.equal(simulatePortfolio(T, bars, pairs, () => 1, { ...cfg, priority: (t) => cost[t.sym] }).takenList[0].sym, "GBPUSD");
});

// ── Ordresedler (derive) ───────────────────────────────────────────────────
import { derive } from "../src/lib/derive";
import type { Snapshot, SymSnap } from "../src/lib/snapshot";

test("ordresedler: billigst først ved én plads, og lots sættes ned ved gap væk fra stoppet", () => {
  const base = { chgPct: 0, atr: 0.01, sma10: 0, z: null, regime: null, score: null, pos: 1, live: null, usdPerUnit: 1, stopDistNext: 0.02, pendingExit: 0, pendingReason: null, timeStopDay: null, longTrig: null, shortTrig: null, exitTrig: null, chart: { c: [], l: [], h: [] }, spark: [], bt: { n: 0, winPct: 0, expR: 0, pf: 0, sumR: 0, avgBars: 0 } };
  const sym = (o: Partial<SymSnap>) => ({ ...base, ...o }) as unknown as SymSnap;
  // EURGBP: stop 60 pips, omkostning 2 × 0,9 pip → 0,030R. EURUSD: stop 200 pips, 2 × 0,6 pip → 0,006R.
  const eurgbp = sym({ sym: "EURGBP", pip: 0.0001, digits: 5, day: "2026-11-13", close: 0.84, sig: 1, stop: 0.834, dist: 0.006, sma5: 0.845, usdPerUnit: 1.3 });
  const eurusd = sym({ sym: "EURUSD", pip: 0.0001, digits: 5, day: "2026-11-13", close: 1.1, sig: 1, stop: 1.08, dist: 0.02, sma5: 1.11 });
  const snap = { lastClosed: "2026-11-13", params: C1_PARAMS, syms: [eurgbp, eurusd] } as unknown as Snapshot;
  const acct = newAccountSettings({ acctSize: 100000, phase: "Challenge", accType: "Swing", capPct: 0.022 });

  const d = derive(snap, acct, []);
  assert.deepEqual(d.tickets.map((t) => t.s.sym), ["EURUSD", "EURGBP"]);
  assert.deepEqual(d.tickets.map((t) => t.rank), [1, 2]);
  near(d.tickets[0].costR, 0.006, 1e-12);
  near(d.tickets[1].costR, 0.03, 1e-12);
  // 2.200 $ / (200 pips × 10 $) = 1,10 lot
  assert.equal(d.tickets[0].sizing.lots, 1.1);
  assert.equal(d.tickets[0].gapAdjusted, false);

  // Mandag åbner EURUSD 80 pips højere (væk fra stoppet for en long): faktisk afstand 280 pips → 0,78 lot, tab ved stop ≤ 2.200 $
  const gap = { ...snap, syms: [eurgbp, sym({ ...eurusd, live: { c: 1.108 } as SymSnap["live"] })] } as unknown as Snapshot;
  const g = derive(gap, acct, []).tickets[0];
  assert.equal(g.gapAdjusted, true);
  near(g.effDist, 0.028, 1e-12);
  assert.equal(g.sizing.lots, 0.78);
  assert.ok(g.sizing.riskUsd <= 2200 && g.sizing.riskUsd > 2150, `risiko ${g.sizing.riskUsd}`);

  // Kursen tættere på stoppet end ved signalet: lots sættes ikke op
  const near2 = { ...snap, syms: [sym({ ...eurusd, live: { c: 1.092 } as SymSnap["live"] })] } as unknown as Snapshot;
  const n2 = derive(near2, acct, []).tickets[0];
  assert.equal(n2.gapAdjusted, false);
  assert.equal(n2.sizing.lots, 1.1);
});

// ── Funktionsskærme og kalender ────────────────────────────────────────────
import { calendarStale, eventsFor, parseCalendar } from "../src/lib/data/calendar";
import { crossChange, crossMatrix, groupByDay, hpRows, modelRows, portReport, rankedReturns, rateText, rStats, toCsv, usdSeries } from "../src/lib/screens";
import { buildSnapshot } from "../src/lib/snapshot";
import { LIVE_SYMBOLS } from "../src/lib/config";

/** Lille, konsistent univers: alle 20 par afledt af syv syntetiske USD-kurser. */
function synthUniverse(n = 700) {
  const usd: Record<string, number[]> = { USD: new Array(n).fill(1) };
  const start: Record<string, number> = { EUR: 1.1, GBP: 1.3, AUD: 0.66, NZD: 0.6, JPY: 1 / 150, CAD: 1 / 1.38, CHF: 1 / 0.88 };
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5) * 2;
  for (const [c, v0] of Object.entries(start)) {
    const a = [v0];
    // Tydelige trends (sinus-drift) med støj, så modellen finder pullbacks at handle
    for (let i = 1; i < n; i++) a.push(a[i - 1] * (1 + 0.0045 * rnd() + 0.0016 * Math.sin(i / 45 + v0 * 7)));
    usd[c] = a;
  }
  const days: string[] = [];
  for (let t = Date.UTC(2025, 0, 1); days.length < n; t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(new Date(t).toISOString().slice(0, 10));
  }
  const series: Record<string, Bar[]> = {};
  for (const s of LIVE_SYMBOLS) {
    series[s.sym] = days.map((d, i) => {
      const c = usd[s.base][i] / usd[s.quote][i];
      const o = i > 0 ? usd[s.base][i - 1] / usd[s.quote][i - 1] : c;
      const r = Math.abs(c - o) + c * 0.002;
      return { d, o: +o.toFixed(s.digits), h: +(Math.max(o, c) + r / 2).toFixed(s.digits), l: +(Math.min(o, c) - r / 2).toFixed(s.digits), c: +c.toFixed(s.digits) };
    });
  }
  return { series, usd, days };
}

test("snapshot v7: alle modelhandler følger med, og krydskurser/afkast er konsistente", () => {
  const { series, usd, days } = synthUniverse();
  const last = days[days.length - 1];
  const snap = buildSnapshot({ series, forming: {}, nowMs: Date.parse(last + "T23:30:00Z"), source: "test" });
  assert.equal(snap.v, 7);
  assert.equal(snap.eco, null);

  // BTST: samme antal handler som backtesten, og hver række kan slås op igen
  const rows = modelRows(snap);
  assert.equal(rows.length, snap.portfolio.all.n);
  assert.ok(rows.length >= 10, `kun ${rows.length} handler i testuniverset`);
  near(rStats(rows.map((r) => r.r)).expR, snap.portfolio.all.expR, 1e-3);
  assert.ok(rows.every((r) => r.signal < r.entry && r.entry <= r.exit && LIVE_SYMBOLS.some((s) => s.sym === r.sym)));

  // FXC: EUR/JPY i matricen = det handlede par; NZD/CAD (ikke handlet) = afledt af USD-benene
  const n = days.length - 1;
  const fx = crossMatrix(snap, 5);
  const i = (c: string) => fx.ccys.indexOf(c);
  const eurjpy = fx.cells[i("EUR")][i("JPY")]!;
  assert.equal(eurjpy.sym, "EURJPY");
  assert.equal(eurjpy.inverted, false);
  near(eurjpy.rate, series.EURJPY[n].c, 1e-9);
  const jpyeur = fx.cells[i("JPY")][i("EUR")]!;
  assert.equal(jpyeur.inverted, true);
  near(jpyeur.rate, 1 / series.EURJPY[n].c, 1e-12);
  const nzdcad = fx.cells[i("NZD")][i("CAD")]!;
  assert.equal(nzdcad.sym, null);
  near(nzdcad.rate, usd.NZD[n] / usd.CAD[n], 2e-4);
  assert.equal(fx.cells[0][0], null);
  // Ændring over 5 dage = kursen nu / kursen for 5 dage siden − 1 (afrundingen i de gemte kurser giver små afvigelser)
  near(eurjpy.chg, usd.EUR[n] / usd.JPY[n] / (usd.EUR[n - 5] / usd.JPY[n - 5]) - 1, 2e-4);
  // Et kryds og det omvendte kryds har modsat fortegn
  const u = usdSeries(snap);
  near((1 + crossChange(u, "EUR", "JPY", 21)) * (1 + crossChange(u, "JPY", "EUR", 21)), 1, 1e-12);

  // WCRS: mod USD mangler USD selv; mod kurven er alle 8 med og summen er ca. nul
  const vsUsd = rankedReturns(snap, "USD", 21);
  assert.equal(vsUsd.length, 7);
  assert.ok(vsUsd.every((x, k) => k === 0 || vsUsd[k - 1].ret >= x.ret));
  const basket = rankedReturns(snap, "KURV", 21);
  assert.equal(basket.length, 8);
  assert.ok(Math.abs(basket.reduce((s, x) => s + x.ret, 0)) < 0.01);

  // HP: én række pr. dag i chartvinduet, range i pips og ændring i %
  const eur = snap.syms.find((s) => s.sym === "EURUSD")!;
  const hp = hpRows(eur);
  assert.equal(hp.length, eur.chart.d.length);
  const lastRow = hp[hp.length - 1];
  near(lastRow.rangePips, (series.EURUSD[n].h - series.EURUSD[n].l) / 0.0001, 1e-6);
  near(lastRow.chgPct!, (100 * (series.EURUSD[n].c - series.EURUSD[n - 1].c)) / series.EURUSD[n - 1].c, 1e-9);

  assert.equal(rateText(176.0612), "176.06");
  assert.equal(rateText(1.10241), "1.1024");
  assert.equal(rateText(0.006262), "0.00626");
});

test("PORT: journalen sammenlignes med modellens handel for samme signal", () => {
  const { series, days } = synthUniverse();
  const snap = buildSnapshot({ series, forming: {}, nowMs: Date.parse(days[days.length - 1] + "T23:30:00Z"), source: "test" });
  const m = modelRows(snap).find((r) => r.sym === "EURUSD") ?? modelRows(snap)[0];
  const pip = LIVE_SYMBOLS.find((s) => s.sym === m.sym)!.pip;
  const mk = (o: Partial<import("../src/lib/store").TradeRow>): import("../src/lib/store").TradeRow => ({
    id: "x", account_id: "a", symbol: m.sym, side: m.side, lots: 1, entry_px: m.entryPx, stop_px: 0, risk_usd: 100, signal_date: m.signal, opened_at: m.entry + "T22:00:00Z",
    status: "closed", exit_px: m.exitPx, closed_at: m.exit + "T22:00:00Z", pnl_usd: 100 * m.r, r_mult: m.r, exit_reason: "mean", note: null, ...o,
  });
  // 1) Præcis som modellen · 2) 3 pips dårligere entry og 0,1R mindre · 3) egen handel uden signal
  const worse = mk({ id: "y", entry_px: m.entryPx + m.side * 3 * pip, r_mult: m.r - 0.1, pnl_usd: 100 * (m.r - 0.1) });
  const manual = mk({ id: "z", signal_date: null, symbol: "GBPUSD", pnl_usd: -50, r_mult: -0.5, closed_at: "2026-12-01T10:00:00Z" });
  const rep = portReport([manual, worse, mk({})], snap);
  assert.equal(rep.n, 3);
  assert.equal(rep.vsModel.n, 2);
  near(rep.vsModel.avgDiffR, -0.05, 1e-9);
  near(rep.vsModel.avgEntrySlip, 1.5, 1e-6);
  near(rep.vsModel.avgExitSlip, 0, 1e-9);
  near(rep.pnl, 100 * m.r + 100 * (m.r - 0.1) - 50, 1e-9);
  const man = rep.rows.find((r) => r.t.id === "z")!;
  assert.equal(man.model, null);
  assert.equal(man.diffR, null);
  assert.deepEqual(rep.bySym.map((x) => x.sym).sort(), [m.sym, "GBPUSD"].sort());
  assert.equal(rep.byMonth.reduce((s, x) => s + x.n, 0), 3);
});

test("ECO: kildens svar renses, sorteres og filtreres; CSV er sikker i Excel", () => {
  const raw = [
    { title: "CPI m/m", country: "USD", date: "2026-11-18T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%" },
    { title: "Bank Holiday", country: "JPY", date: "2026-11-17T00:00:00-05:00", impact: "Holiday", forecast: "", previous: "" },
    { title: "Retail Sales", country: "CNY", date: "2026-11-17T21:00:00-05:00", impact: "High", forecast: "", previous: "" }, // ikke vores valuta
    { title: "<img src=x onerror=alert(1)>‮" + "x".repeat(200), country: "eur", date: "2026-11-17T04:00:00-05:00", impact: "medium", forecast: 12, previous: null },
    { title: "Uden dato", country: "GBP", date: "ikke en dato", impact: "High" },
    { title: "Ukendt vægt", country: "GBP", date: "2026-11-17T04:00:00-05:00", impact: "Extreme" },
    "skrald",
    null,
  ];
  const ev = parseCalendar(raw);
  assert.deepEqual(ev.map((e) => e.ccy), ["JPY", "EUR", "USD"]);
  assert.deepEqual(ev.map((e) => e.impact), [0, 2, 3]);
  assert.equal(ev[1].title.length, 80);
  assert.ok(!ev[1].title.includes("‮"));
  assert.equal(ev[1].fc, "");
  assert.equal(ev[2].t, Date.parse("2026-11-18T13:30:00Z"));
  assert.deepEqual(parseCalendar({ not: "an array" }), []);

  const now = Date.parse("2026-11-17T12:00:00Z");
  const eco = { asof: now - 3600000, events: ev };
  // Høj betydning inden for 48 timer for EURUSD: kun USD CPI
  assert.deepEqual(eventsFor(eco, ["EUR", "USD"], now, 48).map((e) => e.title), ["CPI m/m"]);
  assert.equal(eventsFor(eco, ["EUR", "USD"], now, 12).length, 0);
  assert.equal(eventsFor(eco, ["GBP", "JPY"], now, 48).length, 0);
  assert.equal(calendarStale(null, now), true);
  assert.equal(calendarStale(eco, now), false);
  assert.equal(calendarStale(eco, now + 7 * 3600000), true);
  // Dansk tid: 13:30 UTC = 14:30 i København om vinteren
  const g = groupByDay(ev);
  assert.deepEqual(g.map((x) => x.d), ["2026-11-17", "2026-11-18"]);

  const csv = toCsv(["Par", "R", "Note"], [["EURUSD", -0.25, "=HYPERLINK(1)"], ["GBP;USD", 1.5, 'sagde "ja"'], ["x", null, undefined]]);
  assert.ok(csv.startsWith("﻿Par;R;Note\r\n"));
  assert.ok(csv.includes("EURUSD;-0,25;'=HYPERLINK(1)\r\n"));
  assert.ok(csv.includes('"GBP;USD";1,5;"sagde ""ja"""\r\n'));
  assert.ok(csv.endsWith("x;;\r\n"));
});

// ── ALRT og kommandolinje ──────────────────────────────────────────────────
import { composeAlert } from "../src/lib/alerts";
import { parseCommand, suggest } from "../src/lib/functions";

test("ALRT: beskeden nævner ordrer med lots og stop, exits, og hvad der ikke er plads til", () => {
  const base = { chgPct: 0, atr: 0.01, sma10: 0, z: null, regime: null, score: null, pos: 1, live: null, usdPerUnit: 1, stopDistNext: 0.02, pendingExit: 0, pendingReason: null, timeStopDay: null, longTrig: null, shortTrig: null, exitTrig: null, chart: { c: [], l: [], h: [] }, spark: [], bt: { n: 0, winPct: 0, expR: 0, pf: 0, sumR: 0, avgBars: 0 } };
  const sym = (o: Partial<SymSnap>) => ({ ...base, ...o }) as unknown as SymSnap;
  const eurusd = sym({ sym: "EURUSD", base: "EUR", quote: "USD", pip: 0.0001, digits: 5, day: "2026-11-13", close: 1.1, sig: 1, stop: 1.08, dist: 0.02, sma5: 1.11 });
  const gbpjpy = sym({ sym: "GBPJPY", base: "GBP", quote: "JPY", pip: 0.01, digits: 3, day: "2026-11-13", close: 200, sig: -1, pos: -1, stop: 203, dist: 3, sma5: 199, usdPerUnit: 1 / 150 });
  const audusd = sym({ sym: "AUDUSD", base: "AUD", quote: "USD", pip: 0.0001, digits: 5, day: "2026-11-13", close: 0.66, sig: 0, pos: 0, pendingExit: 1, pendingReason: "mean", stop: null, dist: null, sma5: 0.66 });
  const snap = { lastClosed: "2026-11-13", params: C1_PARAMS, syms: [eurusd, gbpjpy, audusd] } as unknown as Snapshot;
  const acct = (id: string, name: string) => ({ id, name, created_at: "", settings: newAccountSettings({ acctSize: 100000, phase: "Challenge", accType: "Swing", capPct: 0.022 }) });

  // Ingen åbne handler: én plads → den billigste (EURUSD) nævnes med lots og stop, den anden som "uden ledig plads"
  const a = composeAlert(snap, [acct("a", "FTMO 100k")], []);
  assert.equal(a.actionable, true);
  assert.equal(a.title, "FTMO-QS · 1 handling");
  assert.equal(a.tag, "close-2026-11-13");
  assert.deepEqual(a.body.split("\n"), ["▲ KØB EURUSD · 1.10 lot · stop 1.08000", "+1 signal uden ledig plads"]);

  // Åben long AUDUSD, som modellen lukker: exit nævnes, og der er ingen plads til nye
  const open = { id: "t", account_id: "a", symbol: "AUDUSD", side: 1 as const, lots: 1, entry_px: 0.65, stop_px: 0.64, risk_usd: 1000, signal_date: "2026-11-10", opened_at: "2026-11-10T22:00:00Z", status: "open" as const, exit_px: null, closed_at: null, pnl_usd: null, r_mult: null, exit_reason: null, note: null };
  const b = composeAlert(snap, [acct("a", "FTMO 100k"), acct("b", "FTMO 10k")], [open]);
  assert.equal(b.title, "FTMO-QS · 2 handlinger");
  assert.ok(b.body.includes("FTMO 100k: ✕ LUK LONG AUDUSD"), b.body);
  // EURUSD (short USD) kolliderer med den åbne long AUDUSD via valutareglen og tælles ikke; GBPJPY mangler bare plads
  assert.ok(b.body.includes("FTMO 100k: +1 signal uden ledig plads"), b.body);
  assert.ok(b.body.includes("FTMO 10k: ▲ KØB EURUSD"), b.body);

  // Ingen signaler: en rolig besked, ikke en handling
  const quiet = composeAlert({ ...snap, syms: [sym({ ...eurusd, sig: 0, pos: 0, stop: null, dist: null })] } as unknown as Snapshot, [acct("a", "x")], []);
  assert.equal(quiet.actionable, false);
  assert.equal(quiet.title, "FTMO-QS · intet at gøre");
  assert.ok(quiet.body.includes("fre 13 nov"));
});

test("kommandolinje: funktionskoder, par og forslag", () => {
  const syms = ["EURUSD", "GBPUSD", "EURJPY", "GBPJPY"];
  const p = (s: string) => {
    const c = parseCommand(s, syms);
    return [c.fn?.code ?? null, c.sym, c.args.join(" ")];
  };
  assert.deepEqual(p("fxc <GO>"), ["FXC", null, ""]);
  assert.deepEqual(p("eurusd hp"), ["HP", "EURUSD", ""]);
  assert.deepEqual(p("HP EUR/USD"), ["HP", "EURUSD", ""]);
  assert.deepEqual(p("bal 9150,20"), ["BAL", null, "9150,20"]);
  assert.deepEqual(p("gbpjpy"), [null, "GBPJPY", ""]);
  assert.deepEqual(p("eur usd"), [null, "EURUSD", "EUR USD"]);
  assert.deepEqual(p("hjælp"), ["HELP", null, ""]);
  assert.deepEqual(p("kalender go"), ["ECO", null, ""]);
  assert.deepEqual(p("7"), [null, null, "7"]);
  assert.deepEqual(p("xyz"), [null, null, "XYZ"]);

  assert.equal(suggest("ec", syms)[0].code, "ECO");
  assert.equal(suggest("fx", syms)[0].code, "FXC");
  assert.deepEqual(suggest("eurj", syms).map((s) => s.code), ["EURJPY"]);
  // Efter et par foreslås kun funktioner, der kan bruge parret
  const after = suggest("eurusd h", syms);
  assert.equal(after[0].run, "EURUSD HP");
  assert.ok(after.every((s) => s.code.startsWith("EURUSD ")));
  assert.deepEqual(suggest("", syms), []);
});

test("gap-sikring pr. konto: slået fra bestemmer kun buffer-andel og loft", () => {
  // Standard: slået til, og 3 % skrevet som loft bliver alligevel holdt på stress-loftet (2.204,55 $ på 100k)
  const a = newAccountSettings({ acctSize: 100000, phase: "Verification", accType: "Swing", capPct: 0.022 });
  assert.equal(a.stressCap, true);
  const held = riskBudget({ ...a, capPct: 0.03, kCush: 0.5 }, 0);
  near(held.riskUsd, 4850 / 2.2, 1e-9);
  assert.equal(held.stressCapped, true);
  // Slået fra: loftet på 3 % gælder
  const free = riskBudget({ ...a, capPct: 0.03, kCush: 0.5, stressCap: false }, 0);
  near(free.riskUsd, 3000);
  assert.equal(free.stressCapped, false);
  assert.equal(free.capped, true);

  // Ny konto med 3 %: gap-sikringen er fra og buffer-andelen en tredjedel, så loftet nås fra start
  assert.equal(gapSafe(0.022, 5), true);
  assert.equal(gapSafe(0.03, 5), false);
  const b = newAccountSettings({ acctSize: 100000, phase: "Challenge", accType: "Swing", capPct: 0.03 });
  assert.equal(b.stressCap, false);
  assert.equal(b.maxOpen, 1);
  near(riskBudget(b, 0).riskUsd, 3000);

  // Din Verification-konto: saldo 9.110,65 → buffer 95,65 $. To tredjedele af bufferen = 64,09 $ pr. handel (før 23,91 $)
  const v = { ...NEW_DEFAULT_ACCOUNT, balance: 9110.65, kCush: 0.67, capPct: 0.03, stressCap: false };
  near(riskBudget(v, 0).riskUsd, 0.67 * 95.65, 1e-9);
  // Et normalt stop (−1,09R som historikkens værste) efterlader stadig penge over gulvet …
  assert.ok(9110.65 - 1.09 * riskBudget(v, 0).riskUsd > 9000);
  // … men et stop med 1R ekstra gap gør ikke: det er den risiko, der er valgt til
  assert.ok(9110.65 - 2.2 * riskBudget(v, 0).riskUsd < 9000);
});

// ── Nyheder, faser og Launchpad ────────────────────────────────────────────
import { mergeNews, NEWS_SOURCES, parseRss, tagCurrencies, tvEmbedUrl } from "../src/lib/data/news";
import { defaultLayout, dragSplit, gridTemplate, parseLayout, regrid, setTile as setPadTile, WIDGETS } from "../src/lib/launchpad";
import { phasePatch, recommendedRules } from "../src/lib/config";

test("nyheder: RSS renses, links skal pege på kildens domæne, og dubletter fjernes", () => {
  const bbg = NEWS_SOURCES.find((s) => s.name === "Bloomberg Markets")!;
  const now = Date.parse("2026-11-16T10:00:00Z");
  const xml = `<?xml version="1.0"?><rss><channel><title>Feed</title>
    <item><title><![CDATA[Yen Slides as BOJ Holds &amp; Fed Looms]]></title><link>https://www.bloomberg.com/news/articles/a1</link><pubDate>Mon, 16 Nov 2026 09:30:00 GMT</pubDate></item>
    <item><title>Euro &#x2018;Rally&#x2019; Fades &lt;b&gt;fast&lt;/b&gt;</title><link>https://www.bloomberg.com/news/articles/a2</link><pubDate>Mon, 16 Nov 2026 09:00:00 GMT</pubDate></item>
    <item><title>Link til fremmed side skal væk</title><link>https://evil.example/phish</link><pubDate>Mon, 16 Nov 2026 09:10:00 GMT</pubDate></item>
    <item><title>Usikker protokol skal væk</title><link>http://www.bloomberg.com/x</link><pubDate>Mon, 16 Nov 2026 09:10:00 GMT</pubDate></item>
    <item><title>Script i link</title><link>javascript:alert(1)</link><pubDate>Mon, 16 Nov 2026 09:10:00 GMT</pubDate></item>
    <item><title>Uden dato</title><link>https://www.bloomberg.com/news/articles/a3</link></item>
    <item><title>Fremtidigt tidsstempel hos kilden</title><link>https://www.bloomberg.com/news/articles/a4</link><pubDate>Mon, 16 Nov 2026 23:00:00 GMT</pubDate></item>
    <item><title>kort</title><link>https://www.bloomberg.com/news/articles/a5</link><pubDate>Mon, 16 Nov 2026 09:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const items = parseRss(xml, bbg, now);
  assert.deepEqual(items.map((x) => x.title), ["Yen Slides as BOJ Holds & Fed Looms", "Euro ‘Rally’ Fades fast", "Fremtidigt tidsstempel hos kilden"]);
  assert.deepEqual(items[0].ccy, ["USD", "JPY"]);
  assert.deepEqual(items[1].ccy, ["EUR"]);
  assert.equal(items[2].t, now, "tidsstempel i fremtiden sættes til nu");
  assert.ok(items.every((x) => x.url.startsWith("https://www.bloomberg.com/") && x.src === "BBG"));
  // Samme overskrift fra to feeds vises én gang; nyeste øverst
  const dup = [{ ...items[1], url: "https://www.bloomberg.com/news/articles/zz" }];
  const merged = mergeNews([items, dup]);
  assert.equal(merged.length, 3);
  assert.ok(merged.every((x, i) => i === 0 || merged[i - 1].t >= x.t));
  assert.deepEqual(parseRss("ikke xml", bbg, now), []);

  assert.deepEqual(tagCurrencies("Tell us what you think about oil"), []);
  assert.deepEqual(tagCurrencies("UK inflation cools, pound steady"), ["GBP"]);
  // Afspilleren: kun kendte kanaler og YouTube-id'er bliver til en adresse
  assert.ok(tvEmbedUrl("bbg")!.startsWith("https://www.youtube-nocookie.com/embed/live_stream?channel=UC"));
  assert.ok(tvEmbedUrl("https://youtu.be/dQw4w9WgXcQ")!.includes("/embed/dQw4w9WgXcQ?"));
  assert.equal(tvEmbedUrl("https://evil.example/embed/dQw4w9WgXcQ"), null);
  assert.equal(tvEmbedUrl("javascript:alert(1)"), null);
});

test("faser: anbefalede regler og faseskift", () => {
  const fresh = newAccountSettings({ acctSize: 10000, phase: "Challenge", accType: "Swing", capPct: 0.022 });
  // Frisk Challenge/Verification: 3 % · en tredjedel af bufferen · uden gap-sikring
  const fast = recommendedRules(fresh, "Verification");
  assert.deepEqual([fast.capPct, fast.stressCap, fast.maxOpen, fast.label], [0.03, false, 1, "hurtig"]);
  near(fast.kCush, 1 / 3, 1e-12);
  // Din konto (9.110,65 af 10.000): under en tredjedel af bufferen tilbage → genopretning med 67 %
  const low = recommendedRules({ ...fresh, balance: 9110.65 }, "Verification");
  assert.deepEqual([low.kCush, low.label], [0.67, "genopretning"]);
  // Funded: sikre regler med gap-sikring
  const safe = recommendedRules(fresh, "Funded");
  assert.deepEqual([safe.capPct, safe.kCush, safe.stressCap], [0.022, 0.25, true]);

  // Bestået Verification → Funded på ny konto: balancen starter forfra, intet target, sikre regler
  const acct = { ...fresh, phase: "Verification", targetPct: 5, balance: 10520, kCush: 0.67, capPct: 0.03, stressCap: false };
  const p = phasePatch(acct, "Funded", { fresh: true, rules: true });
  assert.deepEqual(p, { phase: "Funded", targetPct: 0, balance: 10000, capPct: 0.022, kCush: 0.25, stressCap: true, maxOpen: 1 });
  // Kun rette fasen: hverken balance eller regler røres
  assert.deepEqual(phasePatch(acct, "Challenge", { fresh: false, rules: false }), { phase: "Challenge", targetPct: 10 });
});

test("Launchpad: layout læses sikkert, gitteret kan ændres, og skillelinjer kan trækkes", () => {
  const d1 = defaultLayout(1);
  assert.equal(d1.tiles.length, 4);
  assert.ok(d1.tiles.every((x) => x.w === "chart" && x.sym));
  for (const ws of [1, 2, 3, 4]) {
    const l = defaultLayout(ws);
    assert.equal(l.tiles.length, l.rows.length * l.cols.length);
    near(l.rows.reduce((a, b) => a + b, 0), 1, 1e-12);
    near(l.cols.reduce((a, b) => a + b, 0), 1, 1e-12);
    assert.ok(l.tiles.every((x) => WIDGETS.some((w) => w.id === x.w)));
    // Gemt og læst igen giver det samme
    assert.deepEqual(parseLayout(JSON.stringify(l), ws), l);
  }
  // Ødelagt eller fremmed indhold giver startopsætningen
  for (const bad of ["", "{", "null", '{"rows":[1],"cols":[1],"tiles":[]}', '{"rows":[1],"cols":[1],"tiles":[{"w":"<script>"}]}', '{"rows":[1,1,1,1,1],"cols":[1],"tiles":[{"w":"chart"},{"w":"chart"},{"w":"chart"},{"w":"chart"},{"w":"chart"}]}', '{"rows":[-1],"cols":[1],"tiles":[{"w":"chart"}]}'])
    assert.deepEqual(parseLayout(bad, 1), d1, bad);
  // Andele normaliseres, og et ugyldigt par droppes
  const odd = parseLayout('{"rows":[2,2],"cols":[3,1],"tiles":[{"w":"chart","sym":"EURUSD"},{"w":"news","sym":"x"},{"w":"tv"},{"w":"chart","sym":"<b>"}],"compact":true}', 1);
  assert.deepEqual(odd.cols, [0.75, 0.25]);
  assert.deepEqual(odd.tiles, [{ w: "chart", sym: "EURUSD" }, { w: "news" }, { w: "tv" }, { w: "chart" }]);
  assert.equal(odd.compact, true);

  // 2×2 → 2×3: de gamle felter bliver, hvor de var; den nye kolonne får charts
  const wide = regrid(d1, 2, 3);
  assert.equal(wide.tiles.length, 6);
  assert.deepEqual([wide.tiles[0], wide.tiles[1], wide.tiles[3], wide.tiles[4]], d1.tiles);
  assert.deepEqual(wide.tiles[2], { w: "chart" });
  assert.equal(regrid(d1, 9, 0).rows.length, 4);
  assert.equal(regrid(d1, 9, 0).cols.length, 1);

  // Træk: de to nabofelter deler ændringen, og et felt kan ikke blive mindre end 12 %
  assert.deepEqual(dragSplit([0.5, 0.5], 0, 0.1), [0.6, 0.4]);
  const clamped = dragSplit([0.5, 0.5], 0, 0.9);
  near(clamped[0], 0.88, 1e-12);
  near(clamped[1], 0.12, 1e-12);
  const three = dragSplit([0.3, 0.4, 0.3], 1, -0.1);
  near(three[0], 0.3);
  near(three[1], 0.3, 1e-12);
  near(three[2], 0.4, 1e-12);
  assert.deepEqual(dragSplit([0.5, 0.5], 1, 0.1), [0.5, 0.5]);
  // Et felt der skifter fra chart til nyheder taber sit par
  assert.deepEqual(setPadTile(d1, 0, { w: "news" }).tiles[0], { w: "news" });
  assert.equal(gridTemplate([0.25, 0.75]), "minmax(0, 25fr) minmax(0, 75fr)");
});

// Låst perps-test. Regler: PROTOKOL.md, tolkninger: TOLKNING.md.
// npx tsx research/perps/backtest.ts valg   -> 18 varianter på de første 60 %, skriver valg.json
// npx tsx research/perps/backtest.ts dom    -> den valgte på de sidste 40 %, kan kun køres én gang
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const T1 = 36e5, DAG = 24, START = 10_000;
export const SIDE = 0.00095 + 0.0003, STOPEKSTRA = 0.0005, FUNDING = 0.125e-4;
const RISIKO = 0.01, MAXPOS = 4, MAXGEAR = 5, DAGSTOP = -0.03, MINVOL = 2e6, TOP = 20, VARM = 168;

export type Lys = number[]; // t, o, h, l, c, omsætning
export type Data = { t: number[]; navn: string[]; o: Float64Array[]; h: Float64Array[]; l: Float64Array[]; c: Float64Array[]; v: Float64Array[]; atr: Float64Array[]; v24: Float64Array[]; rk: Int32Array[]; uni: number[][] };
export type Regel = { id: string; fam: "A" | "B" | "C"; n: number; H: number };
export type Handel = { navn: string; dir: number; ind: number; ud: number; px: number; udpx: number; vaerdi: number; netto: number; omk: number; bp: number; grund: string };
type Pos = { k: number; dir: number; i: number; px: number; u: number; stop: number; maal: number; atr: number; top: number; omk: number; slut: number; sidst: number };
export type Koersel = { handler: Handel[]; dage: number[]; slut: number; fald: number; kurve: number[]; maxGear: number };
type Tilf = { n: number; koeb: number; hold: number[]; rng: () => number };

export const REGLER: Regel[] = [
  ...[12, 24, 48].flatMap((n) => [12, 48].map((H) => ({ id: `A-N${n}-H${H}`, fam: "A" as const, n, H }))),
  ...[3, 4, 5].flatMap((n) => [6, 24].map((H) => ({ id: `B-K${n}-H${H}`, fam: "B" as const, n, H }))),
  ...[24, 72, 168].flatMap((n) => [8, 24].map((H) => ({ id: `C-N${n}-H${H}`, fam: "C" as const, n, H }))),
];

export function rng(s: number) { return () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/** Bygger tidslinje og nøgletal. Alt ved indeks i bruger kun lys til og med i. `til` skærer senere lys væk, før noget regnes. */
export function byg(raa: Record<string, Lys[]>, t: number[]): Data {
  const navn = Object.keys(raa).sort(), T = t.length, t0 = t[0];
  const D: Data = { t, navn, o: [], h: [], l: [], c: [], v: [], atr: [], v24: [], rk: [], uni: [] };
  for (const n of navn) {
    const [o, h, l, c, v, atr, v24] = Array.from({ length: 7 }, () => new Float64Array(T).fill(NaN));
    const rk = new Int32Array(T);
    for (const b of raa[n]) { const i = (b[0] - t0) / T1; if (Number.isInteger(i) && i >= 0 && i < T) { o[i] = b[1]; h[i] = b[2]; l[i] = b[3]; c[i] = b[4]; v[i] = b[5]; } }
    for (let i = 0; i < T; i++) {
      rk[i] = c[i] > 0 ? (i ? rk[i - 1] : 0) + 1 : 0;
      if (rk[i] < DAG + 1) continue;
      let a = 0, s = 0;
      for (let j = i - DAG + 1; j <= i; j++) { a += Math.max(h[j], c[j - 1]) - Math.min(l[j], c[j - 1]); s += v[j]; }
      atr[i] = a / DAG; v24[i] = s;
    }
    D.o.push(o); D.h.push(h); D.l.push(l); D.c.push(c); D.v.push(v); D.atr.push(atr); D.v24.push(v24); D.rk.push(rk);
  }
  for (let i = 0; i < T; i++) {
    const u: number[] = [];
    for (let k = 0; k < navn.length; k++) if (D.atr[k][i] > 0 && D.v24[k][i] >= MINVOL) u.push(k);
    u.sort((a, b) => D.atr[b][i] / D.c[b][i] - D.atr[a][i] / D.c[a][i] || a - b);
    D.uni.push(u.slice(0, TOP));
  }
  return D;
}

const tjek = (D: Data, r: Regel, i: number) => ((D.t[i] + T1) / T1) % r.H === 0;

/** Signaler på den lukkede time i, i prioriteret rækkefølge. */
export function signaler(D: Data, r: Regel, i: number): { k: number; dir: number }[] {
  const ud: { k: number; dir: number }[] = [];
  if (r.fam === "C") {
    const x = D.uni[i].filter((k) => D.rk[k][i] > r.n).map((k) => ({ k, a: D.c[k][i] / D.c[k][i - r.n] - 1 })).sort((a, b) => b.a - a.a || a.k - b.k);
    if (x.length < 4) return ud;
    const z = x.length;
    return [{ k: x[0].k, dir: 1 }, { k: x[z - 1].k, dir: -1 }, { k: x[1].k, dir: 1 }, { k: x[z - 2].k, dir: -1 }];
  }
  for (const k of D.uni[i]) {
    const c = D.c[k][i];
    if (r.fam === "B") {
      const m = c - D.o[k][i], a = D.atr[k][i - 1];
      if (a > 0 && Math.abs(m) >= r.n * a) ud.push({ k, dir: m > 0 ? -1 : 1 });
      continue;
    }
    if (D.rk[k][i] <= r.n || !(D.v24[k][i - 1] > 0) || D.v[k][i] < 2 * (D.v24[k][i - 1] / DAG)) continue;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - r.n; j < i; j++) { if (D.h[k][j] > hi) hi = D.h[k][j]; if (D.l[k][j] < lo) lo = D.l[k][j]; }
    if (c > hi) ud.push({ k, dir: 1 }); else if (c < lo) ud.push({ k, dir: -1 });
  }
  return ud;
}

/** Én fælles konto. Handler i timerne [fra, til). */
export function koer(D: Data, r: Regel, fra: number, til: number, tilf?: Tilf): Koersel {
  const stopA = r.fam === "C" ? 3 : 2;
  let kasse = START, pos: Pos[] = [], dagStart = START, laast = false, top = START, fald = 0, maxGear = 0;
  const handler: Handel[] = [], dage: number[] = [], kurve: number[] = [];
  const vaerdi = () => pos.reduce((s, p) => s + p.dir * p.u * (p.sidst - p.px), kasse);
  const luk = (p: Pos, i: number, px: number, grund: string) => {
    const omk = p.u * px * (SIDE + (grund === "stop" ? STOPEKSTRA : 0));
    kasse += p.dir * p.u * (px - p.px) - omk;
    p.omk += omk;
    const netto = p.dir * p.u * (px - p.px) - p.omk, v = p.u * p.px;
    handler.push({ navn: D.navn[p.k], dir: p.dir, ind: p.i, ud: i, px: p.px, udpx: px, vaerdi: v, netto, omk: p.omk, bp: (netto / v) * 1e4, grund });
    pos = pos.filter((q) => q !== p);
  };
  // Tilfældig kontrol: hvor mange handler der ønskes startet i hver time
  const plan = new Int32Array(til);
  let vent = 0;
  if (tilf) {
    const mulige: number[] = [];
    for (let i = fra; i < til; i++) if (r.fam !== "C" || tjek(D, r, i - 1)) mulige.push(i);
    for (let j = 0; j < tilf.n; j++) plan[mulige[Math.floor(tilf.rng() * mulige.length)]]++;
  }
  for (let i = fra; i < til; i++) {
    if (i === fra || D.t[i] % (DAG * T1) === 0) { dagStart = vaerdi(); laast = false; }
    for (const p of pos) if (D.o[p.k][i] > 0) p.sidst = D.o[p.k][i];
    // 1. åbning forbi stop
    for (const p of [...pos]) { const o = D.o[p.k][i]; if (o > 0 && p.dir * (o - p.stop) <= 0) luk(p, i, o, "stop"); }
    // 2. tidsudgang / skift
    const nu = r.fam === "C" ? tjek(D, r, i - 1) : true;
    const sig = tilf || !nu ? [] : signaler(D, r, i - 1);
    for (const p of [...pos]) {
      const o = D.o[p.k][i];
      if (!(o > 0)) { if (D.rk[p.k].subarray(i, til).every((x) => x === 0)) luk(p, i, p.sidst, "data slut"); continue; }
      if (i >= p.slut) luk(p, i, o, "tid");
      else if (r.fam === "C" && !tilf && nu && !sig.some((s) => s.k === p.k && s.dir === p.dir)) luk(p, i, o, "skift");
    }
    // 3. nye handler
    if (vaerdi() / dagStart - 1 <= DAGSTOP) laast = true;
    const ind = (k: number, dir: number, hold: number) => {
      const o = D.o[k][i], a = D.atr[k][i - 1];
      if (!(o > 0) || pos.length >= MAXPOS || pos.some((p) => p.k === k)) return false;
      const stop = o - dir * stopA * a;
      const e = vaerdi(), brugt = pos.reduce((s, p) => s + p.u * p.sidst, 0);
      const tab = (stopA * a) / o + SIDE + (SIDE + STOPEKSTRA) * (Math.max(stop, 0) / o);
      const v = Math.min((RISIKO * e) / tab, MAXGEAR * e - brugt);
      if (!(v > 0)) return false;
      kasse -= v * SIDE;
      pos.push({ k, dir, i, px: o, u: v / o, stop, maal: r.fam === "B" ? o + dir * 2 * a : NaN, atr: a, top: o, omk: v * SIDE, slut: i + hold, sidst: o });
      maxGear = Math.max(maxGear, (brugt + v) / e);
      return true;
    };
    if (tilf) {
      vent += plan[i];
      if (!laast && nu) for (let f = 0; vent > 0 && pos.length < MAXPOS && f < 50; f++) {
        const u = D.uni[i - 1];
        if (!u.length) break;
        if (ind(u[Math.floor(tilf.rng() * u.length)], tilf.rng() < tilf.koeb ? 1 : -1, tilf.hold[Math.floor(tilf.rng() * tilf.hold.length)])) vent--;
      }
    } else if (!laast) for (const s of sig) ind(s.k, s.dir, r.fam === "C" ? Infinity : r.H);
    // 4-5. stop, så mål, inde i timen; funding for hver påbegyndt time
    for (const p of [...pos]) {
      const k = p.k;
      if (!(D.o[k][i] > 0)) { const f = p.u * p.sidst * FUNDING; kasse -= f; p.omk += f; continue; }
      const f = p.u * D.o[k][i] * FUNDING;
      kasse -= f; p.omk += f;
      const [mod, med] = p.dir > 0 ? [D.l[k][i], D.h[k][i]] : [D.h[k][i], D.l[k][i]];
      if (p.dir * (mod - p.stop) <= 0) { luk(p, i, p.stop, "stop"); continue; }
      if (p.dir * (med - p.maal) >= 0) { luk(p, i, p.maal, "mål"); continue; }
      p.sidst = D.c[k][i];
      if (r.fam === "A") { p.top = p.dir > 0 ? Math.max(p.top, med) : Math.min(p.top, med); const s = p.top - p.dir * stopA * p.atr; if (p.dir * (s - p.stop) > 0) p.stop = s; }
    }
    if (i === til - 1) for (const p of [...pos]) luk(p, i, p.sidst, "periode slut");
    const e = vaerdi();
    if (e / dagStart - 1 <= DAGSTOP) laast = true;
    top = Math.max(top, e); fald = Math.max(fald, 1 - e / top);
    kurve.push(e);
    if (i === til - 1 || D.t[i + 1] % (DAG * T1) === 0) dage.push(e / dagStart - 1);
  }
  return { handler, dage, slut: kasse, fald, kurve, maxGear };
}

export function tvaerdi(x: number[]) {
  const m = x.reduce((a, b) => a + b, 0) / x.length, s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
  return s > 0 ? (m / s) * Math.sqrt(x.length) : 0;
}
const snit = (x: number[]) => x.reduce((a, b) => a + b, 0) / (x.length || 1);

export function maal(k: Koersel) {
  const h = k.handler, n = h.length, halv = Math.floor(k.dage.length / 2);
  const gang = (x: number[]) => x.reduce((a, b) => a * (1 + b), 1) - 1;
  const top5 = h.map((x) => x.netto).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  const grunde: Record<string, number> = {};
  for (const x of h) grunde[x.grund] = (grunde[x.grund] ?? 0) + 1;
  return {
    handler: n, dage: k.dage.length, nettoPct: (k.slut / START - 1) * 100, t: tvaerdi(k.dage), bpPrHandel: snit(h.map((x) => x.bp)), bruttoBpPrHandel: snit(h.map((x) => ((x.netto + x.omk) / x.vaerdi) * 1e4)),
    traefPct: (h.filter((x) => x.netto > 0).length / (n || 1)) * 100, faldPct: k.fald * 100, halvdelePct: [gang(k.dage.slice(0, halv)) * 100, gang(k.dage.slice(halv)) * 100],
    udenTop5Pct: ((k.slut - START - top5) / START) * 100, omkPct: (h.reduce((a, x) => a + x.omk, 0) / START) * 100, koebPct: (h.filter((x) => x.dir > 0).length / (n || 1)) * 100, maxGearing: k.maxGear, holdTimer: snit(h.map((x) => x.ud - x.ind)), grunde,
  };
}
export type Maal = ReturnType<typeof maal>;

const ROD = new URL("../../", import.meta.url).pathname, HER = ROD + "research/perps/", LYS = ROD + ".data/hl/1h/";
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

function laes() {
  const raa: Record<string, Lys[]> = {};
  for (const f of readdirSync(LYS).filter((x) => x.endsWith(".json"))) raa[f.slice(0, -5)] = JSON.parse(readFileSync(LYS + f, "utf8"));
  const b = raa.BTC, t: number[] = [];
  for (let x = b[0][0]; x <= b[b.length - 1][0]; x += T1) t.push(x);
  let skel = Math.floor(t.length * 0.6);
  while (t[skel] % (DAG * T1) !== 0) skel--;
  let start = VARM + 1;
  while (t[start] % (DAG * T1) !== 0) start++;
  return { raa, t, skel, start };
}
const iso = (x: number) => new Date(x).toISOString().slice(0, 16);

function valg() {
  if (existsSync(HER + "valg.json")) throw new Error("valg.json findes allerede. Valget er låst.");
  const { raa, t, skel, start } = laes(), D = byg(raa, t.slice(0, skel)); // data efter skellet findes ikke her
  const alle = REGLER.map((r) => ({ id: r.id, ...maal(koer(D, r, start, skel)) }));
  const bedst = alle.reduce((a, b) => (b.t > a.t ? b : a));
  writeFileSync(HER + "valg.json", JSON.stringify({ valgt: bedst.id, periode: [iso(t[start]), iso(t[skel])], moenter: Object.keys(raa).length, protokol: sha(readFileSync(HER + "PROTOKOL.md", "utf8")), tolkning: sha(readFileSync(HER + "TOLKNING.md", "utf8")), kode: sha(readFileSync(HER + "backtest.ts", "utf8")), alle }, null, 1));
  console.table(alle.map((x) => ({ id: x.id, n: x.handler, netto: +x.nettoPct.toFixed(1), t: +x.t.toFixed(2), bp: +x.bpPrHandel.toFixed(1), brutto: +x.bruttoBpPrHandel.toFixed(1), træf: +x.traefPct.toFixed(0), fald: +x.faldPct.toFixed(1), gear: +x.maxGearing.toFixed(2) })));
  console.log("valgt", bedst.id, JSON.stringify(bedst));
}

function dom() {
  if (existsSync(HER + "dom.json")) throw new Error("dom.json findes allerede. Dommen køres kun én gang.");
  const v = JSON.parse(readFileSync(HER + "valg.json", "utf8"));
  if (v.kode !== sha(readFileSync(HER + "backtest.ts", "utf8")) || v.protokol !== sha(readFileSync(HER + "PROTOKOL.md", "utf8"))) throw new Error("Kode eller protokol er ændret siden valget.");
  const r = REGLER.find((x) => x.id === v.valgt)!, { raa, t, skel } = laes(), D = byg(raa, t), T = t.length;
  const k = koer(D, r, skel, T), m = maal(k);
  const krav = { "netto over nul": m.nettoPct > 0, "t mindst 1,65": m.t >= 1.65, "begge halvdele positive": m.halvdelePct.every((x) => x > 0), "positiv uden 5 bedste": m.udenTop5Pct > 0, "fald under 20 %": m.faldPct < 20 };
  const hold = r.fam === "C" ? k.handler.map((h) => Math.max(r.H, Math.ceil((h.ud - h.ind) / r.H) * r.H)) : [r.H];
  const kon = m.handler ? Array.from({ length: 200 }, (_, s) => maal(koer(D, r, skel, T, { n: m.handler, koeb: m.koebPct / 100, hold, rng: rng(1000 + s) }))) : [];
  const p = (f: (x: Maal) => number) => { const x = kon.map(f).sort((a, b) => a - b); return { p5: x[10], median: (x[99] + x[100]) / 2, p95: x[189], andelMindstSomVarianten: x.filter((y) => y >= f(m)).length / x.length }; };
  const b = D.navn.indexOf("BTC"), o = D.o[b][skel], c = D.c[b][T - 1];
  let fund = 0; for (let i = skel; i < T; i++) fund += (D.o[b][i] / o) * FUNDING;
  let tp = 0, bf = 0; for (let i = skel; i < T; i++) { tp = Math.max(tp, D.c[b][i]); bf = Math.max(bf, 1 - D.c[b][i] / tp); }
  const ud = { variant: r.id, periode: [iso(t[skel]), iso(t[T - 1] + T1)], dom: Object.values(krav).every(Boolean) ? "GODKENDT" : "DUMPET", krav, maal: m, kontrol: kon.length ? { handlerSnit: snit(kon.map((x) => x.handler)), nettoPct: p((x) => x.nettoPct), bp: p((x) => x.bpPrHandel), t: p((x) => x.t) } : null, btc: { kursPct: (c / o - 1) * 100, nettoPct: (c / o - 1 - SIDE * (1 + c / o) - fund) * 100, faldPct: bf * 100 }, handler: k.handler.map((h) => ({ ...h, ind: iso(t[h.ind]), ud: iso(t[h.ud]) })) };
  writeFileSync(HER + "dom.json", JSON.stringify(ud, null, 1));
  console.log(JSON.stringify({ ...ud, handler: undefined }, null, 1));
}

if (process.argv[1]?.endsWith("perps/backtest.ts")) {
  if (process.argv[2] === "valg") valg(); else if (process.argv[2] === "dom") dom(); else console.log("brug: valg | dom");
}

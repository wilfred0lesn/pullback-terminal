// Låst trend-test på dage. Regler: PROTOKOL.md, tolkninger: TOLKNING.md.
// npx tsx research/trend/backtest.ts traening -> kun kontrol, data skåret af efter 31. dec 2021
// npx tsx research/trend/backtest.ts dom      -> 1. jan 2022 til sidste lukkede dag, kan kun køres én gang
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const DAG = 864e5, START = 10_000, OMK = 0.003, BAAND = 0.05, MAALVOL = 0.25, VOLDAGE = 90;
export const VINDUER = [5, 10, 20, 30, 60, 90, 150, 250, 360];

export type Lys = number[]; // t, o, h, l, c, omsætning
export type Data = { t: number[]; navn: string[]; o: Float64Array[]; h: Float64Array[]; l: Float64Array[]; c: Float64Array[]; ok: Uint8Array[]; start: number[]; inde: Int8Array[]; vol: Float64Array[] };
export type Handel = { navn: string; dag: number; antal: number; px: number; vaerdi: number; omk: number; vaegt: number; afvigelse: number; grund: string };
export type Koersel = { fra: number; til: number; kurve: number[]; dage: number[]; investeret: number[]; handler: Handel[]; slut: number };

const gyldig = (b: Lys) => b[1] > 0 && b[2] > 0 && b[3] > 0 && b[4] > 0 && b[3] <= b[2] && b[1] >= b[3] && b[1] <= b[2] && b[4] >= b[3] && b[4] <= b[2];

/** Antal købte vinduer ved hvert luk. Bruger kun lukkekurser til og med dagen selv. */
export function vinduer(c: Float64Array, s: number, N = VINDUER): Int8Array {
  const T = c.length, ud = new Int8Array(T);
  for (const n of N) {
    let inde = false, stop = 0;
    for (let i = s + n - 1; i < T; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - n + 1; j <= i; j++) { if (c[j] > hi) hi = c[j]; if (c[j] < lo) lo = c[j]; }
      const midt = (hi + lo) / 2;
      if (inde) { if (c[i] < stop) inde = false; else stop = Math.max(stop, midt); }
      else if (c[i] >= hi) { inde = true; stop = midt; }
      if (inde) ud[i]++;
    }
  }
  return ud;
}

/** 90 dages udsving (std af log-afkast, n−1) × √365 ved hvert luk. NaN før 91 lukkekurser. */
export function udsving(c: Float64Array, s: number): Float64Array {
  const T = c.length, ud = new Float64Array(T).fill(NaN);
  for (let i = s + VOLDAGE; i < T; i++) {
    let m = 0;
    for (let j = i - VOLDAGE + 1; j <= i; j++) m += Math.log(c[j] / c[j - 1]);
    m /= VOLDAGE;
    let v = 0;
    for (let j = i - VOLDAGE + 1; j <= i; j++) v += (Math.log(c[j] / c[j - 1]) - m) ** 2;
    ud[i] = Math.sqrt((v / (VOLDAGE - 1)) * 365);
  }
  return ud;
}

/** Daglig tidslinje fra første lys til sidste. Manglende eller ugyldige dage: forrige luk føres frem, ok = 0. */
export function byg(raa: Record<string, Lys[]>): Data {
  const navn = Object.keys(raa).sort();
  const t0 = Math.min(...navn.map((n) => raa[n][0][0])), t1 = Math.max(...navn.map((n) => raa[n].at(-1)![0]));
  const t: number[] = [];
  for (let x = t0; x <= t1; x += DAG) t.push(x);
  const T = t.length, D: Data = { t, navn, o: [], h: [], l: [], c: [], ok: [], start: [], inde: [], vol: [] };
  for (const n of navn) {
    const [o, h, l, c] = Array.from({ length: 4 }, () => new Float64Array(T).fill(NaN)), ok = new Uint8Array(T);
    for (const b of raa[n]) { const i = (b[0] - t0) / DAG; if (Number.isInteger(i) && i >= 0 && i < T && gyldig(b)) { o[i] = b[1]; h[i] = b[2]; l[i] = b[3]; c[i] = b[4]; ok[i] = 1; } }
    const s = ok.indexOf(1);
    for (let i = s + 1; i < T; i++) if (!ok[i]) o[i] = h[i] = l[i] = c[i] = c[i - 1];
    D.o.push(o); D.h.push(h); D.l.push(l); D.c.push(c); D.ok.push(ok); D.start.push(s);
    D.inde.push(vinduer(c, s)); D.vol.push(udsving(c, s));
  }
  return D;
}

/** Ønsket vægt pr. mønt ved luk i. */
export function vaegte(D: Data, i: number): number[] {
  const M = D.start.filter((s) => s >= 0 && s <= i).length;
  return D.navn.map((_, k) => {
    const v = D.vol[k][i];
    if (D.start[k] < 0 || i < D.start[k] || !(v >= 0)) return 0;
    return (1 / M) * (D.inde[k][i] / VINDUER.length) * Math.min(1, v > 0 ? MAALVOL / v : 1);
  });
}

/** Én konto med kun kontanter ved åbning af dag `fra`. Beslutning ved luk, handel på næste åbning. Alt sælges på luk af dag til−1. */
export function koer(D: Data, fra: number, til: number): Koersel {
  const K = D.navn.length, antal = new Float64Array(K), handler: Handel[] = [], kurve: number[] = [], dage: number[] = [], investeret: number[] = [];
  let kasse = START, ordre: ({ antal: number; vaegt: number; afvigelse: number } | null)[] = Array(K).fill(null);
  const vaerdi = (i: number) => antal.reduce((s, u, k) => (u ? s + u * D.c[k][i] : s), kasse); // mønter uden data endnu har kurs NaN
  const handl = (k: number, i: number, du: number, px: number, x: { vaegt: number; afvigelse: number }, grund: string) => {
    const omk = Math.abs(du) * px * OMK;
    kasse -= du * px + omk; antal[k] += du;
    handler.push({ navn: D.navn[k], dag: i, antal: du, px, vaerdi: du * px, omk, vaegt: x.vaegt, afvigelse: x.afvigelse, grund });
  };
  const beslut = (i: number) => {
    const e = vaerdi(i), w = vaegte(D, i);
    ordre = w.map((v, k) => {
      const c = D.c[k][i], maal = c > 0 ? (v * e) / c : 0, afv = (Math.abs(maal - antal[k]) * (c || 0)) / e;
      return (v === 0 && antal[k] > 0) || afv > BAAND ? { antal: maal, vaegt: v, afvigelse: afv } : null;
    });
  };
  if (fra > 0) beslut(fra - 1); // beslutning på historik før perioden; kontoen er stadig kun kontanter
  let forrige = START;
  for (let i = fra; i < til; i++) {
    // åbning: salg først, så køb uden at gå under nul i kontanter
    for (const salg of [true, false]) for (let k = 0; k < K; k++) {
      const x = ordre[k];
      if (!x || !D.ok[k][i]) continue;
      let du = x.antal - antal[k];
      if (du < 0 !== salg || du === 0) continue;
      const o = D.o[k][i];
      if (du > 0) du = Math.min(du, Math.max(0, kasse) / (o * (1 + OMK)));
      if (du !== 0) handl(k, i, du, o, x, du < 0 ? "salg" : "køb");
      ordre[k] = null;
    }
    if (i === til - 1) { for (let k = 0; k < K; k++) if (antal[k] !== 0) handl(k, i, -antal[k], D.c[k][i], { vaegt: 0, afvigelse: 0 }, "periode slut"); }
    else beslut(i);
    const e = vaerdi(i);
    investeret.push((e - kasse) / e);
    kurve.push(e); dage.push(e / forrige - 1); forrige = e;
  }
  return { fra, til, kurve, dage, investeret, handler, slut: kasse };
}

/** Køb og hold af kurven: lige dele på første åbning, rebalancering kun når en ny mønt kommer til. Samme omkostning. */
export function koebHold(D: Data, fra: number, til: number): Koersel {
  const K = D.navn.length, antal = new Float64Array(K), kurve: number[] = [], dage: number[] = [], investeret: number[] = [], handler: Handel[] = [];
  let kasse = START, forrige = START, antalMoenter = 0;
  for (let i = fra; i < til; i++) {
    const findes = D.start.map((s) => s >= 0 && s <= i), M = findes.filter(Boolean).length;
    if (M !== antalMoenter) {
      antalMoenter = M;
      const v = antal.reduce((s, u, k) => (u ? s + u * D.o[k][i] : s), kasse);
      for (const salg of [true, false]) for (let k = 0; k < K; k++) {
        if (!findes[k]) continue;
        let du = v / M / D.o[k][i] - antal[k];
        if (du < 0 !== salg || du === 0) continue;
        if (du > 0) du = Math.min(du, Math.max(0, kasse) / (D.o[k][i] * (1 + OMK)));
        const omk = Math.abs(du) * D.o[k][i] * OMK;
        kasse -= du * D.o[k][i] + omk; antal[k] += du;
        handler.push({ navn: D.navn[k], dag: i, antal: du, px: D.o[k][i], vaerdi: du * D.o[k][i], omk, vaegt: 1 / M, afvigelse: 0, grund: "kurv" });
      }
    }
    if (i === til - 1) for (let k = 0; k < K; k++) if (antal[k]) { const x = antal[k] * D.c[k][i]; kasse += x - Math.abs(x) * OMK; antal[k] = 0; }
    const e = antal.reduce((s, u, k) => (u ? s + u * D.c[k][i] : s), kasse);
    investeret.push((e - kasse) / e); kurve.push(e); dage.push(e / forrige - 1); forrige = e;
  }
  return { fra, til, kurve, dage, investeret, handler, slut: kasse };
}

export function tvaerdi(x: number[]) {
  const m = x.reduce((a, b) => a + b, 0) / x.length, s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
  return s > 0 ? (m / s) * Math.sqrt(x.length) : 0;
}
const gang = (x: number[]) => x.reduce((a, b) => a * (1 + b), 1) - 1;

export function maal(D: Data, k: Koersel) {
  const n = k.dage.length, aar = n / 365.25, halv = Math.floor(n / 2);
  let top = START, fald = 0;
  for (const e of k.kurve) { top = Math.max(top, e); fald = Math.max(fald, 1 - e / top); }
  const md = new Map<string, number[]>();
  k.dage.forEach((r, j) => { const m = new Date(D.t[k.fra + j]).toISOString().slice(0, 7); (md.get(m) ?? md.set(m, []).get(m)!).push(r); });
  const maaned = [...md.values()].map(gang);
  const ordrer = k.handler.filter((h) => h.grund !== "periode slut" && h.grund !== "kurv");
  return {
    periode: [new Date(D.t[k.fra]).toISOString().slice(0, 10), new Date(D.t[k.til - 1]).toISOString().slice(0, 10)], dage: n,
    nettoPct: (k.slut / START - 1) * 100, cagrPct: ((k.slut / START) ** (1 / aar) - 1) * 100, sharpe: tvaerdi(k.dage) / Math.sqrt(n) * Math.sqrt(365),
    faldPct: fald * 100, halvdelePct: [gang(k.dage.slice(0, halv)) * 100, gang(k.dage.slice(halv)) * 100],
    maaneder: maaned.length, maanedT: tvaerdi(maaned), handler: k.handler.length, handlerPrAar: ordrer.length / aar,
    tidInvesteretPct: (k.investeret.filter((x) => x > 1e-12).length / n) * 100, snitInvesteretPct: (k.investeret.reduce((a, b) => a + b, 0) / n) * 100,
    omkPct: (k.handler.reduce((a, h) => a + h.omk, 0) / START) * 100,
  };
}
export type Maal = ReturnType<typeof maal>;

const ROD = new URL("../../", import.meta.url).pathname, HER = ROD + "research/trend/", LYS = ROD + ".data/trend/";
const SKEL = Date.UTC(2022, 0, 1);
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const laes = () => Object.fromEntries(["BTC-USD", "ETH-USD", "SOL-USD"].map((p) => [p.slice(0, 3), JSON.parse(readFileSync(LYS + p + ".json", "utf8")) as Lys[]]));
const fingeraftryk = () => ({ protokol: sha(readFileSync(HER + "PROTOKOL.md", "utf8")), tolkning: sha(readFileSync(HER + "TOLKNING.md", "utf8")), kode: sha(readFileSync(HER + "backtest.ts", "utf8")) });
const vis = (navn: string, m: Maal) => console.log(navn, JSON.stringify(m));

function traening() {
  const raa = Object.fromEntries(Object.entries(laes()).map(([n, x]) => [n, x.filter((b) => b[0] < SKEL)]).filter(([, x]) => x.length)) as Record<string, Lys[]>;
  const D = byg(raa), T = D.t.length; // data efter 2021 findes ikke her
  const k = koer(D, 0, T), m = maal(D, k), b = maal(D, koebHold(D, 0, T));
  vis("strategi", m); vis("koebHold", b);
  writeFileSync(HER + "traening.json", JSON.stringify({ ...fingeraftryk(), strategi: m, koebHold: b, handler: k.handler.map((h) => ({ ...h, dag: new Date(D.t[h.dag]).toISOString().slice(0, 10) })) }, null, 1));
}

function dom() {
  if (existsSync(HER + "dom.json")) throw new Error("dom.json findes allerede. Dommen køres kun én gang.");
  const D = byg(laes()), T = D.t.length, fra = D.t.indexOf(SKEL);
  const k = koer(D, fra, T), m = maal(D, k), b = maal(D, koebHold(D, fra, T));
  const krav = { "netto over kontanter": m.nettoPct > 0, "Sharpe mindst 0,5": m.sharpe >= 0.5, "fald under halvdelen af køb og hold": m.faldPct < b.faldPct / 2, "begge halvdele positive": m.halvdelePct.every((x) => x > 0), "t mindst 1,65 på måneder": m.maanedT >= 1.65 };
  const ud = { ...fingeraftryk(), dom: Object.values(krav).every(Boolean) ? "GODKENDT" : "DUMPET", krav, strategi: m, koebHold: b, kontanter: { nettoPct: 0, faldPct: 0 }, handler: k.handler.map((h) => ({ ...h, dag: new Date(D.t[h.dag]).toISOString().slice(0, 10) })) };
  writeFileSync(HER + "dom.json", JSON.stringify(ud, null, 1));
  console.log(JSON.stringify({ ...ud, handler: undefined }, null, 1));
}

if (process.argv[1]?.endsWith("trend/backtest.ts")) {
  if (process.argv[2] === "traening") traening(); else if (process.argv[2] === "dom") dom(); else console.log("brug: traening | dom");
}

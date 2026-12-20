// Låst funding-høst-test. Regler: PROTOKOL.md, tolkninger: TOLKNING.md.
// npx tsx research/carry/backtest.ts info   -> dataspænd og skilledag (ingen resultater)
// npx tsx research/carry/backtest.ts valg   -> 8 varianter på de første 60 %, skriver valg.json
// npx tsx research/carry/backtest.ts dom    -> den valgte på de sidste 40 %, kan kun køres én gang, skriver dom.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const T1 = 36e5, DOEGN = 864e5, START = 10_000;
export const OMK = 2 * (0.00095 + 0.0003), TVANG = 1.45, MAXPOS = 4, HOLD = 6, MED_EFTER = 30;
export const MOENTER = ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX", "LINK", "ARB", "OP", "BNB", "LTC", "SUI"];

export type Raa = Record<string, { f: number[][]; d: number[][] }>; // f: [tid, fundingRate, premium], d: [t, o, h, l, c]
export type Data = {
  navn: string[]; H0: number; slut: number; start: number;
  rate: Float64Array[]; sum: Float64Array[]; prem: Float64Array[]; aab: Float64Array[]; kurs: Float64Array[]; hoej: Float64Array[]; foerste: number[];
};
export type Variant = { id: string; L: number; E: number; X: number };
export type Koersel = { kurve: number[]; funding: number[]; tvang: { navn: string; dag: number }[]; aabninger: number; lukninger: number; uden_lys: number; dage_med_pos: number };

export const VARIANTER: Variant[] = [3, 14].flatMap((L) => [0.15, 0.3].flatMap((E) => [0, E / 2].map((X) => ({ id: `L${L}-E${E * 100}-X${X * 100}`, L, E, X }))));

/**
 * Bygger tidslinjen. Timeslot h = timer siden H0 (UTC-midnat på børsens første dag), dag d = timeslot 24d.
 * `tilDag` skærer data af før noget regnes: rækker efter timeslot 24·tilDag og dagslys fra dag tilDag og frem findes ikke.
 */
export function byg(raa: Raa, tilDag = Infinity): Data {
  const navn = Object.keys(raa).filter((n) => raa[n].f.length).sort((a, b) => MOENTER.indexOf(a) - MOENTER.indexOf(b) || (a < b ? -1 : 1));
  const H0 = Math.floor(Math.min(...navn.map((n) => raa[n].f[0][0])) / DOEGN) * DOEGN;
  const hs = (t: number) => Math.floor((t - H0) / T1);
  const ref = raa.BTC ? "BTC" : navn[0];
  let slut = 0;
  for (const r of raa[ref].f) { const h = hs(r[0]); if (h % 24 === 0 && h / 24 <= tilDag) slut = Math.max(slut, h / 24); }
  const NH = slut * 24 + 1, ND = slut + 1;
  const D: Data = { navn, H0, slut, start: 0, rate: [], sum: [], prem: [], aab: [], kurs: [], hoej: [], foerste: [] };
  for (const n of navn) {
    const rate = new Float64Array(NH).fill(NaN), prem = new Float64Array(NH).fill(NaN), sum = new Float64Array(NH + 1);
    for (const r of raa[n].f) { const h = hs(r[0]); if (h >= 0 && h < NH && Number.isNaN(rate[h])) { rate[h] = r[1]; prem[h] = r[2]; } }
    for (let h = 1; h < NH; h++) if (Number.isNaN(prem[h])) prem[h] = prem[h - 1];
    for (let h = 0; h < NH; h++) sum[h + 1] = sum[h] + (Number.isNaN(rate[h]) ? 0 : rate[h]);
    const aab = new Float64Array(ND).fill(NaN), hoej = new Float64Array(ND).fill(NaN), kurs = new Float64Array(ND).fill(NaN);
    for (const b of raa[n].d) { const d = (b[0] - H0) / DOEGN; if (Number.isInteger(d) && d >= 0 && d < ND && d < tilDag) { aab[d] = b[1]; hoej[d] = b[2]; } }
    for (let d = 0; d < ND; d++) kurs[d] = aab[d] > 0 ? aab[d] : d ? kurs[d - 1] : NaN;
    D.rate.push(rate); D.prem.push(prem); D.sum.push(sum); D.aab.push(aab); D.hoej.push(hoej); D.kurs.push(kurs);
    D.foerste.push(raa[n].f[0][0]);
  }
  D.start = Math.min(...D.foerste.map((t) => Math.ceil((t + MED_EFTER * DOEGN - H0) / DOEGN)));
  return D;
}

export const med = (D: Data, k: number, d: number) => D.H0 + d * DOEGN - D.foerste[k] >= MED_EFTER * DOEGN;

/** Årlig rente for mønt k ved beslutningen kl. 00 dag d: kun timeslots før kl. 00 dag d. */
export function aarlig(D: Data, k: number, d: number, L: number) {
  const a = Math.max(0, (d - L) * 24), b = d * 24;
  return ((D.sum[k][b] - D.sum[k][a]) * 365) / L;
}

/** Kører fra kl. 00 dag d0 til kl. 00 dag d1. `fast` = mønter der åbnes på dag d0 og aldrig lukkes (sammenligning). */
export function koer(D: Data, v: Variant | null, d0: number, d1: number, fast: string[] = []): Koersel {
  type Pos = { k: number; N: number; p0: number; v: number; prem: number };
  let kont = START; let pos: Pos[] = [];
  const ud: Koersel = { kurve: [START], funding: [], tvang: [], aabninger: 0, lukninger: 0, uden_lys: 0, dage_med_pos: 0 };
  const vaerdi = () => kont + pos.reduce((s, p) => s + p.v, 0);
  const luk = (p: Pos) => { kont += p.v - OMK * p.N; ud.lukninger++; };
  const aabn = (k: number, d: number, N: number) => {
    kont -= 1.5 * N; ud.aabninger++;
    pos.push({ k, N, p0: D.kurs[k][d], v: 1.5 * N - OMK * N, prem: Number.isNaN(D.prem[k][d * 24]) ? 0 : D.prem[k][d * 24] });
  };
  for (let d = d0; d <= d1; d++) {
    if (d > d0) {
      // Bogfør døgnet d-1, der slutter kl. 00 dag d.
      const dd = d - 1; let f = 0; const tvang: Pos[] = [];
      if (pos.length) ud.dage_med_pos++;
      for (const p of pos) {
        const a = D.aab[p.k][dd], h = D.hoej[p.k][dd];
        if (!(a > 0 && h > 0)) ud.uden_lys++;
        else if (h / a > TVANG) { p.v -= p.N / 2; tvang.push(p); ud.tvang.push({ navn: D.navn[p.k], dag: dd }); continue; }
        const x = D.kurs[p.k][dd] / p.p0, ny = D.prem[p.k][d * 24];
        const b = (D.sum[p.k][d * 24 + 1] - D.sum[p.k][dd * 24 + 1]) * p.N * x;
        p.v += b; f += b;
        if (!Number.isNaN(ny)) { p.v -= p.N * x * (ny - p.prem); p.prem = ny; }
      }
      for (const p of tvang) luk(p);
      pos = pos.filter((p) => !tvang.includes(p));
      ud.funding.push(f);
      if (d === d1) { for (const p of pos) luk(p); pos = []; }
      ud.kurve.push(vaerdi());
      if (d === d1) break;
    }
    if (d === d0) for (const n of fast) { const k = D.navn.indexOf(n); if (k >= 0 && D.kurs[k][d] > 0) aabn(k, d, START / 6); }
    if (!v) continue;
    const rang = D.navn.map((_, k) => k).filter((k) => med(D, k, d)).map((k) => ({ k, r: aarlig(D, k, d, v.L) })).sort((a, b) => b.r - a.r || a.k - b.k);
    const plads = new Map(rang.map((x, i) => [x.k, i]));
    const rente = new Map(rang.map((x) => [x.k, x.r]));
    const ud_ = pos.filter((p) => (rente.get(p.k) ?? -Infinity) < v.X || (plads.get(p.k) ?? Infinity) >= HOLD);
    for (const p of ud_) luk(p);
    pos = pos.filter((p) => !ud_.includes(p));
    for (const x of rang.slice(0, MAXPOS)) {
      if (pos.length >= MAXPOS) break;
      if (!(x.r > v.E) || pos.some((p) => p.k === x.k) || !(D.kurs[x.k][d] > 0)) continue;
      const N = Math.min(vaerdi() / 6, kont / 1.5);
      if (N > 0) aabn(x.k, d, N);
    }
  }
  return ud;
}

export function tvaerdi(r: number[]) {
  const n = r.length, m = r.reduce((a, b) => a + b, 0) / n;
  const s = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return s > 0 ? (m / s) * Math.sqrt(n) : 0;
}

export function maal(k: Koersel) {
  const c = k.kurve, n = c.length - 1, r: number[] = [], gev: number[] = [];
  for (let i = 1; i <= n; i++) { r.push(c[i] / c[i - 1] - 1); gev.push(c[i] - c[i - 1]); }
  let top = c[0], fald = 0;
  for (const x of c) { top = Math.max(top, x); fald = Math.max(fald, 1 - x / top); }
  const h = Math.ceil(n / 2), netto = c[n] - c[0];
  const bedste5 = [...gev].sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  return {
    doegn: n, slut: +c[n].toFixed(2), netto: +netto.toFixed(2), aarligt: (c[n] / c[0]) ** (365 / n) - 1, t: tvaerdi(r), fald,
    halvdel1: +(c[h] - c[0]).toFixed(2), halvdel2: +(c[n] - c[h]).toFixed(2), uden5bedste: +(netto - bedste5).toFixed(2),
    funding_i_alt: +k.funding.reduce((a, b) => a + b, 0).toFixed(2), doegn_neg_funding: k.funding.filter((f) => f < 0).length,
    doegn_med_pos: k.dage_med_pos, aabninger: k.aabninger, tvang: k.tvang, uden_lys: k.uden_lys,
  };
}

const MAPPE = new URL("../../.data/carry/", import.meta.url).pathname, HER = new URL("./", import.meta.url).pathname;
export function hent(): { raa: Raa; hash: string } {
  const raa: Raa = {}, h = createHash("sha256");
  for (const n of MOENTER) {
    const f = readFileSync(`${MAPPE}funding_${n}.json`, "utf8"), d = readFileSync(`${MAPPE}dag_${n}.json`, "utf8");
    h.update(f).update(d); raa[n] = { f: JSON.parse(f), d: JSON.parse(d) };
  }
  return { raa, hash: h.digest("hex").slice(0, 16) };
}
const dato = (D: Data, d: number) => new Date(D.H0 + d * DOEGN).toISOString().slice(0, 10);
const skel = (D: Data) => D.start + Math.floor(0.6 * (D.slut - D.start));

if (process.argv[1]?.endsWith("backtest.ts")) {
  const cmd = process.argv[2], { raa, hash } = hent(), fuld = byg(raa), S = skel(fuld);
  if (cmd === "info") {
    console.log({ boers_start: new Date(Math.min(...fuld.foerste)).toISOString(), test_start: dato(fuld, fuld.start), skel: dato(fuld, S), slut: dato(fuld, fuld.slut), doegn: fuld.slut - fuld.start, hash });
    fuld.navn.forEach((n, k) => console.log(n, new Date(fuld.foerste[k]).toISOString().slice(0, 10), raa[n].f.length, "rækker", raa[n].d.length, "dagslys"));
  } else if (cmd === "valg") {
    const D = byg(raa, S); // fysisk afskåret ved skellet
    if (D.slut !== S) throw new Error("skel mangler i data");
    const res = VARIANTER.map((v) => ({ ...v, ...maal(koer(D, v, D.start, S)) }));
    const valgt = [...res].sort((a, b) => b.t - a.t || VARIANTER.findIndex((x) => x.id === a.id) - VARIANTER.findIndex((x) => x.id === b.id))[0];
    const btceth = maal(koer(D, null, D.start, S, ["BTC", "ETH"]));
    writeFileSync(HER + "valg.json", JSON.stringify({ hash, fra: dato(D, D.start), til: dato(D, S), valgt: valgt.id, varianter: res, btceth }, null, 1));
    console.table(res.map(({ tvang, ...x }) => ({ ...x, tvang: tvang.length })));
    console.log("valgt:", valgt.id, "BTC+ETH:", { ...btceth, tvang: btceth.tvang.length });
  } else if (cmd === "dom") {
    if (existsSync(HER + "dom.json")) throw new Error("dom.json findes; dommen køres kun én gang");
    const valg = JSON.parse(readFileSync(HER + "valg.json", "utf8"));
    if (valg.hash !== hash) throw new Error("data er ændret siden valget");
    const v = VARIANTER.find((x) => x.id === valg.valgt)!;
    const m = maal(koer(fuld, v, S, fuld.slut)), b = maal(koer(fuld, null, S, fuld.slut, ["BTC", "ETH"]));
    const krav = { netto_over_0: m.netto > 0, t_mindst_1_65: m.t >= 1.65, begge_halvdele: m.halvdel1 > 0 && m.halvdel2 > 0, uden_5_bedste: m.uden5bedste > 0, fald_under_10: m.fald < 0.1 };
    const godkendt = Object.values(krav).every(Boolean);
    writeFileSync(HER + "dom.json", JSON.stringify({ hash, variant: v.id, fra: dato(fuld, S), til: dato(fuld, fuld.slut), ...m, krav, godkendt, btceth: b, kontanter: { netto: 0, aarligt: 0 } }, null, 1));
    console.log(JSON.stringify({ variant: v.id, ...m, krav, godkendt, btceth: { ...b, tvang: b.tvang.length } }, null, 1));
  } else console.log("brug: info | valg | dom");
}

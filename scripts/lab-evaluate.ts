// LAB status evaluator: computes each shadow candidate's forward progress and status against its SEALED rule
// (research/forward-candidates.json for X1, research/round4-candidates.json for round 4) and writes
// research/lab-status.json atomically. The client only displays the result. Run: npx tsx scripts/lab-evaluate.ts && npm test
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { FRESH_SYMBOLS, LIVE_SYMBOLS } from "../src/lib/config";
import { isLabCandidate, type LabCandidate, type LabHistPoint } from "../src/lib/lab/types";
import { c1Lagged } from "../src/lib/quant/round4/c1";
import { cleanTd, commonCalendar, finalize, splice, type Panel } from "../src/lib/quant/round4/data";
import { normalize } from "../src/lib/quant/round4/ftmo";
import { calIndex, moreiraMuirWeights } from "../src/lib/quant/round4/stream";
import { basketReturns, buildAll, costPips, LIVE20, loadRates, PAIRS28, R } from "./round4-common";
import { tradesFor } from "./round3-lib";
import { labBars } from "./lab-bars";

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
const sealOk = (json: string, shaFile: string) => readFileSync(R(shaFile), "utf8").trim().split(/\s+/)[0] === sha(R(json));
if (!sealOk("research/forward-candidates.json", "research/forward-candidates.sha256")) throw new Error("forward-candidates.json does not match its seal");
if (!sealOk("research/round4-candidates.json", "research/round4-candidates.sha256")) throw new Error("round4-candidates.json does not match its seal");

// ── Data: NY-17 bars (live series) and the round-4 spliced panel ─────────────
const nyAll: Panel = labBars(); // research bars + forward bars from scripts/lab-refresh.ts
const ny: Panel = Object.fromEntries(Object.entries(nyAll).map(([s, b]) => [s, b.map((x) => ({ d: x.d, o: x.o, h: x.h, l: x.l, c: x.c }))]));
const asOf = Object.values(ny).reduce((m, b) => (b.at(-1)!.d > m ? b.at(-1)!.d : m), "0000-00-00");
const COST = costPips();
const cm = { costPips: COST, stopSlipPips: 0.5, markup: 1.5, rates: loadRates(), signalLag: 2 };
const raw: Panel = {};
for (const s of PAIRS28) raw[s] = JSON.parse(readFileSync(R(`.data/td-daily/insample/${s}.json`), "utf8")).bars;
const panel = finalize(splice(cleanTd(raw).panel, nyAll).panel).panel;
const cal = commonCalendar(panel);

type Obs = { d: string; x: number; changed?: boolean };

// ── Forward observations per candidate (strictly after its seal/start date) ─
function obsX1(start: string): Obs[] {
  const out: Obs[] = [];
  for (const spec of LIVE_SYMBOLS) {
    const a = tradesFor(spec, ny[spec.sym], COST, {});
    const b = new Map(tradesFor(spec, ny[spec.sym], COST, { exitLen: 9 }).map((t) => [t.signalDate, t]));
    for (const t of a) {
      if (t.signalDate < start) continue;
      const u = b.get(t.signalDate);
      if (!u) continue;
      out.push({ d: u.exitDate > t.exitDate ? u.exitDate : t.exitDate, x: u.r - t.r, changed: u.exitDate !== t.exitDate });
    }
  }
  return out.sort((p, q) => (p.d < q.d ? -1 : 1));
}
function obsT15(sealDay: string): Obs[] {
  const w = moreiraMuirWeights(cal, basketReturns(panel, cal, LIVE20));
  return LIVE20.flatMap((s) => c1Lagged(s, panel[s], cm).map((t) => ({ t, d: panel[s][t.entryIdx].d, x: panel[s][t.exitIdx].d })))
    .filter((o) => o.d > sealDay)
    .map((o) => ({ d: o.x, x: (w[Math.min(cal.length - 1, calIndex(cal, o.d))] - 1) * o.t.r, changed: true }))
    .sort((p, q) => (p.d < q.d ? -1 : 1));
}
function obsT21(sealDay: string, partner: string): Obs[] {
  const e1 = cal.length - 1;
  const B = buildAll(panel, cal, cm, { f6bPartner: partner, e0: 0, e1 });
  const ns = normalize(B.streams.T21);
  const months = new Map<string, number>();
  const sd = new Date(`${sealDay}T00:00:00Z`);
  const firstMonth = new Date(Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth() + 1, 1)).toISOString().slice(0, 7); // first FULL month after the seal (seal 11-17 → 2026-12, as before)
  for (let t = 0; t < cal.length; t++) {
    const m = cal[t].slice(0, 7);
    if (m < firstMonth || !ns.ok[t]) continue;
    months.set(m, (months.get(m) ?? 0) + ns.ret[t] * 100);
  }
  const lastFull = cal.at(-1)!.slice(0, 7);
  return [...months.entries()].filter(([m]) => m < lastFull).map(([m, x]) => ({ d: `${m}-28`, x }));
}
function obsT22(sealDay: string): Obs[] {
  const extra = FRESH_SYMBOLS.map((s) => s.sym);
  return extra.flatMap((s) => c1Lagged(s, panel[s], cm).filter((t) => panel[s][t.entryIdx].d > sealDay).map((t) => ({ d: panel[s][t.exitIdx].d, x: Math.max(-3, Math.min(5, t.r)) }))).sort((p, q) => (p.d < q.d ? -1 : 1));
}

// ── Statistics and the sealed decision rules ────────────────────────────────
const stats = (x: number[]) => {
  const n = x.length;
  const m = n ? x.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) : 0;
  const se = n > 1 ? sd / Math.sqrt(n) : 0;
  return { mean: m, se, t: se > 0 ? m / se : 0 };
};
function history(obs: Obs[]): LabHistPoint[] {
  const out: LabHistPoint[] = [];
  for (let k = 2; k <= obs.length; k++) {
    const s = stats(obs.slice(0, k).map((o) => o.x));
    out.push({ date: obs[k - 1].d, cumMean: s.mean, t: s.t });
  }
  return out;
}
/** Paired fixed-look rule (X1 style): first look at minPairs (and minChanged), then every 30; adopt if mean > 0 and t ≥ thr; reject if mean ≤ 0 at a look or after maxLooks. */
function pairedStatus(obs: Obs[], rule: { minPairs: number; minChanged?: number; threshold: number; maxLooks: number }) {
  const looks: number[] = [];
  let status: LabCandidate["status"] = "skygge";
  let reason = `Venter på første kig ved ${rule.minPairs} par.`;
  let lastLookN: number | null = null;
  for (let k = 0; k < rule.maxLooks; k++) {
    const at = rule.minPairs + 30 * k;
    if (obs.length < at) break;
    const sub = obs.slice(0, at);
    if (rule.minChanged && sub.filter((o) => o.changed).length < rule.minChanged) break;
    looks.push(at);
    lastLookN = at;
    const s = stats(sub.map((o) => o.x));
    if (s.mean > 0 && s.t >= rule.threshold) {
      status = "godkendt";
      reason = `Kig ${looks.length} ved n = ${at}: mean ${s.mean.toFixed(3)} > 0 og t ${s.t.toFixed(2)} ≥ ${rule.threshold}.`;
      break;
    }
    if (s.mean <= 0) {
      status = "afvist";
      reason = `Kig ${looks.length} ved n = ${at}: mean ${s.mean.toFixed(3)} ≤ 0.`;
      break;
    }
    if (looks.length === rule.maxLooks) {
      status = "afvist";
      reason = `${rule.maxLooks} kig uden at nå t ≥ ${rule.threshold}.`;
    } else reason = `Kig ${looks.length} ved n = ${at}: t ${s.t.toFixed(2)} < ${rule.threshold}; fortsætter.`;
  }
  const nextLookAt = status === "skygge" ? rule.minPairs + 30 * looks.length : lastLookN ?? rule.minPairs;
  return { status, reason, looksUsed: looks.length, nextLookAt, lastLookN };
}
/** SPRT with clipping (same definition as the forward monitor): llr += ((x−μ0)² − (x−μ1)²)/(2σ²). */
function sprtStatus(obs: Obs[], s: { mu0: number; mu1: number; sigma: number; alpha: number; beta: number }, clip: [number, number]) {
  const A = Math.log((1 - s.beta) / s.alpha);
  const B = Math.log(s.beta / (1 - s.alpha));
  let llr = 0;
  let status: LabCandidate["status"] = "skygge";
  let reason = "SPRT i gang; ingen forward-data endnu.";
  let n = 0;
  for (const o of obs) {
    const x = Math.max(clip[0], Math.min(clip[1], o.x));
    llr += ((x - s.mu0) ** 2 - (x - s.mu1) ** 2) / (2 * s.sigma * s.sigma);
    n++;
    if (llr >= A) {
      status = "godkendt";
      reason = `SPRT krydsede øvre grænse (log-LR ${llr.toFixed(2)} ≥ ${A.toFixed(2)}) efter ${n} observationer.`;
      break;
    }
    if (llr <= B) {
      status = "afvist";
      reason = `SPRT krydsede nedre grænse (log-LR ${llr.toFixed(2)} ≤ ${B.toFixed(2)}) efter ${n} observationer.`;
      break;
    }
    reason = `SPRT i gang: log-LR ${llr.toFixed(2)} mellem ${B.toFixed(2)} og ${A.toFixed(2)}.`;
  }
  return { status, reason, llr, n };
}

// ── Build the candidates ─────────────────────────────────────────────────────
const out: LabCandidate[] = [];
{
  const fc = JSON.parse(readFileSync(R("research/forward-candidates.json"), "utf8"));
  const x1 = fc.candidates[0];
  const obs = obsX1(fc.startDate);
  const rule = { minPairs: x1.decision.minPairs, minChanged: x1.decision.minChanged, threshold: 1.645, maxLooks: 5 };
  const st = pairedStatus(obs, rule);
  out.push({
    id: x1.id,
    change: x1.change,
    origin: x1.origin,
    sealedUtc: fc.registeredUtc,
    sealHash: readFileSync(R("research/forward-candidates.sha256"), "utf8").trim().split(/\s+/)[0],
    metric: "paired",
    unit: "R",
    rule,
    progress: { n: obs.length, nChanged: obs.filter((o) => o.changed).length, looksUsed: st.looksUsed, nextLookAt: st.nextLookAt, perYear: 27, lastLookN: st.lastLookN },
    est: stats(obs.map((o) => o.x)),
    status: st.status,
    reason: obs.length ? st.reason : `Ingen forward-handler endnu (data til ${asOf}). ${st.reason}`,
    history: history(obs),
  });
}
const reg = JSON.parse(readFileSync(R("research/round4-candidates.json"), "utf8"));
const frozen = JSON.parse(readFileSync(R("research/round4-frozen.json"), "utf8"));
for (const c of reg.candidates as LabCandidate[]) {
  const sealDay = c.sealedUtc.slice(0, 10);
  const obs = c.id === "R4-T15" ? obsT15(sealDay) : c.id === "R4-T21" ? obsT21(sealDay, frozen.f6bPartner) : c.id === "R4-T22" ? obsT22(sealDay) : [];
  const base = { ...c, est: stats(obs.map((o) => o.x)), history: history(obs) };
  if (c.status === "afvist") {
    out.push({ ...base, progress: { ...c.progress, n: obs.length } });
    continue;
  }
  if (c.rule.sprt) {
    const clip: [number, number] = c.unit === "R" ? [-3, 5] : [-3 * c.rule.sprt.sigma, 3 * c.rule.sprt.sigma];
    const st = sprtStatus(obs, c.rule.sprt, clip);
    out.push({ ...base, status: st.status, reason: obs.length ? st.reason : `Ingen forward-data endnu (data til ${asOf}).`, progress: { ...c.progress, n: obs.length, looksUsed: obs.length, nextLookAt: obs.length + 1, llr: st.llr, lastLookN: obs.length ? obs.length : null } });
  } else {
    const rule = { minPairs: c.rule.minPairs ?? 60, minChanged: c.rule.minChanged, threshold: c.rule.threshold, maxLooks: c.rule.maxLooks };
    const st = pairedStatus(obs, rule);
    out.push({ ...base, status: st.status, reason: obs.length ? st.reason : `Ingen forward-handler endnu (data til ${asOf}). ${st.reason}`, progress: { ...c.progress, n: obs.length, nChanged: obs.filter((o) => o.changed).length, looksUsed: st.looksUsed, nextLookAt: st.nextLookAt, lastLookN: st.lastLookN } });
  }
}
for (const c of out) if (!isLabCandidate(c)) throw new Error(`invalid LAB candidate ${(c as LabCandidate).id}`);

const file = R("research/lab-status.json");
writeFileSync(`${file}.tmp`, JSON.stringify({ asOf, candidates: out }, null, 2) + "\n");
renameSync(`${file}.tmp`, file);
console.log(`lab-status.json: ${out.length} candidates, asOf ${asOf}:`, out.map((c) => `${c.id}=${c.status}(n ${c.progress.n})`).join(", "));

// KUN TIL UDVIKLING: opdigtet Sharpe-overflade i samme form som GET /api/lab/surface, så /lab kan bygges,
// før Quant udgiver research/lab-surface.json. Indlæses kun med ?mock=1 i udviklingstilstand, og siden viser "TESTDATA".
// Niveauet pr. strøm er sat omkring de rigtige in-sample-Sharpe-tal fra runde 4; udsvingene er syntetiske.

import type { SurfaceData } from "./surfaceData";
import { STREAM_META } from "./round4";

const LEVEL: Record<string, number> = {
  CTRL: 0.22, T01: 0.32, T02: -0.54, T03: -0.58, T04: -0.13, T05: -0.39, T06: -0.23, T07: -0.07, T08: -0.13,
  T09: -0.17, T10: -0.49, T11: -0.32, T12: -0.54, T13: -0.92, T14: -0.49, T15: 0.41, T16: -0.02, T17: -0.28,
  T18: -0.23, T19: -0.56, T20: -0.36, T21: 0.21, T22: 0.3, T23: -0.16,
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());

function monthsFrom(y: number, m: number, to: string): string[] {
  const out: string[] = [];
  for (let k = 0; ; k++) {
    const yy = y + Math.floor((m - 1 + k) / 12);
    const mm = ((m - 1 + k) % 12) + 1;
    const s = `${yy}-${String(mm).padStart(2, "0")}`;
    if (s > to) return out;
    out.push(s);
  }
}

/** Rullende 12-måneders Sharpe (årlig) af månedsafkast; null de første 11 måneder og hvor der mangler data. */
export function rolling12(r: (number | null)[]): (number | null)[] {
  return r.map((_, i) => {
    if (i < 11) return null;
    const w = r.slice(i - 11, i + 1);
    if (w.some((x) => x === null)) return null;
    const v = w as number[];
    const m = v.reduce((a, b) => a + b, 0) / 12;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / 11);
    return sd > 0 ? (m / sd) * Math.sqrt(12) : null;
  });
}

export function makeSurfaceMock(): SurfaceData {
  const months = monthsFrom(2013, 1, "2026-10");
  const r = rng(77);
  // Fælles regimer: carry-krak 2015/2020, trendår 2014/2022
  const common = months.map((m, i) => {
    const y = Number(m.slice(0, 4)) + (Number(m.slice(5)) - 1) / 12;
    return 0.35 * Math.sin(i / 9) + (y > 2020 && y < 2020.4 ? -1.2 : 0) + (y > 2015 && y < 2015.3 ? -0.8 : 0) + (y > 2022 && y < 2023 ? 0.6 : 0);
  });
  const streams = STREAM_META.map((s) => ({ id: s.id, family: s.family, label: s.label }));
  const sharpe12 = streams.map((s, k) => {
    const mu = (LEVEL[s.id] ?? 0) / Math.sqrt(12);
    const beta = s.family === "F2" || s.family === "F3" ? 1 : s.family === "F1" || s.family === "F4" ? -0.6 : 0.3;
    // Vol-styrede strømme og ensembler mangler det første år (opvarmning)
    const start = s.family === "F5" || s.family === "F6" ? 12 : 0;
    // Vedholdende (AR(1)) støj, så overfladen får sammenhængende kamme i stedet for takker
    let ar = 0;
    const ret = months.map((_, i) => {
      ar = 0.6 * ar + 0.8 * gauss(r);
      return i < start ? null : mu + beta * common[i] * 0.5 + 0.35 * ar + 0.5 * gauss(r) * (0.9 + 0.1 * Math.sin(k + i / 20));
    });
    return rolling12(ret).map((v) => (v === null ? null : +v.toFixed(3)));
  });
  // Fra 2014: overfladen viser kun hele 12-måneders vinduer
  const from = months.indexOf("2014-01");
  return {
    asOf: "2026-10-31",
    months: months.slice(from),
    streams,
    sharpe12: sharpe12.map((row) => row.slice(from)),
  };
}

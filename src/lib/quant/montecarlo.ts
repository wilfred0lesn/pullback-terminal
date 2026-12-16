// Monte Carlo af en FTMO-challenge fra den nuværende balance med CPPI-sizing.
// Blok-bootstrap af historiske handler (bevarer klynger af tab/gevinster).
// Ren funktion uden afhængigheder, så den kan køre i browseren.

export interface McSample {
  /** R-multipel for den historiske handel */
  r: number;
  /** USD-risiko pr. 1.00 lot for parret ved dets nuværende stopafstand */
  rpl: number;
}

export interface McInput {
  balance: number;
  acctSize: number;
  targetPct: number;
  maxLossPct: number;
  safetyUsd: number;
  kCush: number;
  capPct: number;
  lotStep: number;
  samples: McSample[];
  tradesPerYear: number;
  /** Antal handler pr. sti */
  horizon: number;
  paths: number;
  block: number;
  seed: number;
  /** Antal eksempel-stier der returneres til tegning */
  keep: number;
}

export interface McPath {
  /** Balance efter hver handel (index 0 = start) */
  v: number[];
  /** 1 = pass, -1 = død buffer / gulv, 0 = stadig i gang */
  end: 1 | -1 | 0;
}

export interface McResult {
  pPass: number;
  pDead: number;
  pOpen: number;
  /** Median antal handler til pass (blandt dem der passer) */
  medTradesToPass: number;
  medYearsToPass: number;
  /** Kvantiler pr. skridt: [q05, q25, q50, q75, q95] */
  bands: [number, number, number, number, number][];
  paths: McPath[];
  /** Slutbalancer for alle stier */
  finals: number[];
  passLevel: number;
  softFloor: number;
  hardFloor: number;
  /** Forventet slutbalance */
  meanFinal: number;
  horizon: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulateChallenge(inp: McInput): McResult {
  const hardFloor = inp.acctSize * (1 - inp.maxLossPct / 100);
  const softFloor = hardFloor + inp.safetyUsd;
  const passLevel = inp.acctSize * (1 + inp.targetPct / 100);
  const cap = inp.capPct * inp.acctSize;
  const n = inp.samples.length;
  const H = inp.horizon;
  const P = inp.paths;
  const rand = mulberry32(inp.seed);

  const empty: McResult = {
    pPass: NaN,
    pDead: NaN,
    pOpen: NaN,
    medTradesToPass: NaN,
    medYearsToPass: NaN,
    bands: [],
    paths: [],
    finals: [],
    passLevel,
    softFloor,
    hardFloor,
    meanFinal: NaN,
    horizon: H,
  };
  if (n < 20 || H < 1 || P < 1) return empty;

  // Kolonnevis lager til kvantiler
  const grid = new Float32Array(P * (H + 1));
  const kept: McPath[] = [];
  const passAt: number[] = [];
  let pass = 0;
  let dead = 0;
  let sumFinal = 0;
  const finals: number[] = new Array(P);

  for (let p = 0; p < P; p++) {
    let bal = inp.balance;
    let end: 1 | -1 | 0 = 0;
    grid[p * (H + 1)] = bal;
    let idx = Math.floor(rand() * n);
    let left = 0;
    for (let s = 1; s <= H; s++) {
      if (end === 0) {
        if (left === 0) {
          idx = Math.floor(rand() * n);
          left = inp.block;
        }
        const smp = inp.samples[idx];
        idx = (idx + 1) % n;
        left--;
        const cushion = bal - softFloor;
        const riskUsd = Math.max(0, Math.min(inp.kCush * cushion, cap));
        const lots = Math.floor(riskUsd / smp.rpl / inp.lotStep + 1e-9) * inp.lotStep;
        if (lots < inp.lotStep - 1e-12) {
          // Gyldigt signal kan ikke handles med mindste lot → kontoen er reelt død
          end = -1;
          dead++;
        } else {
          bal += smp.r * lots * smp.rpl;
          if (bal >= passLevel) {
            end = 1;
            pass++;
            passAt.push(s);
          } else if (bal <= hardFloor) {
            end = -1;
            dead++;
          }
        }
      }
      grid[p * (H + 1) + s] = bal;
    }
    finals[p] = bal;
    sumFinal += bal;
    if (kept.length < inp.keep) {
      const v: number[] = new Array(H + 1);
      for (let s = 0; s <= H; s++) v[s] = Math.round(grid[p * (H + 1) + s] * 100) / 100;
      kept.push({ v, end });
    }
  }

  const bands: [number, number, number, number, number][] = [];
  const col = new Float32Array(P);
  const q = (f: number) => col[Math.min(P - 1, Math.max(0, Math.floor(f * (P - 1))))];
  for (let s = 0; s <= H; s++) {
    for (let p = 0; p < P; p++) col[p] = grid[p * (H + 1) + s];
    col.sort();
    bands.push([q(0.05), q(0.25), q(0.5), q(0.75), q(0.95)]);
  }
  passAt.sort((a, b) => a - b);
  const med = passAt.length ? passAt[Math.floor(passAt.length / 2)] : NaN;

  return {
    pPass: pass / P,
    pDead: dead / P,
    pOpen: (P - pass - dead) / P,
    medTradesToPass: med,
    medYearsToPass: Number.isNaN(med) ? NaN : med / inp.tradesPerYear,
    bands,
    paths: kept,
    finals,
    passLevel,
    softFloor,
    hardFloor,
    meanFinal: sumFinal / P,
    horizon: H,
  };
}

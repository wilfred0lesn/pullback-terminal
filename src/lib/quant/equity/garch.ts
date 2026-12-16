// A3 / F4: GARCH(1,1) med Gaussisk kvasi-MLE og variance targeting (ω = σ̄²·(1−α−β)).
// Prognosebånd via filtreret historisk simulation: standardiserede residualer trækkes med tilbagelægning.
import { ANN, mean, nelderMead, quantile, rng, variance } from "./math";

export interface GarchFit {
  omega: number;
  alpha: number;
  beta: number;
  persistence: number;
  /** Ubetinget daglig varians (af input-skalaen) */
  uncVar: number;
  /** Betinget varians for hver observation og for næste dag (længde n+1) */
  sigma2: number[];
  /** Standardiserede residualer */
  z: number[];
  mu: number;
  logLik: number;
  converged: boolean;
}

const sig = (u: number) => 1 / (1 + Math.exp(-u));
const MAX_PERSIST = 0.999;

function filter(e: number[], alpha: number, beta: number, uncVar: number): { s2: number[]; nll: number } {
  const omega = uncVar * (1 - alpha - beta);
  const s2 = new Array<number>(e.length + 1);
  s2[0] = uncVar;
  let nll = 0;
  for (let t = 0; t < e.length; t++) {
    nll += 0.5 * (Math.log(s2[t]) + (e[t] * e[t]) / s2[t]);
    s2[t + 1] = omega + alpha * e[t] * e[t] + beta * s2[t];
  }
  return { s2, nll };
}

/** Fit på daglige log-afkast. Returnerer null ved for kort serie eller manglende konvergens. */
export function fitGarch(r: number[], minN = 299): GarchFit | null {
  if (r.length < minN) return null;
  const mu = mean(r);
  const e = r.map((x) => (x - mu) * 100); // procent-skala for numerisk stabilitet
  const uncVar = variance(e);
  if (!(uncVar > 0)) return null;
  const map = (u: number[]) => {
    const s = MAX_PERSIST * sig(u[0]);
    const a = sig(u[1]);
    return { alpha: s * a, beta: s * (1 - a) };
  };
  const obj = (u: number[]) => {
    const { alpha, beta } = map(u);
    const v = filter(e, alpha, beta, uncVar).nll;
    return Number.isFinite(v) ? v : 1e300;
  };
  let best: ReturnType<typeof nelderMead> | null = null;
  // Deterministiske starter: persistens 0.90/0.97/0.99, alpha-andel 0.05/0.10
  for (const p of [0.9, 0.97, 0.99])
    for (const a of [0.05, 0.1]) {
      const u0 = [Math.log(p / MAX_PERSIST / (1 - p / MAX_PERSIST)), Math.log(a / (1 - a))];
      const res = nelderMead(obj, u0, { step: 0.5, maxIter: 800, tol: 1e-10 });
      if (!best || res.fx < best.fx) best = res;
    }
  if (!best) return null;
  const { alpha, beta } = map(best.x);
  const f = filter(e, alpha, beta, uncVar);
  const z = e.map((x, t) => x / Math.sqrt(f.s2[t]));
  // Konvergens: optimeringen skal være stoppet af tolerancen, og vi accepterer ikke α≈0 (ingen ARCH-effekt)
  const converged = best.converged && alpha > 1e-4 && alpha + beta < MAX_PERSIST - 1e-4;
  return {
    omega: uncVar * (1 - alpha - beta),
    alpha,
    beta,
    persistence: alpha + beta,
    uncVar,
    sigma2: f.s2,
    z,
    mu,
    logLik: -f.nll - 0.5 * e.length * Math.log(2 * Math.PI),
    converged,
  };
}

/** Annualiseret vol (decimal) fra daglig varians i procent². */
export const annVol = (s2pct: number) => (Math.sqrt(s2pct) / 100) * Math.sqrt(ANN);

/** Punktprognose for gennemsnitlig varians over de næste h dage. */
export function forecastVar(fit: GarchFit, h: number): number {
  const p = fit.persistence;
  const s1 = fit.sigma2[fit.sigma2.length - 1];
  let sum = 0;
  for (let k = 0; k < h; k++) sum += fit.uncVar + p ** k * (s1 - fit.uncVar);
  return sum / h;
}

/**
 * Fordeling af realiseret vol over de næste 1..H dage ved simulation fra modellen med empiriske residualer.
 * Returnerer pr. horisont median og 2,5/97,5 %-kvantiler (annualiseret decimal).
 */
export function simulateVolBands(fit: GarchFit, H: number, paths = 1000, seed = 7): { mid: number[]; lo: number[]; hi: number[] } {
  const rand = rng(seed);
  const z = fit.z;
  const omega = fit.omega;
  const res: number[][] = Array.from({ length: H }, () => []);
  for (let p = 0; p < paths; p++) {
    let s2 = fit.sigma2[fit.sigma2.length - 1];
    let sumSq = 0;
    for (let h = 0; h < H; h++) {
      const e = Math.sqrt(s2) * z[Math.floor(rand() * z.length)];
      sumSq += e * e;
      res[h].push(Math.sqrt(sumSq / (h + 1)));
      s2 = omega + fit.alpha * e * e + fit.beta * s2;
    }
  }
  const conv = (x: number) => (x / 100) * Math.sqrt(ANN);
  return {
    mid: res.map((r) => conv(quantile(r, 0.5))),
    lo: res.map((r) => conv(quantile(r, 0.025))),
    hi: res.map((r) => conv(quantile(r, 0.975))),
  };
}

export function halfLife(persistence: number): number | null {
  return persistence > 0 && persistence < 1 ? Math.log(0.5) / Math.log(persistence) : null;
}

/** Percentil (0–1) af seneste betingede vol blandt de sidste `w` værdier. */
export function volPercentile(fit: GarchFit, w = 1260): number {
  const s = fit.sigma2.slice(-w - 1, -1);
  const now = fit.sigma2[fit.sigma2.length - 1];
  return s.filter((x) => x <= now).length / s.length;
}

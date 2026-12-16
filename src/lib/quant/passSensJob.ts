// Progressiv udgave af PASS-følsomheden (F2) til en web worker.
// Kører først med få stier for et hurtigt, groft billede og derefter med det fulde antal.
// Sidste trin er bit-for-bit identisk med passSensitivity(base, center, se, steps): samme gitter,
// samme seed, samme simulator. Kun information: intet her ændrer signal, parametre eller sizing.
import type { McInput } from "./montecarlo";
import { passSensitivityGrid, passSensitivityPoint, type SensPoint } from "./riskref";

export interface PassSensRequest {
  base: McInput;
  center: number;
  se: number;
  steps?: number;
  /** Antal stier pr. grovt trin før det fulde trin; fulde trin bruger altid base.paths */
  coarse?: number[];
}

export type PassSensUpdate =
  | { kind: "progress"; stage: number; paths: number; done: number; total: number }
  | { kind: "stage"; stage: number; paths: number; final: boolean; result: { points: SensPoint[]; ci: [number, number] } };

/** Standard: ét groft trin med 1/8 af stierne (mindst 100) før det fulde trin. */
export function passSensStages(paths: number, coarse?: number[]): number[] {
  const c = (coarse ?? [Math.max(100, Math.round(paths / 8))]).filter((n) => n > 0 && n < paths);
  return [...new Set([...c].sort((a, b) => a - b)), paths];
}

export function* passSensitivityProgressive(req: PassSensRequest): Generator<PassSensUpdate> {
  const steps = req.steps ?? 13;
  const g = passSensitivityGrid(req.base, req.center, req.se, steps);
  const stages = passSensStages(req.base.paths, req.coarse);
  for (let k = 0; k < stages.length; k++) {
    const paths = stages[k];
    const base = { ...req.base, paths };
    const points: SensPoint[] = [];
    for (let i = 0; i < g.es.length; i++) {
      points.push(passSensitivityPoint(base, g.m0, g.es[i]));
      yield { kind: "progress", stage: k, paths, done: i + 1, total: g.es.length };
    }
    yield { kind: "stage", stage: k, paths, final: k === stages.length - 1, result: { points, ci: g.ci } };
  }
}

// LAB: kontrakten for forhåndsregistrerede kandidater i skyggedrift (runde 4).
// Quant skriver research/lab-status.json i denne form, og backend serverer den skrivebeskyttet.
// Status og begrundelse regnes ALTID af Quant mod den forseglede regel, aldrig her i klienten.

/** "paired": parret forskel mod C1 for samme signal. "standalone": kandidaten alene. */
export type LabMetric = "paired" | "standalone";
/**
 * "R": pr. handel (eller pr. par ved "paired").
 * "pct_month": månedligt afkast i procentpoint ved 10 % årlig vol (0.6 betyder 0.6 %/md; bekræftet af Quant).
 * Kontinuerlige strategier har ingen handler, så deres tal og historik er pr. måned.
 */
export type LabUnit = "R" | "pct_month";
export type LabStatus = "skygge" | "godkendt" | "afvist";

/** Walds sekventielle test (normal tilnærmelse, kendt sigma) i kandidatens egen enhed. */
export interface LabSprt {
  mu0: number;
  mu1: number;
  sigma: number;
  alpha: number;
  beta: number;
}

export interface LabRule {
  minPairs?: number;
  minChanged?: number;
  /** Ensidet t-grænse ved et kig (fx 1.645). Vises ikke, når sprt findes. */
  threshold: number;
  maxLooks: number;
  /** Når den findes, vises SPRT-fremdriften (log-LR mellem grænserne) i stedet for t mod grænsen. */
  sprt?: LabSprt;
}

export interface LabProgress {
  /** Antal observationer efter forseglingen: par ("paired"), handler ("R") eller måneder ("pct_month") */
  n: number;
  nChanged?: number;
  looksUsed: number;
  /** Det n, hvor næste kig (beslutning) tæller */
  nextLookAt: number;
  /** Observationer pr. år (Quant leverer den for "R"), så ventetiden kan vises i år. Mangler den, bruges 12 for "pct_month". */
  perYear?: number;
  /** Quants præcise log-LR (med evt. klipning); leveres, når rule.sprt findes. Mangler den, vises en tilnærmelse ud fra n og mean. */
  llr?: number;
  /** n ved Quants seneste afgjorte kig (null = intet kig afgjort endnu). Mangler den, udleder visningen det fra reglen, når det er entydigt. */
  lastLookN?: number | null;
}

export interface LabEst {
  mean: number;
  se: number;
  t: number;
  /** 95 %-interval, hvis Quant har regnet det */
  ci?: [number, number];
}

export interface LabHistPoint {
  /** YYYY-MM-DD */
  date: string;
  cumMean: number;
  t: number;
}

export interface LabCandidate {
  id: string;
  change: string;
  origin: string;
  sealedUtc: string;
  sealHash: string;
  metric: LabMetric;
  unit: LabUnit;
  rule: LabRule;
  progress: LabProgress;
  est: LabEst;
  status: LabStatus;
  reason: string;
  history?: LabHistPoint[];
}

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const optNum = (x: unknown) => x === undefined || num(x);
const str = (x: unknown): x is string => typeof x === "string";

function isSprt(x: unknown): x is LabSprt {
  const s = x as Partial<LabSprt> | null;
  return (
    !!s &&
    typeof s === "object" &&
    num(s.mu0) &&
    num(s.mu1) &&
    num(s.sigma) &&
    s.sigma > 0 &&
    s.mu0 !== s.mu1 &&
    num(s.alpha) &&
    num(s.beta) &&
    s.alpha > 0 &&
    s.alpha < 1 &&
    s.beta > 0 &&
    s.beta < 1
  );
}

/** Har objektet præcis den form, visningen forventer? (Så en forkert fil aldrig får skærmen til at fejle.) */
export function isLabCandidate(x: unknown): x is LabCandidate {
  const c = x as Partial<LabCandidate> | null;
  if (!c || typeof c !== "object") return false;
  const { rule, progress: p, est } = c;
  return (
    str(c.id) &&
    !!c.id &&
    str(c.change) &&
    str(c.origin) &&
    str(c.sealedUtc) &&
    str(c.sealHash) &&
    (c.metric === "paired" || c.metric === "standalone") &&
    (c.unit === "R" || c.unit === "pct_month") &&
    (c.status === "skygge" || c.status === "godkendt" || c.status === "afvist") &&
    str(c.reason) &&
    !!rule &&
    typeof rule === "object" &&
    num(rule.threshold) &&
    num(rule.maxLooks) &&
    optNum(rule.minPairs) &&
    optNum(rule.minChanged) &&
    (rule.sprt === undefined || isSprt(rule.sprt)) &&
    !!p &&
    typeof p === "object" &&
    num(p.n) &&
    num(p.looksUsed) &&
    num(p.nextLookAt) &&
    optNum(p.nChanged) &&
    (p.perYear === undefined || (num(p.perYear) && p.perYear > 0)) &&
    optNum(p.llr) &&
    (p.lastLookN === undefined || p.lastLookN === null || num(p.lastLookN)) &&
    !!est &&
    typeof est === "object" &&
    num(est.mean) &&
    num(est.se) &&
    num(est.t) &&
    (est.ci === undefined || (Array.isArray(est.ci) && est.ci.length === 2 && num(est.ci[0]) && num(est.ci[1]))) &&
    (c.history === undefined ||
      (Array.isArray(c.history) && c.history.every((h) => !!h && str(h.date) && num(h.cumMean) && num(h.t))))
  );
}

/** Behold de kandidater, der har den rigtige form, og tæl dem, der ikke har. */
export function parseLabList(x: unknown): { candidates: LabCandidate[]; bad: number } {
  if (!Array.isArray(x)) return { candidates: [], bad: 0 };
  const candidates = x.filter(isLabCandidate);
  return { candidates, bad: x.length - candidates.length };
}

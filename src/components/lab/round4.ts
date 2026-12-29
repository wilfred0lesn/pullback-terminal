// LAB · Runde 4: navne og familier for de 23 strømme + C1-kontrollen, og et slankt udtræk af Quants
// in-sample-resultater til siden. Ren logik (ingen I/O); siden importerer resultatfilen på serveren.
// Om en strøm er adopterbar, afgør Quant (feltet `eligible`). Her vises kun tallene mod de forseglede grænser.

export const FAMILY_LABEL: Record<string, string> = {
  F0: "C1",
  F1: "Time-series momentum",
  F2: "Carry",
  F3: "Carry + trend",
  F4: "Cross-section momentum",
  F5: "Volatility scaled",
  F6: "Ensembles",
  F7: "Own ideas",
};

/** Strømmene i protokollens rækkefølge (research/protocol-round4.json → strategies). CTRL er "C1 som i dag", uden for N. */
export const STREAM_META: { id: string; family: string; label: string }[] = [
  { id: "CTRL", family: "F0", label: "C1 as traded today (control)" },
  { id: "T01", family: "F0", label: "C1-20 with lag" },
  { id: "T02", family: "F1", label: "TSMOM 1 month" },
  { id: "T03", family: "F1", label: "TSMOM 3 months" },
  { id: "T04", family: "F1", label: "TSMOM 12 months" },
  { id: "T05", family: "F1", label: "TSMOM blend" },
  { id: "T06", family: "F2", label: "Carry HML3" },
  { id: "T07", family: "F2", label: "Carry HML2" },
  { id: "T08", family: "F2", label: "Dollar carry" },
  { id: "T09", family: "F3", label: "Carry + trend 12" },
  { id: "T10", family: "F3", label: "Carry + trend 3" },
  { id: "T11", family: "F3", label: "Carry/TSMOM blend" },
  { id: "T12", family: "F4", label: "XS-momentum 1 month" },
  { id: "T13", family: "F4", label: "XS-momentum 3 months" },
  { id: "T14", family: "F4", label: "XS-momentum 12 months" },
  { id: "T15", family: "F5", label: "C1, vol scaled" },
  { id: "T16", family: "F5", label: "TSMOM 12, vol scaled" },
  { id: "T17", family: "F5", label: "Carry HML3, vol scaled" },
  { id: "T18", family: "F5", label: "Carry + trend, vol scaled" },
  { id: "T19", family: "F5", label: "XS-mom 1, vol scaled" },
  { id: "T20", family: "F6", label: "Equal-risk ensemble (4)" },
  { id: "T21", family: "F6", label: "50/50 C1 + best partner" },
  { id: "T22", family: "F7", label: "C1 on 28 pairs" },
  { id: "T23", family: "F7", label: "Vol-filtered carry" },
];

export const streamLabel = (id: string) => STREAM_META.find((s) => s.id === id)?.label ?? id;

/** Grænserne fra protocol-round4.json → selection.eligibility (forseglet). */
export const GATES = { rwP: 0.05, dsr: 0.95, pbo: 0.2 } as const;

export interface Round4Row {
  id: string;
  family: string;
  label: string;
  sharpe: number;
  rwP: number;
  dsr23: number;
  /** M4 ved strømmens bedste sizing (pass-chance-målet i protokollen) */
  m4: number;
  tradesPerYear: number | null;
  /** Quants afgørelse: adopterbar in-sample */
  eligible: boolean;
}

export interface Round4Summary {
  protocolSha256: string;
  frozenSha256: string;
  evalFrom: string | null;
  evalTo: string | null;
  rows: Round4Row[];
  control: { sharpe: number; m4: number };
  /** C1-baren: det bedste M4 af T01 og kontrollen (hver ved sin bedste sizing) */
  c1Bar: number;
  pbo: number;
  /** Antal strømme, Quant har markeret adopterbare */
  eligibleCount: number;
}

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Slankt udtræk af research/results-round4-insample.json. Ukendte eller ufuldstændige strømme springes over. */
export function round4Summary(raw: unknown): Round4Summary | null {
  const r = raw as {
    protocolSha256?: unknown;
    frozenSha256?: unknown;
    calendar?: { evalFrom?: unknown; evalTo?: unknown };
    streams?: unknown;
    controlC1?: { sharpe?: unknown; M?: { M4?: unknown } };
    pbo?: { pbo?: unknown };
  } | null;
  if (!r || typeof r !== "object" || !Array.isArray(r.streams)) return null;
  const rows: Round4Row[] = [];
  for (const x of r.streams as Record<string, unknown>[]) {
    const id = typeof x?.id === "string" ? x.id : null;
    const meta = STREAM_META.find((s) => s.id === id);
    const M = x?.M as { M4?: unknown } | undefined;
    const sharpe = num(x?.sharpe);
    const rwP = num(x?.rwP);
    const dsr23 = num(x?.dsr23);
    const m4 = num(M?.M4);
    if (!meta || sharpe === null || rwP === null || dsr23 === null || m4 === null) continue;
    rows.push({ ...meta, sharpe, rwP, dsr23, m4, tradesPerYear: num(x.tradesPerYear), eligible: x.eligible === true });
  }
  const cs = num(r.controlC1?.sharpe);
  const cm = num(r.controlC1?.M?.M4);
  const t01 = rows.find((x) => x.id === "T01");
  if (cs === null || cm === null) return null;
  const pbo = num(r.pbo?.pbo);
  return {
    protocolSha256: typeof r.protocolSha256 === "string" ? r.protocolSha256 : "",
    frozenSha256: typeof r.frozenSha256 === "string" ? r.frozenSha256 : "",
    evalFrom: typeof r.calendar?.evalFrom === "string" ? r.calendar.evalFrom : null,
    evalTo: typeof r.calendar?.evalTo === "string" ? r.calendar.evalTo : null,
    rows,
    control: { sharpe: cs, m4: cm },
    c1Bar: Math.max(cm, t01?.m4 ?? -Infinity),
    pbo: pbo ?? NaN,
    eligibleCount: rows.filter((x) => x.eligible).length,
  };
}

/** Hver grænse for sig (kun visning; samlet status er Quants `eligible`). */
export function gateChecks(row: Round4Row, s: Pick<Round4Summary, "c1Bar" | "pbo">) {
  return {
    rw: row.rwP < GATES.rwP,
    dsr: row.dsr23 >= GATES.dsr,
    pbo: s.pbo < GATES.pbo,
    m4: row.m4 > s.c1Bar,
  };
}

export interface ProtocolText {
  key: string;
  title: string;
  file: string;
  text: string;
  /** Teksten er en oversættelse af den forseglede danske tekst */
  translated?: boolean;
}

/** Reglerne i klartekst fra den forseglede protokol (kun de felter, siden viser). */
export function protocolTexts(raw: unknown): ProtocolText[] {
  const p = raw as {
    statement?: unknown;
    selection?: { eligibility?: unknown; frozen?: unknown };
    adoption?: { rule?: unknown; forwardMonitor?: unknown };
    holdoutVerdict?: unknown;
  } | null;
  const out: ProtocolText[] = [];
  const add = (key: string, title: string, path: string, v: unknown) => {
    const text = typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string").join(" ") : "";
    if (text) out.push({ key, title, file: `research/protocol-round4.json → ${path}`, text });
  };
  if (!p || typeof p !== "object") return out;
  add("statement", "Statement", "statement", p.statement);
  add("eligibility", "When is a stream adoptable?", "selection.eligibility", p.selection?.eligibility);
  add("frozen", "Freezing the candidates", "selection.frozen", p.selection?.frozen);
  add("holdout", "Hold-out verdict", "holdoutVerdict", p.holdoutVerdict);
  add("adoption", "Adoption", "adoption.rule", p.adoption?.rule);
  add("forward", "Forward monitor", "adoption.forwardMonitor", p.adoption?.forwardMonitor);
  return out;
}

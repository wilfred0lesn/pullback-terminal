// Quants statusfil og overflade er skrevet på dansk (scripts/lab-evaluate.ts og de forseglede filer) og ændres ikke her.
// Teksterne oversættes, når de vises: hver fast sætning for sig, med de samme tal. En ukendt sætning bliver stående, som den er.
// Samme ordlyd som i appen (apple/Shared/Core/ServerTextDesk.swift).
import { dayYear } from "@/lib/format";

/** Navne på strømmene i lab-surface.json */
const NAMES: Record<string, string> = {
  "C1 (lag)": "C1 with lag",
  "C1 som i dag": "C1 as traded today",
  "C1 vol-styret": "C1, vol scaled",
  "TSMOM 12m vol-styret": "TSMOM 12m, vol scaled",
  "Carry vol-styret": "Carry, vol scaled",
  "Carry+trend vol-styret": "Carry + trend, vol scaled",
  "XS-mom vol-styret": "XS-mom, vol scaled",
  "C1 på 28 par": "C1 on 28 pairs",
  "Vol-filtreret carry": "Vol-filtered carry",
};

const SENTENCES: [RegExp, string][] = [
  // Hvad kandidaten ændrer
  [/Alt andet som C1\./g, "Everything else as C1."],
  [/C1 med Moreira-Muir-vægt pr\. handel \((.+), månedlig\) — samme entries som C1\./g, "C1 with a Moreira-Muir weight per trade ($1, monthly). Same entries as C1."],
  [/Lige-risiko 50\/50 af C1 \(med lag\) og (T\d+) \(in-sample-bedste partner\)\./g, "Equal-risk 50/50 of C1 (with lag) and $1 (the best partner in-sample)."],
  [/C1 uændret på alle (\d+) par \((\d+) ekstra par: ([A-Z, ]+)\)\./g, "C1 unchanged on all $1 pairs ($2 extra pairs: $3)."],
  // Hvor den kommer fra
  [
    /Runde (\d+): samme retning i træning, hold-out og friske par \(samlet parret t ([\d.]+), n (\d+)\), men den forhåndsregistrerede grænse på friske data blev ikke nået \(t ([\d.]+) < ([\d.]+)\)\./g,
    "Round $1: same direction in training, hold-out and fresh pairs (pooled paired t $2, n $3), but the pre-registered limit on fresh data was not reached (t $4 < $5).",
  ],
  [/Fundet blandt ca\. (\d+) afprøvede varianter, så den tidligere evidens er selektionsbiased\./g, "Found among about $1 tried variants, so the earlier evidence has selection bias."],
  [
    /Runde (\d+) in-sample (\S+): Sharpe (\S+), Romano-Wolf p (\S+), DSR (\S+); ikke adopterbar \(gates ikke bestået\)\./g,
    "Round $1 in-sample $2: Sharpe $3, Romano-Wolf p $4, DSR $5; not adoptable (gates not passed).",
  ],
  [/Parret in-sample: mean\(d\) (\S+)R, t (\S+), n (\d+)\./g, "Paired in-sample: mean(d) $1 R, t $2, n $3."],
  [/Måned \((\d+) % vol\): (\S+) pp ± ([\d.]+)\./g, "Month ($1% vol): $2 pp ± $3."],
  [/De (\d+) ekstra par in-sample: E\[R\] (\S+), n (\d+)\./g, "The $1 extra pairs in-sample: E[R] $2, n $3."],
  // Hvorfor status er, som den er
  [/Forseglet ved runde (\d+)-frysning; ingen forward-data endnu\./g, "Sealed when round $1 was frozen; no forward data yet."],
  [/Ingen forward-handler endnu \(data til (\S+)\)\./g, "No forward trades yet (data to $1)."],
  [/Ingen forward-data endnu \(data til (\S+)\)\./g, "No forward data yet (data to $1)."],
  [/Venter på første kig ved (\d+) par\./g, "Waiting for the first look at $1 pairs."],
  [/Kig (\d+) ved n = (\d+): mean (\S+) > 0 og t (\S+) ≥ ([\d.]+)\./g, "Look $1 at n = $2: mean $3 > 0 and t $4 ≥ $5."],
  [/Kig (\d+) ved n = (\d+): mean (\S+) ≤ 0\./g, "Look $1 at n = $2: mean $3 ≤ 0."],
  [/Kig (\d+) ved n = (\d+): t (\S+) < ([\d.]+); fortsætter\./g, "Look $1 at n = $2: t $3 < $4; continuing."],
  [/(\d+) kig uden at nå t ≥ ([\d.]+)\./g, "$1 looks without reaching t ≥ $2."],
  [/SPRT i gang; ingen forward-data endnu\./g, "SPRT running; no forward data yet."],
  [/SPRT krydsede øvre grænse \(log-LR (\S+) ≥ (\S+)\) efter (\d+) observationer\./g, "The SPRT crossed its upper limit (log-LR $1 ≥ $2) after $3 observations."],
  [/SPRT krydsede nedre grænse \(log-LR (\S+) ≤ (\S+)\) efter (\d+) observationer\./g, "The SPRT crossed its lower limit (log-LR $1 ≤ $2) after $3 observations."],
  [/SPRT i gang: log-LR (\S+) mellem (\S+) og ([-\d.]+\d)\./g, "SPRT running: log-LR $1 between $2 and $3."],
  [
    /Afvist ved registrering: in-sample E\[R\] på de (\d+) ekstra par ≤ 0, så en SPRT mod en positiv kant kan ikke defineres\./g,
    "Rejected at registration: in-sample E[R] on the $1 extra pairs ≤ 0, so an SPRT against a positive edge cannot be defined.",
  ],
];

export function labEnglish(text: string): string {
  const name = NAMES[text];
  if (name) return name;
  let out = text;
  for (const [re, en] of SENTENCES) out = out.replace(re, en);
  // Kun det oversatte får sidens skrivemåde for minus og datoer
  if (out === text) return text;
  return out.replace(/(^|[\s(])-(?=\d)/g, "$1−").replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => dayYear(d));
}

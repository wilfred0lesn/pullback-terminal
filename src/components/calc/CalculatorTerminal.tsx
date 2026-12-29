"use client";

import { useMemo } from "react";
import { parseQuotes, QUOTES_KEY } from "@/lib/lotcalc";
import { useStored } from "@/lib/useStored";
import { Sheet } from "../sheet";
import { LotCalculator } from "./LotCalculator";

/** /beregner: lotberegneren som egen skærm. Bruger de kurser, FX-terminalen sidst gemte i browseren. */
export default function CalculatorTerminal() {
  const [raw] = useStored(QUOTES_KEY, "");
  const quotes = useMemo(() => parseQuotes(raw), [raw]);
  return (
    <Sheet page="lot" title="Lot Calculator" sub="Lots from stop, balance and loss limits">
      <LotCalculator quotes={quotes} />
    </Sheet>
  );
}

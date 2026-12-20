"use client";

import { useMemo } from "react";
import { parseQuotes, QUOTES_KEY } from "@/lib/lotcalc";
import { useStored } from "@/lib/useStored";
import { ScreenTabs } from "../stocks/ScreenTabs";
import { LotCalculator } from "./LotCalculator";

/** /beregner: lotberegneren som egen skærm. Bruger de kurser, FX-terminalen sidst gemte i browseren. */
export default function CalculatorTerminal() {
  const [raw] = useStored(QUOTES_KEY, "");
  const quotes = useMemo(() => parseQuotes(raw), [raw]);
  return (
    <div className="term fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · BEREGNER</div>
            <div className="brand-sub">RISIKO OG LOTS</div>
          </div>
        </div>
        <ScreenTabs active="lot" />
      </header>
      <main className="lotc-page">
        <LotCalculator quotes={quotes} />
      </main>
    </div>
  );
}

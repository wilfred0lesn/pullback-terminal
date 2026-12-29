// Aftalen mellem Terminal og Marked-bladet. Terminal ejer data og valg, bladet tegner kun.
// Monteres i et tegneblad uden `right` (kind "tegning"): bladet fylder hele arket, holder sig selv fri af hjørnet og ruller selv.
//   <MarkedSheet snap={t.snap} views={t.views} sel={t.sel} onSelect={t.select} mine={t.mine} onRun={t.run}
//     now={t.minute * 60000} still={t.still} strip={<Strip t={t} />} scan={() => t.box.scan((s) => t.select(s))} />
import type { ReactNode } from "react";
import type { AccountView } from "@/lib/derive";
import type { Snapshot } from "@/lib/snapshot";

export interface MarkedProps {
  snap: Snapshot;
  /** Alle konti: herfra kommer dine åbne handler, så et par med en handel, der skal lukkes, er løftet */
  views: AccountView[];
  /** Det valgte par */
  sel: string;
  /** Vælg et par. Med `jump` vises det på Terminal (klik på det valgte par, eller Enter). */
  onSelect: (sym: string, jump?: boolean) => void;
  /** Valutaer i åbne handler og signaler. De fremhæves i kalender og nyheder. */
  mine: string[];
  /** Kør en funktionskode (ECO, CORR, FXC, WCRS) */
  onRun: (code: string) => void;
  /** Klokken i hele minutter (ms), til kalenderen */
  now: number;
  /** Alt, scanneren bruger, uden sekunderne. Den tegnes kun om, når et af dem skifter. */
  still: readonly unknown[];
  /** Dagens opgave som én linje, når der er en. Står øverst på bladet. */
  strip?: ReactNode;
  /** Tabellen med alle tal om de 20 par */
  scan: () => ReactNode;
}

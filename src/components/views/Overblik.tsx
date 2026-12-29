"use client";

import { Still } from "../overview/Still";
import { PartsList } from "../terminal/PartsList";
import { TerminalSheet, TodayBand } from "../terminal/TerminalSheet";
import type { Screen, Term } from "./ctx";

/** Dagens trin og plads til grænserne. Øverst på "Alt". */
export const Next = ({ t }: { t: Term }) => <TodayBand t={t} />;

/** Ordrer, kurser og risiko som paneler. Bruges af "Alt". */
export function Top({ t, strength }: { t: Term; strength?: boolean }) {
  return (
    <>
      <div className="stack col-3 row-a">
        {t.box.orders()}
        {t.box.pos("sec-pos")}
      </div>
      <Still
        on={[strength, ...t.still]}
        render={() => (
          <>
            <div className="stack col-6 row-a chart-col">{t.box.chart(t.sel, (s) => t.select(s), "sec-chart")}</div>
            <div className="stack col-3 row-a order-risk">
              {t.box.risk()}
              {strength && t.box.strength()}
            </div>
          </>
        )}
      />
    </>
  );
}

export const overblik: Screen = { kind: "tegning", title: "Terminal", Body: TerminalSheet, Right: PartsList };

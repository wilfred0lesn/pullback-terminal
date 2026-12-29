"use client";

import { Still } from "../overview/Still";
import type { Screen, Term } from "./ctx";
import { Strip } from "./Strip";

function Body({ t }: { t: Term }) {
  return (
    <>
      <Strip t={t} />
      <div className="grid" data-view="handler">
        <Still
          on={t.still}
          render={() => (
            <>
              <div className="stack col-9">{t.box.journal()}</div>
              <div className="stack col-3">
                {t.box.pos("sec-pos")}
                {t.box.data()}
              </div>
            </>
          )}
        />
      </div>
    </>
  );
}

export const handler: Screen = { kind: "lang", title: "Trades", sub: "Open trades, journal and the system's data", Body };

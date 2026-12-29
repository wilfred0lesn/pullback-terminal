"use client";

import { Still } from "../overview/Still";
import type { Screen, Term } from "./ctx";
import { Strip } from "./Strip";

function Body({ t }: { t: Term }) {
  return (
    <>
      <Strip t={t} />
      <div className="grid" data-view="analyse">
        <Still
          on={t.still}
          render={() => (
            <>
              {t.box.mc()}
              {t.box.bt()}
              {t.box.dist()}
              {t.box.log()}
              {t.box.fn()}
            </>
          )}
        />
      </div>
    </>
  );
}

export const analyse: Screen = { kind: "lang", title: "Analysis", sub: "What do the backtest and the simulation say about the model?", Body };

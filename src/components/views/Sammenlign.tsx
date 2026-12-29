"use client";

import { AccountTable } from "../overview/Accounts";
import { CompareLinks } from "../overview/CompareLinks";
import { PairCompare } from "../overview/Pairs";
import { Still } from "../overview/Still";
import type { Screen, Term } from "./ctx";
import { Strip } from "./Strip";

function Body({ t }: { t: Term }) {
  return (
    <>
      <Strip t={t} />
      <div className="grid" data-view="sammenlign">
        <Still
          on={t.still}
          render={() => (
            <>
              <AccountTable cols={t.cols} views={t.views} dash={t.dash} activeId={t.active.id} onSwitch={t.switchAccount} />
              <PairCompare snap={t.snap} start={t.hotPairs} onSelect={(s) => t.select(s, true)} />
              <CompareLinks onRun={t.run} />
            </>
          )}
        />
      </div>
    </>
  );
}

export const sammenlign: Screen = { kind: "lang", title: "Compare", sub: "Accounts, pairs and your trades against the model's", Body };

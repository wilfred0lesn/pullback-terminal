"use client";

import { MarkedSheet } from "../marked";
import type { Screen, Term } from "./ctx";
import { Strip } from "./Strip";

function Body({ t }: { t: Term }) {
  return (
    <MarkedSheet
      snap={t.snap}
      views={t.views}
      sel={t.sel}
      onSelect={t.select}
      mine={t.mine}
      onRun={t.run}
      now={t.minute * 60000}
      still={t.still}
      strip={<Strip t={t} />}
      scan={() => t.box.scan((s) => t.select(s))}
    />
  );
}

export const marked: Screen = { kind: "tegning", title: "Market", Body };

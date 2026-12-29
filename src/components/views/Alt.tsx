"use client";

import { NewsPanel, TvPanel } from "../news";
import { Still } from "../overview/Still";
import type { Screen, Term } from "./ctx";
import { Next, Top } from "./Overblik";

function Body({ t }: { t: Term }) {
  const jump = (s: string) => t.select(s, true);
  return (
    <>
      <Next t={t} />
      <div className="grid" data-view="alt">
        <Top t={t} strength />
        <Still
          on={t.still}
          render={() => (
            <>
              {t.box.scan(jump)}
              {t.box.mc()}
              {t.box.bt()}
              {t.box.dist()}
              {/* Journalen har otte spalter med tal og får bredden til dem */}
              <div className="col-7 stack">{t.box.journal()}</div>
              {t.box.log()}
              <div className="col-2 stack">{t.box.data()}</div>
              {t.box.corr(jump)}
              {t.box.eco()}
              {t.box.rank()}
              {t.box.fn()}
              <NewsPanel id="sec-news" className="col-5" mine={t.mine} />
              <TvPanel id="sec-tv" className="col-4" />
            </>
          )}
        />
      </div>
    </>
  );
}

export const alt: Screen = { kind: "lang", title: "All", sub: "All panels on one sheet", Body };

"use client";

// En egen skærm (1–4): et gitter, hvor man selv vælger boksene. Layoutet gemmes i browseren.
import { cls } from "@/lib/format";
import { defaultLayout, setTile, type Layout, type Tile } from "@/lib/launchpad";
import { LaunchBar, Launchpad } from "../Launchpad";
import { NewsPanel, TvPanel } from "../news";
import { FxcPanel } from "../screens";
import type { Term } from "./ctx";
import { Strip } from "./Strip";

interface Props {
  t: Term;
  ws: number;
  setWs: (n: number) => void;
  layout: Layout;
  setLayout: (l: Layout) => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
  popout: () => void;
}

export function OwnScreen({ t, ws, setWs, layout, setLayout, editing, setEditing, popout }: Props) {
  const syms = t.snap.syms.map((s) => s.sym);
  /** Et chart-felt husker sit eget par. Andre bokse følger det valgte par. */
  const tileOf = (tile: Tile, i: number) => {
    switch (tile.w) {
      case "chart":
        return t.box.chart(tile.sym && syms.includes(tile.sym) ? tile.sym : t.sel, (s) => setLayout(setTile(layout, i, { sym: s })), null);
      case "scan":
        return t.box.scan((s) => t.select(s));
      case "corr":
        return t.box.corr((s) => t.select(s));
      case "news":
        return <NewsPanel mine={t.mine} />;
      case "tv":
        return <TvPanel storeKey={`qs_tv_${ws}_${i}`} />;
      case "fxc":
        return <FxcPanel snap={t.snap} onSelect={(s) => t.select(s)} onOpen={() => t.run("FXC")} />;
      default:
        return t.box[tile.w]();
    }
  };
  return (
    <div className={cls("own", layout.compact && "compact")}>
      <LaunchBar ws={ws} onWs={setWs} layout={layout} onChange={setLayout} editing={editing} onEditing={setEditing} onReset={() => setLayout(defaultLayout(ws))} onPopout={popout} />
      <Strip t={t} always />
      <Launchpad layout={layout} onChange={setLayout} editing={editing} syms={syms} render={tileOf} />
    </div>
  );
}

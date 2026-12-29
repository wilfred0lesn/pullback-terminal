"use client";

// Tegningshovedet: menu, ur, MT5, målestok, kurser og konto. Nederst til højre på alle blade, øverst på telefonen.
import { ViewTransition } from "react";
import { ago, clock, cls, countdown, day, num } from "@/lib/format";
import type { Mt5Watch } from "@/lib/mt5watch";
import { MENU, PADS, PARTS, SHEETS, type SheetId } from "@/lib/sheets";
import { dkClock, sessionClock } from "@/lib/time";
import type { View } from "@/lib/views";
import { Mt5Live } from "../labui/Mt5Live";
import { AccountMenu } from "./AccountMenu";
import { SheetLink } from "./SheetLink";
import type { BlockInfo, SheetKind } from "./types";
import { useNow } from "./useNow";

interface Props {
  kind: SheetKind;
  sheet: SheetId;
  /** Terminals dele. null på de andre sider. */
  view: View | null;
  ws: number;
  info: BlockInfo;
  waiting?: boolean;
  onWatch?: (w: Mt5Watch | null) => void;
  onMore: () => void;
  moreOpen: boolean;
  go?: (href: string) => boolean;
}

/** Delene af Terminal og de egne skærme. Står i tegningshovedet på et tegneblad og i overskriften på et langt blad. */
export function Parts({ view, ws, go }: { view: View | null; ws: number; go?: (href: string) => boolean }) {
  return (
    <nav className="parts" aria-label="Parts of Terminal">
      {PARTS.map(([id, name, desc]) => {
        const on = ws === 0 && view === id;
        return (
          <SheetLink key={id} href={`/?v=${id}`} go={go} title={desc} className={cls("part", on && "on")} aria-current={on ? "page" : undefined}>
            {name}
          </SheetLink>
        );
      })}
      <span className="parts-pads" role="group" aria-label="Own screens">
        {PADS.map((n) => (
          <SheetLink key={n} href={`/?ws=${n}`} go={go} title={`Own screen ${n}: choose prices, news and TV yourself`} aria-label={`Own screen ${n}`} className={cls("part", ws === n && "on")} aria-current={ws === n ? "page" : undefined}>
            {n}
          </SheetLink>
        ))}
      </span>
    </nav>
  );
}

function Clocks() {
  const now = useNow();
  const s = now ? sessionClock(now) : null;
  const title = now ? `New York ${clock(now, "America/New_York", false)}, London ${clock(now, "Europe/London", false)}, Tokyo ${clock(now, "Asia/Tokyo", false)}` : undefined;
  return (
    <div className="tb-c tb-time" title={title}>
      <span className="tb-k tb-close">{s && now ? (s.open ? `To the close, ${dkClock(s.nextCloseMs)}` : "Closed. Next close") : "To the close"}</span>
      <b className="tb-left" role="timer">
        {s && now ? countdown(s.nextCloseMs - now) : "--:--:--"}
      </b>
      <span className="tb-k tb-kbh">
        Copenhagen <b>{now ? clock(now, "Europe/Copenhagen", false) : "--:--"}</b>
      </span>
    </div>
  );
}

/** Kurserne: seneste lukkedag og alder. Er der noget galt, står det i ord. */
function PriceAge({ info }: { info: BlockInfo }) {
  const now = useNow();
  const p = info.prices;
  if (!p) return null;
  const age = p.asof && now ? `${ago(p.asof, now)} old` : "age not known";
  return (
    <div className={cls("tb-c tb-px", p.state !== "ok" && "is-warn")} title={[p.text, p.source].filter(Boolean).join(" · ") || undefined}>
      <span className="tb-k">{p.refreshing ? "Loading prices" : `Prices, ${age}`}</span>
      <b className="tb-v">{p.state === "ok" ? (p.close ? `close ${day(p.close, false)}` : "loaded") : (p.text ?? "missing")}</b>
    </div>
  );
}

function Menu({ sheet, waiting, onMore, moreOpen, go }: Pick<Props, "sheet" | "waiting" | "onMore" | "moreOpen" | "go">) {
  const at = MENU.find((m) => m.id === sheet) as (typeof MENU)[number];
  return (
    <nav className="tb-menu" aria-label="Sheets">
      {/* Fladen bag det valgte blad er ét fast element, så den glider hen til det næste */}
      <ViewTransition name="sheet-mark" share="mark" default="none">
        <i className="tb-mark" style={{ left: `${at.left}%`, width: `${at.width}%` }} aria-hidden />
      </ViewTransition>
      {SHEETS.map((s, i) => (
        <SheetLink key={s.id} href={s.href} go={go} style={{ width: `${MENU[i].width}%` }} aria-current={sheet === s.id ? "page" : undefined} title={`${s.desc} (${s.key})`} className="tb-s">
          {s.name}
          {s.id === "terminal" && waiting && <i className="tb-wait" aria-label="Something is waiting for you" />}
        </SheetLink>
      ))}
      <button type="button" className="tb-s" style={{ width: `${MENU[MENU.length - 1].width}%` }} aria-current={sheet === "mere" ? "page" : undefined} aria-haspopup="dialog" aria-expanded={moreOpen} title="All sheets, help and welcome (6)" onClick={onMore}>
        More
      </button>
    </nav>
  );
}

export function TitleBlock(p: Props) {
  const now = useNow();
  const { scale } = p.info;
  return (
    <aside className={cls("tb", p.kind === "lang" && "tb-flat")} aria-label="Title block">
      <Menu sheet={p.sheet} waiting={p.waiting} onMore={p.onMore} moreOpen={p.moreOpen} go={p.go} />
      {p.view && p.kind === "tegning" && <Parts view={p.view} ws={p.ws} go={p.go} />}
      <Clocks />
      <div className="tb-c tb-mt5">
        <Mt5Live onWatch={p.onWatch} />
      </div>
      {scale && (
        <div className="tb-c tb-scale" title="The distance from entry to stop in the chosen pair">
          <span className="tb-k">Scale {scale.sym}</span>
          <b className="tb-v">1 R = {num(scale.pips, 0)} pips</b>
        </div>
      )}
      <PriceAge info={p.info} />
      <AccountMenu info={p.info} now={now} go={p.go} />
    </aside>
  );
}

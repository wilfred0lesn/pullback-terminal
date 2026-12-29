"use client";

// Tegningslisten (Mere): alle sider, alle dele af Terminal, de egne skærme, Pine, hjælp og velkomst. En linje til hver, med tasten eller koden.
import { Fragment, useState } from "react";
import { cls } from "@/lib/format";
import { FUNCTIONS } from "@/lib/functions";
import { FN_PAGE, MORE_KEY, PADS, PARTS, SHEETS } from "@/lib/sheets";
import { PAGES, type PageId, type View } from "@/lib/views";
import { Modal } from "../modals";
import { codeText } from "../storedText";
import { SheetLink } from "./SheetLink";
import { StrokeKey } from "./StrokeKey";

const codeOf = (href: string) => FUNCTIONS.find((f) => (href === "/beregner" ? f.code === "LOT" : FN_PAGE[f.code] === href))?.code;
/** Grupperne i views.ts er nøgler; navnet på skærmen står her */
const NAME: Record<string, string> = { "Værktøj": "Tools" };

export function SheetList({ page, view, ws, go, onHelp, onClose }: { page: PageId; view: View | null; ws: number; go?: (href: string) => boolean; onHelp: () => void; onClose: () => void }) {
  const [key, setKey] = useState(false);
  const row = (o: { href: string; name: string; desc: string; key?: string; on?: boolean }) => (
    <li key={o.href + o.name}>
      <SheetLink href={o.href} go={go} onDone={onClose} className={cls("sl-row", o.on && "on")} aria-current={o.on ? "page" : undefined}>
        <b>{o.name}</b>
        <span>{o.desc}</span>
        {o.key && <kbd>{codeText(o.key)}</kbd>}
      </SheetLink>
    </li>
  );
  // Navnene på grupperne står i views.ts: først test, så værktøj
  const groups = [...new Set(PAGES.flatMap((p) => (p.group ? [p.group as string] : [])))];
  const others = (g: string) => PAGES.filter((p) => p.group === g).map((p) => row({ href: p.href, name: p.name, desc: p.desc, key: codeOf(p.href), on: page === p.id }));
  if (key)
    return (
      <Modal title="Key" onClose={onClose}>
        <p className="note">What the strokes mean</p>
        <StrokeKey />
        <button type="button" className="btn" onClick={() => setKey(false)}>
          Back to the list
        </button>
      </Modal>
    );
  return (
    <Modal title="Sheets" size="wide" onClose={onClose}>
      <div className="sl">
        <section>
          <h3>Sheets</h3>
          <ul>{SHEETS.map((s) => row({ ...s, on: page === "fx" ? ws === 0 && (s.id === "marked" ? view === "marked" : s.id === "terminal" && view === "overblik") : page === s.id }))}</ul>
          <h3>Parts of Terminal</h3>
          <ul>{PARTS.filter(([id]) => id !== "overblik").map(([id, name, desc]) => row({ href: `/?v=${id}`, name, desc, on: page === "fx" && ws === 0 && view === id }))}</ul>
          <h3>Own screens</h3>
          <ul>{PADS.map((n) => row({ href: `/?ws=${n}`, name: `Screen ${n}`, desc: "Choose prices, news and TV yourself", key: `BLP ${n}`, on: page === "fx" && ws === n }))}</ul>
        </section>
        <section>
          {groups.slice(0, -1).map((g) => (
            <Fragment key={g}>
              <h3>{NAME[g] ?? g}</h3>
              <ul>{others(g)}</ul>
            </Fragment>
          ))}
          <h3>{NAME[groups.at(-1) ?? ""] ?? groups.at(-1)}</h3>
          <ul>
            {others(groups.at(-1) ?? "")}
            {row({ href: "/?fn=PINE", name: "Pine", desc: "Copy the latest TradingView scripts", key: "PINE" })}
          </ul>
          <h3>Help</h3>
          <ul>
            <li>
              <button
                type="button"
                className="sl-row"
                onClick={() => {
                  onClose();
                  onHelp();
                }}
              >
                <b>Help</b>
                <span>Daily routine and all functions</span>
                <kbd>?</kbd>
              </button>
            </li>
            <li>
              <button type="button" className="sl-row" onClick={() => setKey(true)}>
                <b>Key</b>
                <span>What the strokes mean</span>
              </button>
            </li>
            {row({ href: "/?velkommen=1", name: "Welcome", desc: "The most important thing today, before the terminal opens" })}
          </ul>
        </section>
      </div>
      <p className="note">
        <kbd>{MORE_KEY}</kbd> opens the list. Type a name, a number or a code anywhere to go straight there.
      </p>
    </Modal>
  );
}

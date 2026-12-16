"use client";

// Launchpad (BLP): et gitter af felter, hvor hvert felt viser en valgfri boks.
// Skillelinjerne kan trækkes, og hvert skærmbillede kan åbnes i sit eget vindue til en ekstra skærm.

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cls } from "@/lib/format";
import { dragSplit, gridTemplate, MAX_SPLIT, regrid, setTile, WIDGETS, WORKSPACES, type Layout, type Tile, type WidgetId } from "@/lib/launchpad";

/** Fuld skærm til en ekstra skærm. Kan browseren det ikke (fx iPhone), sker der ingenting. */
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  } catch {
    // ikke understøttet
  }
}

// ── Bjælken med skærmbilleder ─────────────────────────────────────────────
export function LaunchBar(props: {
  ws: number;
  onWs: (ws: number) => void;
  layout: Layout;
  onChange: (l: Layout) => void;
  editing: boolean;
  onEditing: (v: boolean) => void;
  onReset: () => void;
  onPopout: () => void;
}) {
  const { ws, layout } = props;
  const step = (label: string, n: number, set: (v: number) => void) => (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" disabled={n <= 1} onClick={() => set(n - 1)} aria-label={`Færre ${label}`}>
        −
      </button>
      <b>{n}</b>
      <button type="button" disabled={n >= MAX_SPLIT} onClick={() => set(n + 1)} aria-label={`Flere ${label}`}>
        +
      </button>
    </span>
  );
  return (
    <div className="padbar" role="toolbar" aria-label="Launchpad">
      <span className="lbl">LAUNCHPAD</span>
      <span className="seg" role="group" aria-label="Skærmbillede">
        <button type="button" className={cls(ws === 0 && "on")} aria-pressed={ws === 0} onClick={() => props.onWs(0)}>
          STANDARD
        </button>
        {WORKSPACES.map((n) => (
          <button key={n} type="button" className={cls(ws === n && "on")} aria-pressed={ws === n} onClick={() => props.onWs(n)} title={`Skærmbillede ${n}`}>
            {n}
          </button>
        ))}
      </span>
      {ws > 0 && (
        <>
          <span className="lbl">RÆKKER</span>
          {step("rækker", layout.rows.length, (v) => props.onChange(regrid(layout, v, layout.cols.length)))}
          <span className="lbl">KOLONNER</span>
          {step("kolonner", layout.cols.length, (v) => props.onChange(regrid(layout, layout.rows.length, v)))}
          <button type="button" className={cls("btn sm", props.editing && "pri")} aria-pressed={props.editing} onClick={() => props.onEditing(!props.editing)}>
            {props.editing ? "✓ FÆRDIG" : "✎ VÆLG BOKSE"}
          </button>
          <button type="button" className={cls("btn sm", layout.compact && "pri")} aria-pressed={layout.compact} onClick={() => props.onChange({ ...layout, compact: !layout.compact })} title="Skjul toplinjen og kursbåndet">
            KOMPAKT
          </button>
          <button type="button" className="btn sm" onClick={props.onReset} title="Tilbage til startopsætningen for dette skærmbillede">
            NULSTIL
          </button>
          <span className="sp" />
          <button type="button" className="btn sm" onClick={props.onPopout} title="Åbn dette skærmbillede i et nyt vindue, som du kan trække over på en anden skærm">
            ↗ NYT VINDUE
          </button>
          <button type="button" className="btn sm" onClick={toggleFullscreen} title="Fyld hele skærmen med dette skærmbillede (Esc afslutter)">
            ⛶ FULD SKÆRM
          </button>
        </>
      )}
      {ws === 0 && <span className="hint">Vælg 1–4 for dine egne skærmbilleder: flere charts, nyheder og TV side om side, også på flere skærme.</span>}
    </div>
  );
}

// ── Gitteret ──────────────────────────────────────────────────────────────
/** Mellemrum mellem felterne i px (samme som gap i .pad) */
const GAP = 6;

interface Drag {
  axis: "cols" | "rows";
  index: number;
  last: number;
}

export function Launchpad(props: {
  layout: Layout;
  onChange: (l: Layout) => void;
  editing: boolean;
  syms: string[];
  render: (tile: Tile, index: number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Under et træk vises et udkast; layoutet gemmes først, når musen slippes
  const [draft, setDraft] = useState<Layout | null>(null);
  const draftRef = useRef<Layout | null>(null);
  const drag = useRef<Drag | null>(null);
  const l = draft ?? props.layout;

  const start = (axis: Drag["axis"], index: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { axis, index, last: axis === "cols" ? e.clientX : e.clientY };
    draftRef.current = props.layout;
    setDraft(props.layout);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const r = box.current?.getBoundingClientRect();
    if (!d || !r) return;
    const base = draftRef.current ?? props.layout;
    const pos = d.axis === "cols" ? e.clientX : e.clientY;
    // Pladsen felterne deler: gitteret uden kant og mellemrum, så skillelinjen følger musen præcist
    const size = (d.axis === "cols" ? r.width : r.height) - 12 - GAP * (base[d.axis].length - 1);
    if (!(size > 0)) return;
    const delta = (pos - d.last) / size;
    d.last = pos;
    const next = { ...base, [d.axis]: dragSplit(base[d.axis], d.index, delta) };
    draftRef.current = next;
    setDraft(next);
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    const done = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (done) props.onChange(done);
  };
  const nudge = (axis: Drag["axis"], index: number) => (e: React.KeyboardEvent) => {
    const dir = axis === "cols" ? (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0) : e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    props.onChange({ ...props.layout, [axis]: dragSplit(props.layout[axis], index, dir * 0.02) });
  };

  // Midten af mellemrummet efter felt i: 6px kant + andelen af pladsen uden mellemrum + de mellemrum der ligger før
  const edges = (fr: number[]) => {
    const out: string[] = [];
    let acc = 0;
    for (let i = 0; i < fr.length - 1; i++) {
      acc += fr[i];
      out.push(`calc(${6 + GAP * i + GAP / 2}px + (100% - ${12 + GAP * (fr.length - 1)}px) * ${Math.round(acc * 1e5) / 1e5})`);
    }
    return out;
  };

  return (
    <div ref={box} className={cls("pad", props.editing && "editing", draft && "dragging")} style={{ gridTemplateColumns: gridTemplate(l.cols), gridTemplateRows: gridTemplate(l.rows) }}>
      {l.tiles.map((tile, i) => (
        <div key={i} className="tile">
          {props.editing && (
            <div className="tile-edit">
              <select className="inp" aria-label={`Boks i felt ${i + 1}`} value={tile.w} onChange={(e) => props.onChange(setTile(props.layout, i, { w: e.target.value as WidgetId }))}>
                {WIDGETS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              {tile.w === "chart" && (
                <select className="inp" aria-label={`Par i felt ${i + 1}`} value={tile.sym ?? props.syms[0] ?? ""} onChange={(e) => props.onChange(setTile(props.layout, i, { sym: e.target.value }))}>
                  {props.syms.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {props.render(tile, i)}
        </div>
      ))}
      {edges(l.cols).map((x, i) => (
        <div
          key={`c${i}`}
          className="split col"
          style={{ left: x }}
          role="separator"
          aria-orientation="vertical"
          aria-label={`Skillelinje mellem kolonne ${i + 1} og ${i + 2}`}
          tabIndex={0}
          onPointerDown={start("cols", i)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={nudge("cols", i)}
        />
      ))}
      {edges(l.rows).map((y, i) => (
        <div
          key={`r${i}`}
          className="split row"
          style={{ top: y }}
          role="separator"
          aria-orientation="horizontal"
          aria-label={`Skillelinje mellem række ${i + 1} og ${i + 2}`}
          tabIndex={0}
          onPointerDown={start("rows", i)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={nudge("rows", i)}
        />
      ))}
    </div>
  );
}

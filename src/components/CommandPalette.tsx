"use client";

// Ctrl+K / ⌘K: hurtig-palet til at hoppe mellem paneler, åbne funktioner og skifte par. Ingen afhængigheder.
// Paletten kører kun det, kommandolinjen allerede kan (samme runCmd) — den er bare en hurtigere vej dertil.
import { useEffect, useMemo, useRef, useState } from "react";
import { cls } from "@/lib/format";

export interface PaletteItem {
  /** Teksten der sendes til kommandolinjen */
  run: string;
  code: string;
  name: string;
  desc?: string;
  group: string;
}

function score(it: PaletteItem, q: string): number {
  if (!q) return 0;
  const code = it.code.toUpperCase();
  const name = it.name.toUpperCase();
  if (code === q) return 0;
  if (code.startsWith(q)) return 1;
  if (name.startsWith(q)) return 2;
  if (name.includes(q) || code.includes(q)) return 3;
  if ((it.desc ?? "").toUpperCase().includes(q)) return 4;
  return 99;
}

export function CommandPalette({ items, onRun, onClose }: { items: PaletteItem[]; onRun: (run: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const query = q.trim().toUpperCase();
  const list = useMemo(
    () =>
      items
        .map((it, i) => ({ it, i, s: score(it, query) }))
        .filter((x) => x.s < 99)
        .sort((a, b) => a.s - b.s || a.i - b.i)
        .slice(0, 40)
        .map((x) => x.it),
    [items, query],
  );
  const cur = Math.min(active, Math.max(0, list.length - 1));

  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    listRef.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const pick = (it: PaletteItem | undefined) => {
    if (!it) return;
    onClose();
    onRun(it.run);
  };

  return (
    <div className="pal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pal" role="dialog" aria-modal="true" aria-label="Hurtig-palet">
        <div className="pal-in">
          <span className="pal-k" aria-hidden>
            ⌘K
          </span>
          <input
            ref={input}
            value={q}
            placeholder="Søg efter side, panel, funktion eller par…"
            aria-label="Søg"
            aria-controls="pal-list"
            aria-activedescendant={list[cur] ? `pal-${cur}` : undefined}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(list.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(list[cur]);
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        {list.length === 0 ? (
          <div className="pal-empty">Intet matcher «{q}». Prøv fx ORDRER, ECO eller EURUSD.</div>
        ) : (
          <ul id="pal-list" className="pal-list" role="listbox" ref={listRef}>
            {list.map((it, i) => (
              <li
                key={`${it.group}-${it.code}`}
                id={`pal-${i}`}
                role="option"
                aria-selected={i === cur}
                className={cls(i === cur && "on")}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(it);
                }}
              >
                <span className="pal-g">{it.group}</span>
                <b>{it.code}</b>
                <span className="pal-n">{it.name}</span>
                {it.desc && <span className="pal-d">{it.desc}</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="pal-f">
          <span>↑↓ vælg</span>
          <span>↵ kør</span>
          <span>/ kommandolinje</span>
          <span>? hjælp</span>
        </div>
      </div>
    </div>
  );
}

"use client";

// Menuen øverst på alle sider: fire hovedsider og to grupper. ⌘K søger i det hele, også uden for terminalen.
import { dialogOpen } from "@/lib/dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cls } from "@/lib/format";
import { FUNCTIONS } from "@/lib/functions";
import { linkable, PAGES, VIEWS, type PageId } from "@/lib/views";
import { CommandPalette, type PaletteItem } from "../CommandPalette";

const GROUPS = ["Test", "Værktøj"] as const;

export function ScreenTabs({ active, onSearch }: { active: PageId; /** Terminalen har sin egen, større palet */ onSearch?: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const router = useRouter();
  const own = !onSearch;
  const shown = useRef(false);
  useEffect(() => {
    shown.current = palette;
  }, [palette]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !nav.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  useEffect(() => {
    if (!own) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      // En åben dialog beholder tastaturet; paletten selv lukkes med den samme genvej
      if (!shown.current && dialogOpen()) return;
      e.preventDefault();
      setPalette((v) => !v);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [own]);

  const link = (p: (typeof PAGES)[number], inMenu = false) => (
    <Link
      key={p.id}
      href={p.href}
      className={cls(inMenu ? "nav-item" : "screen-tab", active === p.id && "on")}
      aria-current={active === p.id ? "page" : undefined}
      onClick={() => setOpen(null)}
    >
      {inMenu ? (
        <>
          <b>{p.name}</b>
          <span>{p.desc}</span>
        </>
      ) : (
        p.name
      )}
    </Link>
  );

  return (
    <nav className="screen-tabs" aria-label="Sider" ref={nav}>
      {PAGES.filter((p) => !p.group).map((p) => link(p))}
      {GROUPS.map((g) => {
        const pages = PAGES.filter((p) => p.group === g);
        const here = pages.find((p) => p.id === active);
        return (
          <div key={g} className="nav-group">
            <button type="button" className={cls("screen-tab", here && "on")} aria-expanded={open === g} onClick={() => setOpen((o) => (o === g ? null : g))}>
              {here && <span className="nav-here">{here.name}</span>}
              <span className={cls(here && "nav-g")}>{g}</span>
              <i className="nav-caret" aria-hidden />
            </button>
            {open === g && <div className="nav-menu">{pages.map((p) => link(p, true))}</div>}
          </div>
        );
      })}
      <button type="button" className="screen-tab nav-search" onClick={() => (onSearch ? onSearch() : setPalette(true))} title="Søg efter sider, paneler, funktioner og par (⌘K)">
        <span>Søg</span>
        <kbd>⌘K</kbd>
      </button>
      {palette && (
        // Tastetryk i paletten må ikke nå sidens egne genveje
        <div onKeyDown={(e) => !(e.metaKey || e.ctrlKey) && e.stopPropagation()}>
          <CommandPalette items={ITEMS} onRun={(href) => router.push(href)} onClose={() => setPalette(false)} />
        </div>
      )}
    </nav>
  );
}

/** Uden for terminalen er alt i paletten en adresse */
const ITEMS: PaletteItem[] = [
  ...PAGES.map((p) => ({ run: p.href, code: p.name, name: p.desc, group: "SIDE" })),
  ...VIEWS.map(([id, name, desc]) => ({ run: `/?v=${id}`, code: name, name: desc, group: "TERMINAL" })),
  ...FUNCTIONS.filter((f) => linkable(f.code)).map((f) => ({ run: `/?fn=${f.code}`, code: f.code, name: f.name, desc: f.desc, group: f.group })),
];

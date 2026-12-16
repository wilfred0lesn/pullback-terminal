"use client";

// Kommandolinje i Bloomberg-stil: skriv en funktionskode eller et par, få forslag mens du skriver, Enter = <GO>.
// Enter kører det skrevne; er det ikke selv en gyldig kode/et gyldigt symbol, køres det øverste forslag.

import { useEffect, useRef, useState, type RefObject } from "react";
import { cls } from "@/lib/format";
import { suggest, type Suggestion } from "@/lib/functions";

export function CommandLine({
  syms,
  onRun,
  inputRef,
  suggestFn,
  accepts,
  placeholder = "FXC · ECO · EURUSD HP · BAL 9150.20 · HJÆLP",
}: {
  syms: string[];
  onRun: (text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  /** Egne forslag (aktiesiden); standard er FX-terminalens funktioner og par */
  suggestFn?: (raw: string) => Suggestion[];
  /** Er teksten selv en gyldig kommando? Hvis ikke, vælger Enter det øverste forslag. */
  accepts?: (text: string) => boolean;
  placeholder?: string;
}) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const sugg = (raw: string) => (suggestFn ? suggestFn(raw) : suggest(raw, syms));
  const list = open ? sugg(value) : [];

  const place = () => {
    const r = form.current?.getBoundingClientRect();
    if (r) setBox({ left: r.left, top: r.bottom, width: Math.max(260, r.width) });
  };
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const run = (text: string) => {
    onRun(text);
    setValue("");
    close();
  };

  // Listen står fast på skærmen: luk den, hvis siden rulles eller vinduet ændres
  useEffect(() => {
    if (!open) return;
    const off = () => setOpen(false);
    window.addEventListener("scroll", off, { passive: true });
    window.addEventListener("resize", off);
    return () => {
      window.removeEventListener("scroll", off);
      window.removeEventListener("resize", off);
    };
  }, [open]);

  return (
    <form
      ref={form}
      className="cmd"
      onSubmit={(e) => {
        e.preventDefault();
        if (active >= 0 && list[active]) return run(list[active].run);
        const top = value.trim() && accepts && !accepts(value) ? sugg(value)[0] : undefined;
        run(top ? top.run : value);
      }}
    >
      <span>&gt;</span>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setActive(-1);
          setOpen(true);
          place();
        }}
        onFocus={() => {
          place();
          setOpen(true);
        }}
        onBlur={() => window.setTimeout(close, 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && list.length) {
            e.preventDefault();
            setActive((a) => Math.min(list.length - 1, a + 1));
          } else if (e.key === "ArrowUp" && list.length) {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Tab" && list.length) {
            e.preventDefault();
            setValue(list[Math.max(0, active)].run);
            setActive(-1);
          } else if (e.key === "Escape") {
            setValue("");
            close();
            (e.target as HTMLInputElement).blur();
          }
        }}
        placeholder={placeholder}
        aria-label="Kommandolinje"
        role="combobox"
        aria-expanded={list.length > 0}
        aria-controls="cmd-sug"
        aria-autocomplete="list"
        spellCheck={false}
        autoComplete="off"
      />
      <kbd>GO</kbd>
      {list.length > 0 && box && (
        <ul id="cmd-sug" className="cmd-sug" role="listbox" style={{ left: box.left, top: box.top, width: box.width }}>
          {list.map((s, i) => (
            <li
              key={s.run}
              role="option"
              aria-selected={i === active}
              className={cls(i === active && "on")}
              onMouseDown={(e) => {
                e.preventDefault();
                run(s.run);
              }}
            >
              <b>{s.code}</b>
              <span>{s.name}</span>
              <kbd>GO</kbd>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

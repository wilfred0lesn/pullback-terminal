"use client";

// Kommandolinjen: skriv et par, et nummer, et blad eller en funktionskode, og få forslag imens. Enter kører.
// Enter kører det skrevne; er det ikke selv en gyldig kode/et gyldigt symbol, køres det øverste forslag.

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { cls } from "@/lib/format";
import type { Suggestion } from "@/lib/functions";

const never = () => () => {};

export function CommandLine({
  onRun,
  inputRef,
  suggestFn,
  accepts,
  placeholder,
}: {
  onRun: (text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  suggestFn: (raw: string) => Suggestion[];
  /** Er teksten selv en gyldig kommando? Hvis ikke, vælger Enter det øverste forslag. */
  accepts?: (text: string) => boolean;
  placeholder?: string;
}) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const ready = useSyncExternalStore(never, () => true, () => false);
  const form = useRef<HTMLFormElement>(null);
  const list = open ? suggestFn(value) : [];

  const place = () => {
    const r = form.current?.getBoundingClientRect();
    if (!r) return;
    // Linjen ligger nederst på computeren og øverst på telefonen: listen åbner derhen, hvor der er plads
    const up = r.top > window.innerHeight / 2;
    setBox({ left: r.left, width: Math.min(window.innerWidth - r.left, Math.max(300, r.width)), ...(up ? { bottom: window.innerHeight - r.top } : { top: r.bottom }) });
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
        const top = value.trim() && accepts && !accepts(value) ? suggestFn(value)[0] : undefined;
        run(top ? top.run : value);
      }}
    >
      {/* Før siden er vågnet, er knappen slået fra. Så sender Enter ikke formularen af sig selv, og teksten bliver stående. */}
      <button type="submit" hidden disabled={!ready} />
      <span aria-hidden>/</span>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => {
          // "/" er genvejen til feltet og aldrig en del af en kommando
          setValue(e.target.value.replace(/^\s*\/+/, ""));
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
        aria-label="Command line"
        role="combobox"
        aria-expanded={list.length > 0}
        aria-controls="cmd-sug"
        aria-autocomplete="list"
        spellCheck={false}
        autoComplete="off"
      />
      {list.length > 0 && box && (
        <ul id="cmd-sug" className="cmd-sug" role="listbox" style={box}>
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
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

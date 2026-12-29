"use client";

// Skriv hvor som helst på siden: kommandolinjen får fokus og forslag med det samme.
// Første tegn sættes ind i linjen, så intet går tabt. Rører aldrig tastetryk, når man skriver i et andet felt,
// når en dialog er åben, eller når Cmd/Ctrl/Alt holdes nede. Telefoner uden tastatur sender ingen keydown
// uden for felter, så dér har det ingen effekt.

import { dialogOpen } from "@/lib/dialog";
import { useEffect, type RefObject } from "react";

/** Tegn der allerede er genveje på skærmen (fx 1–6, [ ] ? /) — de beholder deres betydning. */
export type Reserved = (key: string) => boolean;

function isEditable(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  // Afkrydsning, radio, knapper osv. tager ikke tekst
  const type = (el as HTMLInputElement).type;
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(type);
}

/** Sæt tekst i et React-styret input, så onChange kører (native setter + input-event). */
export function typeInto(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, input.value + text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const n = input.value.length;
  try {
    input.setSelectionRange(n, n);
  } catch {
    // nogle input-typer understøtter ikke markering
  }
}

export function useTypeToCommand(inputRef: RefObject<HTMLInputElement | null>, reserved: Reserved = () => false, on = true) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Kun ét synligt tegn; mellemrum ruller siden og starter aldrig en kommando
      if (e.key.length !== 1 || e.key === " ") return;
      const input = inputRef.current;
      if (!input || input.disabled) return;
      if (document.activeElement === input) return;
      if (isEditable(e.target as Element) || isEditable(document.activeElement)) return;
      // Åben dialog (egne felter, ESC lukker): lad den være
      if (dialogOpen()) return;
      if (reserved(e.key)) return;
      e.preventDefault();
      input.focus({ preventScroll: true });
      typeInto(input, e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inputRef, reserved, on]);
}

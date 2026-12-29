"use client";

/** Arket ruller selv, ikke vinduet. Rul det synlige ark til toppen, fx når en ny runde begynder. */
export function scrollSheetTop() {
  window.scrollTo({ top: 0 }); // telefonen: her ruller hele siden
  for (const el of document.querySelectorAll<HTMLElement>(".sheet > main")) if (el.checkVisibility()) el.scrollTop = 0;
}

"use client";

// Mål på et element. Hele siden deler én ResizeObserver, så tyve små tegninger ikke giver tyve observatører.
import { useEffect, useRef, useState, type RefObject } from "react";

const seen = new Map<Element, (w: number, h: number) => void>();
let ro: ResizeObserver | null = null;

function watch(el: Element, f: (w: number, h: number) => void) {
  ro ??= new ResizeObserver((all) => {
    for (const e of all) seen.get(e.target)?.(Math.round(e.contentRect.width), Math.round(e.contentRect.height));
  });
  seen.set(el, f);
  ro.observe(el);
  return () => {
    seen.delete(el);
    ro?.unobserve(el);
  };
}

/** [ref, bredde, højde]. Begge er 0, til elementet er målt første gang. */
export function useSize<T extends HTMLElement = HTMLDivElement>(): [RefObject<T | null>, number, number] {
  const ref = useRef<T>(null);
  const [[w, h], set] = useState([0, 0]);
  useEffect(() => {
    const el = ref.current;
    return el ? watch(el, (a, b) => set((old) => (old[0] === a && old[1] === b ? old : [a, b]))) : undefined;
  }, []);
  return [ref, w, h];
}

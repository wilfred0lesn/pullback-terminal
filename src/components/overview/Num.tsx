"use client";

// Et tal, der løber til sin nye værdi, når det ændrer sig. Første gang står det bare der, så siden aldrig viser et forkert tal ved start.
import { useEffect, useRef } from "react";

export function Num({ v, f, className }: { v: number | null | undefined; f: (v: number) => string; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const at = useRef<number | null>(null);
  const text = v == null || !Number.isFinite(v) ? "–" : f(v);
  const show = useRef(f);
  useEffect(() => {
    show.current = f;
  });
  useEffect(() => {
    const node = el.current;
    const from = at.current;
    const to = v == null || !Number.isFinite(v) ? null : v;
    at.current = to;
    if (!node || from == null || to == null || from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id = 0;
    let t0 = 0;
    const step = (t: number) => {
      t0 ||= t;
      const k = Math.min(1, (t - t0) / 450);
      const x = k === 1 ? to : from + (to - from) * (1 - (1 - k) ** 3);
      at.current = x;
      node.textContent = show.current(x);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(id);
      node.textContent = show.current(to);
    };
  }, [v]);
  // Skærmlæseren får altid det endelige tal
  return (
    <span className={className} aria-label={text}>
      <span ref={el} aria-hidden key={v == null ? "tom" : "tal"}>
        {text}
      </span>
    </span>
  );
}

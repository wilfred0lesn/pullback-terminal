"use client";

// Velkomstens tyve plader uden kurser: man er ikke logget ind, så der er intet at vise endnu.
import { useEffect, useRef } from "react";
import { drawPlates, type Plate } from "@/components/terminal/plates";

const EMPTY: Plate[] = Array.from({ length: 20 }, () => ({ sym: "", closes: [], step: null, plan: null, c: null }));

export function EmptyPlates() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    let born = 0;
    const loop = (now: number) => {
      const el = ref.current;
      const c = el?.getContext("2d");
      if (!el || !c) return;
      born ||= now;
      const [W, H] = [window.innerWidth, window.innerHeight];
      const k = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.round(W * k);
      el.height = Math.round(H * k);
      c.setTransform(k, 0, 0, k, 0, 0);
      const p = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : Math.min(1, (now - born) / 1000);
      // På en telefon fylder felterne mere end velkomstens tekst, så pladerne rykker op
      drawPlates(c, { W, H: W < 900 ? H * 0.8 : H, font: "monospace", plates: EMPTY, p, leave: 0, sel: null, at: { x: 0, y: 0 } });
      if (p < 1) id = requestAnimationFrame(loop);
    };
    const again = () => {
      cancelAnimationFrame(id);
      id = requestAnimationFrame(loop);
    };
    again();
    window.addEventListener("resize", again);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", again);
    };
  }, []);
  return <canvas ref={ref} aria-hidden />;
}

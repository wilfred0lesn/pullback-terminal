"use client";

// Små instrumentdele til /lab-ui: punktmatrix-ord, segmentbjælke og målefelt.

import type { ReactNode } from "react";
import type { Stage } from "@/lib/labui/model";
import { cls } from "@/lib/format";

export const STAGE_WORD: Record<Stage, string> = { scan: "SCAN", filter: "FILTER", ready: "KLAR", blocked: "BLOKERET", active: "AKTIV" };

/** Valutafarver: fast rækkefølge (samme som CURRENCIES), altid vist sammen med valutaens navn. */
export const CCY_COLOR: Record<string, string> = {
  USD: "#338ced",
  EUR: "#e76624",
  GBP: "#00a888",
  JPY: "#d28e05",
  AUD: "#e24d8b",
  NZD: "#0aac23",
  CAD: "#9887ef",
  CHF: "#eb6263",
};

// 5×7-tegn, én byte pr. række (kun de bogstaver, statusordene bruger)
const GLYPH: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  N: [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  Y: [0x11, 0x11, 0x11, 0x0a, 0x04, 0x04, 0x04],
  "-": [0, 0, 0, 0x1f, 0, 0, 0],
};

/** Ord i punktmatrix. `cells` holder displayets bredde fast, så layoutet ikke hopper mellem tilstande. */
export function DotWord({ word, cells = word.length }: { word: string; cells?: number }) {
  const lit: string[] = [];
  const off: string[] = [];
  const dot = (x: number, y: number) => `M${x + 0.1},${y + 0.1}h.8v.8h-.8z`;
  for (let n = 0; n < cells; n++) {
    const g = GLYPH[word[n]];
    for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) ((g?.[y] ?? 0) & (0x10 >> x) ? lit : off).push(dot(n * 6 + x, y));
  }
  return (
    <svg className="ob-dots" viewBox={`0 0 ${cells * 6 - 1} 7`} role="img" aria-label={word}>
      <path d={off.join("")} className="off" />
      <path d={lit.join("")} className="lit" />
    </svg>
  );
}

/** Segmentbjælke, 0–1. Ukendt værdi tegnes som en tom bjælke. */
export function Segs({ v, n = 20, tone }: { v: number | null; n?: number; tone?: "warn" | "bad" }) {
  const on = v === null ? 0 : Math.min(n, Math.ceil(Math.max(0, v) * n - 1e-9));
  return (
    <span className={cls("ob-segs", tone)} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < on ? "on" : undefined} />
      ))}
    </span>
  );
}

export function Cell({ k, children, sub, className }: { k: string; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cls("ob-cell", className)}>
      <span className="k">{k}</span>
      <span className="v">{children}</span>
      {sub !== undefined && <span className="s">{sub}</span>}
    </div>
  );
}

export function Head({ t, children }: { t: string; children?: ReactNode }) {
  return (
    <header className="ob-h">
      <h2>{t}</h2>
      <span className="rule" />
      {children}
    </header>
  );
}

export const Side = ({ side }: { side: number }) => (
  <span className={side > 0 ? "ob-long" : side < 0 ? "ob-short" : "ob-mute"}>{side > 0 ? "▲ LONG" : side < 0 ? "▼ SHORT" : "· NEUTRAL"}</span>
);

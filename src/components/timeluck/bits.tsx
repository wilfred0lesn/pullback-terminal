"use client";

import { useEffect, useRef, useState } from "react";
import { cls } from "@/lib/format";
import { ScreenTabs } from "../stocks/ScreenTabs";

export function Shell({ name, sub, active, children }: { name: string; sub: string; active: "tid" | "held" | "crypto"; children: React.ReactNode }) {
  return (
    <div className="term fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · {name}</div>
            <div className="brand-sub">{sub}</div>
          </div>
        </div>
        <ScreenTabs active={active} />
      </header>
      <main className="bl tl">{children}</main>
    </div>
  );
}

export function Cell({ k, v, s, c }: { k: string; v: string; s: string; c?: string }) {
  return (
    <div className="ob-cell">
      <span className="k">{k}</span>
      <span className={cls("v", c)}>{v}</span>
      <span className="s">{s}</span>
    </div>
  );
}

export function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="tl-pick">
      <span>{label}</span>
      <div className="seg">
        {options.map(([v, text]) => (
          <button key={v} type="button" className={cls(v === value && "on")} aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function useSize(): [React.RefObject<HTMLDivElement | null>, number, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [[w, h], set] = useState([0, 0]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => set([Math.round(e.contentRect.width), Math.round(e.contentRect.height)]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w, h];
}

export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

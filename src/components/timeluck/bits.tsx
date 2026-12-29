"use client";

// Fælles dele til værktøjssiderne: et område på arket, et tal med forklaring og en række valg.
import type { ReactNode } from "react";
import { cls } from "@/lib/format";

export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Et område på arket. `aside` står til højre for navnet. */
export function Area({ title, aside, className, flush, label, children }: { title: ReactNode; aside?: ReactNode; className?: string; flush?: boolean; label?: string; children: ReactNode }) {
  return (
    <section className={cls("panel", className)} aria-label={label}>
      <div className="panel-h">
        <h2 className="t">{title}</h2>
        {aside && <span className="m">{aside}</span>}
      </div>
      <div className={cls("panel-b", flush && "flush")}>{children}</div>
    </section>
  );
}

/** Et tal med navn og forklaring. Flere side om side ligger i .tal-row. */
export function Tal({ k, v, s, dim }: { k: string; v: ReactNode; s?: ReactNode; /** Ukendt eller endnu ikke vist */ dim?: boolean }) {
  return (
    <div className="tal">
      <span className="k">{k}</span>
      <b className={cls("v", dim && "is-dim")}>{v}</b>
      {s && <span className="s">{s}</span>}
    </div>
  );
}

/** Ét valg med få svar */
export function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="pk1" role="group" aria-label={label}>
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

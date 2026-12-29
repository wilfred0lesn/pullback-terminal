// Overskriften på et langt blad: titel, én sætning, sidens faner, og få tal eller knapper til højre.
import type { ReactNode } from "react";
import { cls } from "@/lib/format";

export function HeadRow({ title, sub, tag, tabs, facts, controls }: { title: string; sub?: ReactNode; tag?: string; tabs?: ReactNode; facts?: ReactNode; controls?: ReactNode }) {
  return (
    <header className="hr">
      <div className="hr-t">
        <h1>
          {title}
          {tag && <span className="act">{tag}</span>}
        </h1>
        {sub && <p>{sub}</p>}
      </div>
      {tabs && <div className="hr-tabs">{tabs}</div>}
      {(facts || controls) && (
        <div className="hr-r">
          {facts && <div className="facts">{facts}</div>}
          {controls}
        </div>
      )}
    </header>
  );
}

/** Et tal i overskriften. `sub` er spændet eller en kort forklaring. */
export function Fact({ k, children, sub, tone, title }: { k: string; children: ReactNode; sub?: ReactNode; tone?: string; title?: string }) {
  return (
    <div className="fact" title={title}>
      <span className="k">{k}</span>
      <b className={cls("v", tone)}>
        {children}
        {sub != null && sub !== "" && <small>{sub}</small>}
      </b>
    </div>
  );
}

/** Faner i overskriften. Den valgte står i blæk med en 2 px streg. `code` er koden til kommandolinjen. */
export function Tabs<T extends string>({ label, items, value, onPick }: { label: string; items: { id: T; name: string; code?: string; disabled?: boolean }[]; value: T | null; onPick: (id: T) => void }) {
  return (
    <div className="parts" role="group" aria-label={label}>
      {items.map((t) => (
        <button key={t.id} type="button" className={cls("part", t.id === value && "on")} aria-pressed={t.id === value} disabled={t.disabled} title={t.code ? `Type ${t.code}` : undefined} onClick={() => onPick(t.id)}>
          {t.name}
        </button>
      ))}
    </div>
  );
}

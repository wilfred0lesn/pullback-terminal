"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountView } from "@/lib/derive";
import { cls, signedUsd, sizeLabel, tone, usd } from "@/lib/format";

export function AccountSwitcher(props: {
  views: AccountView[];
  activeId: string;
  onSwitch: (id: string) => void;
  onNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const active = props.views.find((v) => v.a.id === props.activeId) ?? props.views[0];
  const s = active.a.settings;

  return (
    <div className="acct" ref={ref}>
      <button className="acct-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="kpi-l">
          KONTO ▾ {props.views.length > 1 ? `(${props.views.length})` : ""}
        </span>
        <span className="kpi-v">{active.a.name}</span>
        <span className="acct-sub">
          {sizeLabel(s.acctSize)} · {s.phase}
          {s.accType ? ` · ${s.accType}` : ""}
        </span>
      </button>
      {open && (
        <div className="acct-pop" role="listbox" aria-label="Vælg konto">
          {props.views.map((v) => {
            const st = v.a.settings;
            const pnl = st.balance - st.acctSize;
            const on = v.a.id === active.a.id;
            const alerts = v.d.exits.length;
            return (
              <button
                key={v.a.id}
                role="option"
                aria-selected={on}
                className={cls("acct-row", on && "on")}
                onClick={() => {
                  props.onSwitch(v.a.id);
                  setOpen(false);
                }}
              >
                <span className="white b">
                  {v.a.name}
                  {alerts > 0 && <span className="chip solid-amber" style={{ marginLeft: 6 }}>✕ {alerts}</span>}
                </span>
                <span className="r white">{usd(st.balance)}</span>
                <span className={cls("r", tone(pnl))}>{signedUsd(pnl, 0)}</span>
                <span className="dim">
                  {sizeLabel(st.acctSize)} · {st.phase}
                  {st.accType ? ` · ${st.accType}` : ""}
                </span>
                <span className="r dim">buffer {usd(v.d.budget.cushion, 0)}</span>
                <span className="r dim">
                  {v.d.slotsUsed}/{st.maxOpen} åbne
                </span>
              </button>
            );
          })}
          <button
            className="acct-new"
            onClick={() => {
              setOpen(false);
              props.onNew();
            }}
          >
            + NY KONTO
          </button>
        </div>
      )}
    </div>
  );
}

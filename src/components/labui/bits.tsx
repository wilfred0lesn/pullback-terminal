"use client";

// Små dele til MT5-cockpittet.

import type { ReactNode } from "react";
import type { Stage } from "@/lib/labui/model";
import { cls } from "@/lib/format";
import { Side } from "../drawing";

export const STAGE_WORD: Record<Stage, string> = { scan: "No trend", filter: "Waiting", ready: "Ready", blocked: "Blocked", active: "Open" };

/** Felt i statuslinjen (Mt5Bar) */
export function Cell({ k, children, sub, className }: { k: string; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cls("ob-cell", className)}>
      <span className="k">{k}</span>
      <span className="v">{children}</span>
      {sub !== undefined && <span className="s">{sub}</span>}
    </div>
  );
}

export const SideWord = ({ side }: { side: number }) => (
  <span className={cls("ck-side", !side && "dim")}>
    <Side side={side} label={false} /> {side > 0 ? "Buy" : side < 0 ? "Sell" : "None"}
  </span>
);

"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

/** Et link, Terminal kan åbne på stedet. Et klik med ⌘, Ctrl eller midterste knap er stadig et almindeligt link. */
export function SheetLink({ go, onDone, ...p }: ComponentProps<typeof Link> & { href: string; go?: (href: string) => boolean; onDone?: () => void }) {
  return (
    <Link
      {...p}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        onDone?.();
        if (go?.(p.href)) e.preventDefault();
      }}
    />
  );
}

"use client";

// Rammen om en tegning: måler pladsen, tegner i hele pixels og giver skærmlæseren en tekst.
import type { ReactNode, SVGProps } from "react";
import { cls } from "@/lib/format";
import { useSize } from "./useSize";

export interface Size {
  w: number;
  h: number;
}

/**
 * Fylder sin beholder, som derfor skal have en højde. `label` er tegningen i ord og skal indeholde de vigtige tal.
 * `children` får størrelsen i pixels og kaldes først, når den er kendt.
 */
export function Drawing({ label, className, height, children, ...svg }: { label: string; className?: string; /** Fast højde. Uden den bruges beholderens. */ height?: number; children: (s: Size) => ReactNode } & Omit<SVGProps<SVGSVGElement>, "children" | "height" | "className" | "ref">) {
  const [ref, w, h] = useSize();
  return (
    <div ref={ref} className={cls("dw", className)} style={height ? { height } : undefined}>
      {w > 0 && h > 0 ? (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} {...svg}>
          {children({ w, h })}
        </svg>
      ) : (
        <span className="sr">{label}</span>
      )}
    </div>
  );
}

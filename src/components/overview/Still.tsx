"use client";

// Terminalens ur tikker hvert sekund. Det, der ikke afhænger af uret, tegnes kun om, når et af tallene i `on` er skiftet.
import { memo, type ReactNode } from "react";

export const Still = memo(
  function Still({ render }: { on: readonly unknown[]; render: () => ReactNode }) {
    return <>{render()}</>;
  },
  (a, b) => a.on.length === b.on.length && a.on.every((x, i) => Object.is(x, b.on[i])),
);

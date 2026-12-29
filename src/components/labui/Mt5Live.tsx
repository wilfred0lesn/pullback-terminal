"use client";

import { useEffect, useState } from "react";
import { parseWatch, type Mt5Watch } from "@/lib/mt5watch";
import { Mt5Bar } from "./Mt5";

// Vagten på Mac'en melder inden for sekunder, når Algo Trading skiftes, så siden spørger ofte. Kaldet er én lille række.
const POLL_MS = 15_000;

/** Statuslinjen med rigtige data fra MT5-vagten. Uden svar vises den tomme SIGNAL-ONLY-linje. */
export function Mt5Live({ onWatch }: { onWatch?: (w: Mt5Watch | null) => void }) {
  const [s, setS] = useState<{ watch: Mt5Watch | null; now: number } | null>(null);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      const body = await fetch("/api/mt5").then((r) => (r.ok ? r.json() : null), () => null);
      // Fejler kaldet, beholdes meldingen, men dens alder regnes videre
      if (!stop) setS((old) => ({ watch: body ? parseWatch(body.watch) : (old?.watch ?? null), now: Date.now() }));
    };
    void load();
    const t = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  const watch = s?.watch ?? null;
  useEffect(() => onWatch?.(watch), [onWatch, watch]);
  return <Mt5Bar watch={s?.watch} now={s?.now} />;
}

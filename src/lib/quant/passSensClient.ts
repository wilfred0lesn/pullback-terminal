// Klient-indgang til PASS-følsomheden. Bruger en web worker, når browseren har det,
// ellers samme generator i hovedtråden med en pause mellem hvert punkt, så UI'et kan tegne.
import { passSensitivityProgressive, type PassSensRequest, type PassSensUpdate } from "./passSensJob";

export type PassSensEvent = PassSensUpdate | { kind: "error"; message: string };

/** Starter beregningen. Returnerer en cancel-funktion. */
export function runPassSensitivity(req: PassSensRequest, onEvent: (e: PassSensEvent) => void): () => void {
  let stopped = false;
  if (typeof Worker !== "undefined") {
    try {
      const w = new Worker(new URL("./passSens.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (ev: MessageEvent<PassSensEvent>) => {
        if (stopped) return;
        onEvent(ev.data);
        if (ev.data.kind === "error" || (ev.data.kind === "stage" && ev.data.final)) w.terminate();
      };
      w.onerror = (ev) => {
        if (!stopped) onEvent({ kind: "error", message: ev.message || "worker error" });
        w.terminate();
      };
      w.postMessage(req);
      return () => {
        stopped = true;
        w.terminate();
      };
    } catch {
      // falder tilbage til hovedtråden
    }
  }
  const it = passSensitivityProgressive(req);
  const tick = () => {
    if (stopped) return;
    try {
      const n = it.next();
      if (n.done) return;
      onEvent(n.value);
    } catch (e) {
      onEvent({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
  return () => {
    stopped = true;
  };
}

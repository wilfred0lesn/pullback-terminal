// MT5 Auto Trading-status (kun visning). Repoet har INGEN EA-heartbeat i dag; `Heartbeat` er kontrakten,
// en fremtidig kilde kan levere. Uden kilde er terminalen signal-only, og det er præcis, hvad der vises.

export interface Heartbeat {
  /** Har EA'en forbindelse til handelsserveren */
  connected: boolean;
  /** Tidspunkt for seneste heartbeat (epoch ms) */
  at: number;
  latencyMs: number;
  autoTrading: boolean;
  allowLive: boolean;
  magic: number;
  pairs: number;
  /** null = EA'en rapporterer ikke vagtstatus */
  guard: "ok" | "warn" | "halted" | null;
}

export type Mt5State = "live" | "signal" | "stale" | "offline";

/** Visningsgrænser for heartbeat-alder. Ikke handelsparametre. */
export const STALE_MS = 90_000;
export const OFFLINE_MS = 600_000;

export interface Mt5Status {
  state: Mt5State;
  label: "LIVE" | "SIGNAL-ONLY" | "STALE" | "OFFLINE";
  ageMs: number | null;
  detail: string;
  halted: boolean;
}

export function mt5Status(hb: Heartbeat | null, now: number): Mt5Status {
  if (!hb) return { state: "signal", label: "SIGNAL-ONLY", ageMs: null, detail: "Ingen EA-heartbeat koblet på · tjek i MT5, om EA'en selv handler", halted: false };
  const ageMs = Math.max(0, now - hb.at);
  const halted = hb.guard === "halted";
  const out = (state: Mt5State, label: Mt5Status["label"], detail: string): Mt5Status => ({ state, label, ageMs, detail, halted });
  if (!hb.connected || ageMs >= OFFLINE_MS) return out("offline", "OFFLINE", "EA ikke forbundet · handler IKKE automatisk");
  if (ageMs >= STALE_MS) return out("stale", "STALE", "Heartbeat forsinket · status er ikke bekræftet");
  if (!hb.autoTrading || !hb.allowLive) return out("signal", "SIGNAL-ONLY", !hb.autoTrading ? "AutoTrading er slået fra" : "AllowLive er slået fra");
  if (halted) return out("live", "LIVE", "Forbundet · FTMO-vagten har STOPPET nye ordrer");
  return out("live", "LIVE", "EA forbundet · AutoTrading og AllowLive til");
}

export type DemoMode = "feed" | "live" | "signal" | "stale" | "offline" | "halted";

export const DEMO_MODES: { id: DemoMode; label: string }[] = [
  { id: "feed", label: "REPO" },
  { id: "live", label: "LIVE" },
  { id: "signal", label: "SIGNAL-ONLY" },
  { id: "stale", label: "STALE" },
  { id: "offline", label: "OFFLINE" },
  { id: "halted", label: "GUARD HALT" },
];

/** SIMULERET heartbeat til demo-vælgeren. "feed" = repoets sande tilstand (ingen kilde). */
export function demoHeartbeat(mode: DemoMode, now: number): Heartbeat | null {
  if (mode === "feed") return null;
  const base: Heartbeat = { connected: true, at: now - 4_000, latencyMs: 38, autoTrading: true, allowLive: true, magic: 20261208, pairs: 20, guard: "ok" };
  if (mode === "signal") return { ...base, allowLive: false, autoTrading: false };
  if (mode === "stale") return { ...base, at: now - 214_000, latencyMs: 910 };
  if (mode === "offline") return { ...base, connected: false, at: now - 2_520_000, latencyMs: 0, guard: null };
  if (mode === "halted") return { ...base, guard: "halted" };
  return base;
}

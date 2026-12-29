"use client";

// Det, tegnebladet Terminal bruger ud over Term: den valgte handel, MT5 og de sjældne dialoger. Terminal.tsx ejer det hele.
import { createContext, useContext, type RefObject } from "react";
import type { OpenPosition } from "@/lib/derive";
import type { Plan } from "./plan";

export interface Desk {
  /** Handlen, der er valgt i listen, når parret har flere */
  tradeId: string | null;
  pick: (p: OpenPosition) => void;
  /** Hvad der forhindrer MT5 i at handle. null = intet kendt, eller vagten har aldrig meldt sig. */
  mt5: { short: string; fix: string; off: boolean } | null;
  /** Seneste fejl fra kursopdateringen */
  sysErr: string | null;
  openPhase: () => void;
  /** Velkomstens plade er netop landet i kurstegningen */
  landed: boolean;
  /** Målene i den kurstegning, der står på bladet nu. Velkomstens plade lander i dem. */
  planRef: RefObject<{ sym: string; plan: Plan } | null>;
}

const none = () => {};
export const DeskContext = createContext<Desk>({ tradeId: null, pick: none, mt5: null, sysErr: null, openPhase: none, landed: false, planRef: { current: null } });
export const useDesk = () => useContext(DeskContext);

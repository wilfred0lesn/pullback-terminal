"use client";

// Det valgte par, målestokken og kontoen huskes, mens man går fra blad til blad. Kun i hukommelsen: intet gemmes i browseren,
// og en ny indlæsning begynder forfra. Terminal skriver her, de andre sider læser.
import { useSyncExternalStore } from "react";
import type { AccountRow, Prices, ScaleInfo } from "./types";

export interface Memory {
  pair?: string;
  scale?: ScaleInfo | null;
  accounts?: AccountRow[];
  activeId?: string;
  prices?: Prices;
}

const EMPTY: Memory = {};
let mem: Memory = EMPTY;
const subs = new Set<() => void>();

export const memory = () => mem;
export function remember(patch: Memory) {
  mem = { ...mem, ...patch };
  subs.forEach((f) => f());
}
/** Ved log ud: den næste bruger må ikke se den forriges konti */
export function forget() {
  mem = EMPTY;
  subs.forEach((f) => f());
}
const sub = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const useMemory = () => useSyncExternalStore(sub, memory, () => EMPTY);

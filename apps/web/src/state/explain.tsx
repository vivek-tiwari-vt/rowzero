"use client";

import { useSyncExternalStore } from "react";
import { rememberedFlag } from "@/lib/flag";

const flag = rememberedFlag("rowzero-explain-all", () => localStorage);
const listeners = new Set<() => void>();

function write(on: boolean) {
  flag.write(on);
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

/** "Explain every chart": on or off for every chart card, remembered. */
export function useExplainAll() {
  return [useSyncExternalStore(subscribe, flag.read, () => false), write] as const;
}

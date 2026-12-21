"use client";

import { useReducedMotion } from "motion/react";

/** Run-once charts draw in over 300 ms; stream-fed charts (`live`) and reduced motion never animate marks. */
export function useDrawIn(live: boolean): boolean {
  const reduced = useReducedMotion();
  return !live && !reduced;
}

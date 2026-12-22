"use client";

import { MotionConfig, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/** Under `prefers-reduced-motion` everything is instant (docs/03 6): `reducedMotion` alone would still fade. */
export function MotionRoot({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <MotionConfig reducedMotion="user" skipAnimations={reduced ?? false}>
      {children}
    </MotionConfig>
  );
}

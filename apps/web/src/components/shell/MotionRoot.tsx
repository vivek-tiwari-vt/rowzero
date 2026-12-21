"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/** Under `prefers-reduced-motion` every motion component skips transform and layout animation (docs/03 2.6). */
export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

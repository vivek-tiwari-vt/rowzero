"use client";

import { motion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";

interface Props {
  animate: boolean;
  /** Seconds. */
  delay?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/** A 120 ms fade, delayed per column so a heat grid draws in from left to right. Plain element when not animating. */
export function Appear({ animate, delay = 0, className, style, children }: Props) {
  if (!animate) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <motion.div className={className} style={style} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.12, delay, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

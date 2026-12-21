"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SLIDE } from "@/lib/motion";

interface Props {
  side: "left" | "right";
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/** A panel that slides in from its edge over the flat scrim; a click on the scrim closes it. Render it inside `AnimatePresence` so it also slides out. */
export function Sheet({ side, label, onClose, children }: Props) {
  const offscreen = side === "left" ? "-100%" : "100%";
  return (
    <>
      <motion.div
        aria-hidden
        className="absolute inset-0 z-20 bg-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={SLIDE}
        onClick={onClose}
      />
      <motion.aside
        aria-label={label}
        className={cn("absolute inset-y-0 z-30 flex max-w-full flex-col bg-elevated shadow-float", side === "left" ? "left-0 w-rail" : "right-0 w-inspector")}
        initial={{ x: offscreen }}
        animate={{ x: 0 }}
        exit={{ x: offscreen }}
        transition={SLIDE}
      >
        {children}
      </motion.aside>
    </>
  );
}

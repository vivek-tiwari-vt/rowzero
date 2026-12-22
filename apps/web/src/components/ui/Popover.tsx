"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRef, type ReactNode } from "react";
import { useDismiss } from "@/hooks/useDismiss";
import { useFocusBack } from "@/hooks/useFocusBack";
import { cn } from "@/lib/cn";
import { POP } from "@/lib/motion";

interface Props {
  open: boolean;
  onClose: () => void;
  /** The control that opens it; it stays inside the dismiss area so its own click toggles cleanly. */
  trigger: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  /** Classes of the wrapper that holds the trigger, for bars that must let it shrink. */
  rootClassName?: string;
  className?: string;
}

/**
 * A floating layer that grows out of its button and shrinks back into it. Closes on outside press and Escape. Its width is
 * its own (its words, or a `w-*` from the caller), never the button's.
 */
export function Popover({ open, onClose, trigger, children, align = "left", rootClassName, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, open);
  useFocusBack(ref, open);
  return (
    <div ref={ref} className={cn("relative", rootClassName)}>
      {trigger}
      <AnimatePresence>
        {open ? (
          <motion.div
            {...POP}
            className={cn(
              "absolute top-full z-50 mt-1 w-max max-w-layer rounded-lg bg-elevated p-1 shadow-float",
              align === "left" ? "left-0 origin-top-left" : "right-0 origin-top-right",
              className,
            )}
          >
            {children}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

"use client";

import { useRef, type ReactNode } from "react";
import { useDismiss } from "@/hooks/useDismiss";
import { useFocusBack } from "@/hooks/useFocusBack";
import { cn } from "@/lib/cn";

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

/** A floating layer that scales from 0.96 out of its trigger. Closes on outside press and Escape. */
export function Popover({ open, onClose, trigger, children, align = "left", rootClassName, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, open);
  useFocusBack(ref, open);
  return (
    <div ref={ref} className={cn("relative", rootClassName)}>
      {trigger}
      {open ? (
        <div
          className={cn(
            "layer-pop absolute top-full z-50 mt-1 min-w-full rounded-lg bg-elevated p-1 shadow-float",
            align === "left" ? "left-0 origin-top-left" : "right-0 origin-top-right",
            className,
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

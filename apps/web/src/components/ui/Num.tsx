import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
  children: ReactNode;
  /** Unit in secondary text after the figure, e.g. `ms`. */
  unit?: string;
  className?: string;
}

/** Every number goes through this (or `.num`): tabular figures that do not shift as values change. */
export function Num({ children, unit, className }: Props) {
  return (
    <span className={cn("num", className)}>
      {children}
      {unit ? <span className="ml-1 text-secondary">{unit}</span> : null}
    </span>
  );
}

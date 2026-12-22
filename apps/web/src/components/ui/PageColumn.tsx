import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A page's column: its sides, its top and the space between its sections. `isNarrow` for rows of a name and its buttons. */
export function PageColumn({ isNarrow = false, className, children }: { isNarrow?: boolean; className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto flex w-full flex-col gap-12 px-4 pb-12 pt-4 md:px-12 md:pt-8", isNarrow ? "max-w-narrow" : "max-w-page", className)}>{children}</div>;
}

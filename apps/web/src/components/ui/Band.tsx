import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A navy band from edge to edge (the menu's colours, the same in both themes), with the page's column inside. */
export function Band({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div data-rail className={cn("bg-rail text-rail-text", className)}>
      <div className="mx-auto w-full max-w-site px-4">{children}</div>
    </div>
  );
}

/** The second choice on the navy ground: an outline. */
export const ON_NAVY = "border-rail-line text-rail-text hover:bg-rail-raised";

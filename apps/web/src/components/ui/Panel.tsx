import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
  title?: string;
  /** Right side of the heading row: one button or a figure. */
  actions?: ReactNode;
  /** A hairline around the zone; only for shell zones. */
  bordered?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A shell zone or a titled section: panel surface, 16 px padding, no radius. */
export function Panel({ title, actions, bordered = false, className, children }: Props) {
  return (
    <section className={cn("bg-panel p-4", bordered && "border", className)}>
      {title || actions ? (
        <header className="mb-4 flex min-h-control items-center justify-between gap-4">
          {title ? <h2 className="text-title font-semibold text-primary">{title}</h2> : <span />}
          {actions}
        </header>
      ) : null}
      {children}
    </section>
  );
}

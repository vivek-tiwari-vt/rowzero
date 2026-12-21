import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
  /** A mark before the title, such as a lane's colour dot. */
  lead?: ReactNode;
  title: string;
  /** What the tile covers, in muted text at the right of the header: "last 48 rows". A chart's compact legend can sit here too. */
  scope?: ReactNode;
  /** One control at the right of the header, after the scope. */
  action?: ReactNode;
  /** One sentence shown in the body instead of the children when there is nothing to show. */
  empty?: string;
  /** `elevated` for a tile that sits on a panel. */
  surface?: "panel" | "elevated";
  className?: string;
  children?: ReactNode;
}

/** The container for one chart or one repeated object. A tile never holds another tile. */
export function Tile({ lead, title, scope, action, empty, surface = "panel", className, children }: Props) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2 rounded-lg border p-3 shadow-tile", surface === "panel" ? "bg-panel" : "bg-elevated", className)}>
      <header className="flex min-h-control items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {lead}
          <h3 className="truncate text-dense font-medium text-secondary">{title}</h3>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {scope ? <span className="num text-micro text-muted">{scope}</span> : null}
          {action}
        </div>
      </header>
      {empty ? <p className="text-dense text-muted">{empty}</p> : children}
    </section>
  );
}

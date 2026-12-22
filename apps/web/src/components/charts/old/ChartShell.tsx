import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A chart with nothing to draw: its frame (a top and bottom hairline) and one sentence saying what will fill it. */
export function EmptyFrame({ height, text }: { height: number | "fill"; text: string }) {
  return (
    <div className="relative flex items-center" style={{ height: height === "fill" ? "100%" : height }}>
      <span aria-hidden className="absolute inset-x-0 top-0 border-t border-dotted" />
      <span aria-hidden className="absolute inset-x-0 bottom-0 border-t border-dotted" />
      <p className="text-dense text-muted">{text}</p>
    </div>
  );
}

interface Props {
  label: string;
  /** The sentence for an empty chart; when set the frame replaces the chart. */
  empty?: string | null;
  height: number;
  /** The chart fills the height of its parent instead of taking `height`. */
  fill?: boolean;
  table: ReactNode;
  /** Marks inside are buttons: the box is a labelled group, not an image, so they stay reachable. */
  interactive?: boolean;
  className?: string;
  children: ReactNode;
}

/** The accessible wrapper every chart shares: an image role with the chart's label, then its values as a hidden table. */
export function ChartShell({ label, empty, height, fill = false, table, interactive = false, className, children }: Props) {
  return (
    <figure className={cn("relative min-w-0", fill && "h-full", className)}>
      {empty ? (
        <div role="img" aria-label={`${label}. ${empty}`} className={fill ? "h-full" : undefined}>
          <EmptyFrame height={fill ? "fill" : height} text={empty} />
        </div>
      ) : (
        <>
          <div role={interactive ? "group" : "img"} aria-label={label} className={fill ? "h-full" : undefined}>
            {children}
          </div>
          {table}
        </>
      )}
    </figure>
  );
}

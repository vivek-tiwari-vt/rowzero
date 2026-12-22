import { motion } from "motion/react";
import type { TipContent, Tips } from "@/hooks/useTip";
import { cn } from "@/lib/cn";
import { Swatch } from "./Swatch";

interface Props extends TipContent {
  tips: Tips;
  isLeaving?: boolean;
  /** On a time chart: beside the line, at most 45% of the chart wide, and the date is in the pill on the axis. */
  isTrend?: boolean;
  /** The pill has no room for the whole date, so it stays here too. */
  isLabelCut?: boolean;
}

/** Beside the pointer, or the focused mark, and never outside the chart. */
export function Tooltip({ tips, label, rows, isLeaving, isTrend, isLabelCut }: Props) {
  return (
    // Two elements: motion moves the outer one; the inner one is plain, so its ref runs on every commit.
    <motion.div className="pointer-events-none absolute left-0 top-0 z-50 w-max max-w-full" style={{ x: tips.x, y: tips.y, ...(isTrend && { minWidth: "min(140px, 45%)", maxWidth: "45%" }) }}>
      <div
        ref={tips.place}
        onAnimationEnd={(event) => {
          // Or coming back from "leaving" would fade in a second time.
          delete event.currentTarget.dataset.tipIn;
          if (event.animationName === "tip-out") tips.gone();
        }}
        className={cn("flex flex-col gap-1 rounded-md bg-elevated p-2 shadow-float", isLeaving && "tip-out")}
      >
        <p className={cn("text-micro text-muted", isTrend && !isLabelCut && "tip-touch-label")}>{label}</p>
        {rows.map((row, index) => (
          <p key={index} className="flex flex-wrap items-center gap-x-4 text-dense text-secondary">
            {/* One item, so a long name takes a second line beside its dot and never drops under it. */}
            {row.color || row.label ? (
              <span className="flex min-w-0 max-w-full items-center gap-2">
                {row.color ? <Swatch color={row.color} /> : null}
                {row.label ? <span className="line-clamp-2 min-w-0">{row.label}</span> : null}
              </span>
            ) : null}
            <span className={row.isNote ? "min-w-0" : "num ml-auto min-w-0 max-w-full text-right text-base font-medium text-primary"}>{row.value}</span>
          </p>
        ))}
      </div>
    </motion.div>
  );
}

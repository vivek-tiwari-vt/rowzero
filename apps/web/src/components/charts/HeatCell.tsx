import { cn } from "@/lib/cn";
import { cssVar, rampStep, rampToken } from "@/lib/palette";

interface Props {
  /** `ood_score`, a fraction on the fixed domain 0 to 1; null is "no data". */
  value: number | null;
  /** Ring the cell at or above this value (the policy's `ood_threshold`); the ring pulses. */
  threshold: number;
  /** A warn tick at the cell's left edge from this value up to the threshold. */
  watch?: number;
  /** What the cell stands for, read aloud and shown as the native tooltip. */
  label: string;
  className?: string;
}

/** The 28 by 14 cell of the decision grid. The figure sits beside it in the grid, so the cell carries no text. */
export function HeatCell({ value, threshold, watch, label, className }: Props) {
  const step = rampStep(value, [0, 1]);
  const over = value !== null && value >= threshold;
  const watching = !over && watch !== undefined && value !== null && value >= watch;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn("relative inline-block shrink-0 rounded-sm", over && "ring-1 ring-critical ood-ring", className)}
      style={{ width: 28, height: 14, background: cssVar(rampToken("heat", step)) }}
    >
      {watching ? <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 rounded-sm bg-warn" /> : null}
    </span>
  );
}

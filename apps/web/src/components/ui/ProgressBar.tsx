import { cn } from "@/lib/cn";

export type BarTone = "neutral" | "warn" | "critical" | "safe";
const FILL: Record<BarTone, string> = { neutral: "bg-accent-text", warn: "bg-warn", critical: "bg-critical", safe: "bg-safe" };

/** 4 px bar. `value` is a fraction from 0 to 1; the figure next to it is the caller's job (use Num). */
export function ProgressBar({ value, tone = "neutral", label, className }: { value: number; tone?: BarTone; label: string; className?: string }) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={clamped}
      className={cn("h-track w-full overflow-hidden rounded-sm bg-subtle", className)}
    >
      <div className={cn("h-full rounded-sm", FILL[tone])} style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}

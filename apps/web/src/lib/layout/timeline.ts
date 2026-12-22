import type { StepBar } from "../charts.ts";
import { formatAs } from "../format.ts";

/** A step's time in the one unit that suits the whole run, so a column can be compared and fits its 64 px. */
export function stepTime(ms: number, totalMs: number): string {
  if (totalMs < 10_000) return formatAs("ms", ms);
  const [size, unit] = totalMs < 600_000 ? [1000, "s"] : totalMs < 36_000_000 ? [60_000, "min"] : [3_600_000, "h"];
  const whole = Math.round(ms / size);
  return ms > 0 && whole === 0 ? `<\u00a01\u00a0${unit}` : `${whole.toLocaleString("en-US")}\u00a0${unit}`;
}

/** Each step's start and length in percent of the whole run, kept inside it, and the slowest step that has no steps under it. */
export function timeline(steps: readonly StepBar[], totalMs: number) {
  const share = (ms: number) => (totalMs > 0 ? Math.min(100, Math.max(0, (ms / totalMs) * 100)) : 0);
  const bars = steps.map((step) => {
    const left = share(step.startMs);
    return { step, left, width: Math.min(100 - left, share(step.durationMs)) };
  });
  const leaves = steps.filter((step, index) => (steps[index + 1]?.depth ?? 0) <= step.depth);
  const slowest = leaves.reduce<StepBar | null>((best, step) => (best && best.durationMs >= step.durationMs ? best : step), null);
  return { bars, slowest };
}

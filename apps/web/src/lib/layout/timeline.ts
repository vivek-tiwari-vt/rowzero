import type { StepBar } from "../charts.ts";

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

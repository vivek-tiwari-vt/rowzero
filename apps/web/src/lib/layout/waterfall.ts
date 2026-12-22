import type { Format, WaterfallStep } from "../charts.ts";
import { sharedFigures } from "./figures.ts";

/** Each step's span on the running sum. A `take` lowers it whatever sign it was sent with; a `total` stands on zero. */
export function waterfall(steps: readonly WaterfallStep[]) {
  let sum = 0;
  const bars = steps.map((step) => {
    const delta = step.kind === "total" ? 0 : step.kind === "take" ? -Math.abs(step.value) : step.value;
    const from = step.kind === "total" ? 0 : sum;
    sum += delta;
    return { step, from, to: sum, change: step.kind === "total" ? sum : delta };
  });
  const ends = bars.flatMap((bar) => [bar.from, bar.to]);
  return { bars, domain: [Math.min(0, ...ends), Math.max(0, ...ends)] as const };
}

/** The printed figures. Each step is the difference of the rounded running sums, so what is shown adds up. */
export function waterfallFigures(bars: ReturnType<typeof waterfall>["bars"], format: Format): string[] {
  const { round, text } = sharedFigures(format, bars.map((bar) => bar.change));
  return bars.map(({ step, from, to }) => {
    const change = round(round(to) - round(from));
    // Nothing gained or taken has no direction.
    if (change === 0 && step.kind !== "total") return text(0);
    const down = change < 0;
    const sign = step.kind === "total" ? (change < 0 ? "= −" : "= ") : down ? "−" : "+";
    return `${sign}${text(Math.abs(change))}`;
  });
}

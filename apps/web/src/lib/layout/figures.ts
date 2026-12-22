import type { Format, SlopeRow } from "../charts.ts";
import { formatTicks } from "../format.ts";

/** The smallest amount a set of figures shown together is printed to: one precision for all of them. */
function stepFor(format: Format, values: readonly number[]): number {
  const some = (test: (size: number) => boolean) => values.some((value) => value !== 0 && test(Math.abs(value)));
  const part = some((size) => !Number.isInteger(size));
  switch (format) {
    case "usd":
    case "usd_change":
      return some((size) => size < 10 && !Number.isInteger(size)) ? 0.01 : 1;
    case "chance":
      return 0.01;
    case "percent":
      return some((size) => size < 0.1) ? 0.001 : 0.01;
    case "ms":
      return some((size) => size < 1) ? 0.01 : some((size) => size < 10 && !Number.isInteger(size)) ? 0.1 : 1;
    case "decimal":
      return part ? 0.01 : 1;
    case "hours":
      return part ? 0.1 : 1;
    case "count":
    case "score":
      return 1;
  }
}

/** Rounds and writes figures that are read against each other. A change is written as a plain amount, never signed. */
export function sharedFigures(format: Format, values: readonly number[]) {
  const plain = format === "usd_change" ? "usd" : format;
  const step = stepFor(plain, values);
  return {
    round: (value: number) => Math.round(value / step) * step,
    // An axis leaves "in 100" to its name; a figure on its own says it.
    text: (value: number) => formatTicks(plain, [0, step, value])[2] + (plain === "chance" ? " in 100" : ""),
  };
}

/** A before and after row in words. The change is between the printed figures, so two that read alike did not change. */
export function slopeWords({ before, after }: Pick<SlopeRow, "before" | "after">, format: Format) {
  const { round, text } = sharedFigures(format, [before, after].filter((value): value is number => value !== null));
  const written = (value: number | null) => (value === null ? null : format === "usd_change" && round(value) > 0 ? `+${text(round(value))}` : text(round(value)));
  const by = before === null || after === null ? null : round(round(after) - round(before));
  const change = by === null ? null : by === 0 ? "no change" : `${by > 0 ? "up" : "down"} ${text(Math.abs(by))}`;
  const end = after === null ? "not measured" : `${written(after)}, ${change ?? "new"}`;
  return { before: written(before), after: written(after), change, end };
}

/** A printed amount with no digit but zero: it rounds to nothing, whatever its decimals. */
export const printsAsZero = (size: string) => !/[1-9]/.test(size);

/** How a figure moved, `size` without a sign: the word says which way. A change that rounds to zero is no change. */
export const changeWord = (value: number, size: string) => (value === 0 || printsAsZero(size) ? "No change" : value > 0 ? `Up ${size}` : `Down ${size}`);

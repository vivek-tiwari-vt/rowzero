import type { Lever } from "./api/types.ts";
import { parseMoney } from "./money.ts";

export const costKey = (column: string, value: string | number): string => `${column}\u0000${value}`;

/** Typed edits for the lever unit costs. A field left as typed that does not parse is reported, not saved. */
export function applyCosts(
  levers: readonly Lever[],
  edits: Readonly<Record<string, string>>,
): { levers: Lever[]; invalid: string[] } {
  const invalid: string[] = [];
  const next = levers.map((lever) => ({
    ...lever,
    options: lever.options.map((option) => {
      const typed = edits[costKey(lever.column, option.value)];
      if (typed === undefined) return option;
      const cost = parseMoney(typed);
      if (cost === null) {
        invalid.push(`${lever.column} ${option.value}`);
        return option;
      }
      return { ...option, direct_cost_usd: cost };
    }),
  }));
  return { levers: next, invalid };
}

export const isDirty = (levers: readonly Lever[], edits: Readonly<Record<string, string>>): boolean =>
  levers.some((lever) =>
    lever.options.some((option) => {
      const typed = edits[costKey(lever.column, option.value)];
      return typed !== undefined && parseMoney(typed) !== option.direct_cost_usd;
    }),
  );

/** Options for a what-if select: every allowed value, plus the row's current one when it is not among them. */
export function choices(lever: Lever, current: unknown): { value: string; label: string }[] {
  const values = lever.options.map((option) => String(option.value));
  const now = current === null || current === undefined ? null : String(current);
  const list = now !== null && !values.includes(now) ? [now, ...values] : values;
  return list.map((value) => ({ value, label: value }));
}

/** The lever option a select value stands for, with its original type (number or string). */
export function optionValue(lever: Lever, text: string): string | number {
  return lever.options.find((option) => String(option.value) === text)?.value ?? text;
}

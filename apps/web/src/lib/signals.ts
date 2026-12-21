import type { Lever, SchemaProfile } from "./api/types.ts";

/** One cell value as plain text: grouped numbers (two decimals at most), strings as they are. */
export function plainValue(value: unknown): string {
  if (typeof value === "number") return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(value);
}

export interface Signal {
  name: string;
  value: string;
}

/**
 * The few fields worth a glance in a table row: columns the policy text names first (in the order it names
 * them), then the value at risk, the lever columns (what a rescue changes) and the rest in schema order.
 * Id, free text, masked and empty fields never qualify.
 */
export function pickSignals(
  payload: Record<string, unknown>,
  profile: Pick<SchemaProfile, "columns">,
  levers: readonly Pick<Lever, "column">[],
  valueColumn: string,
  max = 4,
  policy = "",
): Signal[] {
  const usable = new Map(
    profile.columns
      .filter((column) => column.kind !== "id" && column.kind !== "free_text" && !column.pii_kind && !column.pii_masked)
      .map((column) => [column.name, column] as const),
  );
  const named = [...usable.keys()]
    .map((name) => ({ name, at: policy.search(new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`)) }))
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((hit) => hit.name);
  const order = [...named, valueColumn, ...levers.map((lever) => lever.column), ...usable.keys()];
  const seen = new Set<string>();
  const signals: Signal[] = [];
  for (const name of order) {
    if (seen.has(name) || !usable.has(name)) continue;
    seen.add(name);
    const value = payload[name];
    if (value === null || value === undefined || value === "") continue;
    signals.push({ name, value: plainValue(value) });
    if (signals.length === max) break;
  }
  return signals;
}

export interface Segment {
  text: string;
  column: boolean;
}

/** Splits a policy sentence so column names (with or without a leading @) can be set in mono. */
export function splitColumns(text: string, names: readonly string[]): Segment[] {
  const escaped = names.filter(Boolean).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (escaped.length === 0) return [{ text, column: false }];
  const pattern = new RegExp(`(@?\\b(?:${escaped.join("|")})\\b)`, "g");
  // split with one capture group puts the matches at the odd indexes
  return text
    .split(pattern)
    .map((part, at) => ({ text: part, column: at % 2 === 1 }))
    .filter((segment) => segment.text !== "");
}

const VALUE_PX = 6.7;
const KEY_PX = 6.6;
const GAP_PX = 12;
const MIN_KEY_PX = 24;

/**
 * How many signals fit in `width` px: earlier ones whole, and one more when its value fits with a little of its
 * key (the cell then truncates that key with an ellipsis). An estimate from character counts; 0 means unknown.
 */
export function fitSignals(signals: readonly Signal[], width: number): Signal[] {
  if (width <= 0) return [...signals];
  const fit: Signal[] = [];
  let used = 0;
  for (const signal of signals) {
    const gap = fit.length ? GAP_PX : 0;
    const value = signal.value.length * VALUE_PX;
    const whole = value + 4 + signal.name.length * KEY_PX;
    if (used + gap + whole <= width) {
      fit.push(signal);
      used += gap + whole;
      continue;
    }
    if (used + gap + value + MIN_KEY_PX <= width) fit.push(signal);
    break;
  }
  return fit;
}

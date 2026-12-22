import type { UptimeRow } from "../charts.ts";
import { formatAs } from "../format.ts";
import { stepTime } from "../layout/timeline.ts";

const count = (n: number, one: string, many = `${one}s`) => `${formatAs("count", n)} ${n === 1 ? one : many}`;

/** What the business calls a row; "order" when every business is shown. */
export interface Noun {
  one: string;
  many: string;
}
export const ORDERS: Noun = { one: "order", many: "orders" };

export function partsFinding(rows: readonly UptimeRow[]): string {
  if (!rows.length) return "No part has been checked yet";
  const down = rows.filter((row) => row.tone === "critical");
  const slow = rows.filter((row) => row.tone === "warn");
  const off = rows.filter((row) => row.tone === "neutral");
  if (down.length) return `${down[0].label} is not running${down.length > 1 ? `, and ${down.length - 1} more` : ""}`;
  if (slow.length) return `${slow[0].label} is answering slowly`;
  if (off.length === rows.length) return "No part is connected";
  return off.length ? `${count(rows.length - off.length, "part")} running, ${off.length} not connected` : `All ${rows.length} parts are running`;
}

export function responseFinding(p95: readonly (number | null)[], noun = ORDERS): string {
  const measured = p95.filter((value): value is number => value !== null);
  if (!measured.length) return `No ${noun.one} was timed in this stretch`;
  const peak = Math.max(...measured);
  return `The slow end of one check peaked at ${stepTime(peak, peak)}`;
}

export function speedFinding(bins: readonly { label: string; value: number }[], noun = ORDERS): string {
  const total = bins.reduce((sum, bin) => sum + bin.value, 0);
  if (!total) return `No ${noun.one} was timed in this stretch`;
  const top = bins.reduce((best, bin) => (bin.value > best.value ? bin : best));
  const range = `${top.label.charAt(0).toLowerCase()}${top.label.slice(1)}`;
  return `${formatAs("count", top.value)} of ${count(total, noun.one, noun.many)} took ${range}`;
}

export function busyFinding(buckets: readonly { orders: number }[], labels: readonly string[], noun = ORDERS): string {
  const most = Math.max(0, ...buckets.map((bucket) => bucket.orders));
  if (!most) return `No ${noun.one} came in during this stretch`;
  return `The busiest time began at ${labels[buckets.findIndex((bucket) => bucket.orders === most)]} UTC, with ${count(most, noun.one, noun.many)}`;
}

export function stepsFinding(steps: readonly { label: string; value: number }[]): string {
  if (!steps.length) return "No step was timed in this stretch";
  return `The slowest step is “${steps[0].label}”, ${stepTime(steps[0].value, steps[0].value)} at the slow end`;
}

/** `timed` counts the longest runs, also those left out of the list for having no name. */
export function runsFinding(runs: readonly { value: number }[], timed = runs.length): string {
  if (!runs.length) return timed ? "None of the longest runs has a name here" : "No run was timed in this stretch";
  const longest = Math.max(...runs.map((run) => run.value));
  return `The longest of these took ${stepTime(longest, longest)}`;
}

export function aiFinding(rows: readonly { calls: number; cost: number | null }[], costText: (cost: number) => string): string {
  const calls = rows.reduce((sum, row) => sum + row.calls, 0);
  if (!calls) return "The AI that reads and writes was not asked in this stretch";
  const priced = rows.every((row) => row.cost !== null);
  return `${count(calls, "call")} to the AI that reads and writes${priced ? `, costing ${costText(rows.reduce((sum, row) => sum + (row.cost ?? 0), 0))}` : ", with no price set"}`;
}

import type { BarRow } from "./chartData.ts";
import { ms, usd } from "./format.ts";
import { parseMoney } from "./money.ts";

const MS_PER_HOUR = 3_600_000;
const DECISIONS = 10_000;

export type Price = { state: "empty" } | { state: "invalid" } | { state: "ok"; value: number };

/** Empty text is "not configured", never zero. */
export function readPrice(text: string): Price {
  if (text.trim() === "") return { state: "empty" };
  const value = parseMoney(text);
  return value === null ? { state: "invalid" } : { state: "ok", value };
}

/** Measured milliseconds per row of one scored batch, or null when the batch was empty. */
export function msPerRow(batch: { gpu_inference_ms: number; rows_scored: number } | null): number | null {
  if (!batch || batch.rows_scored <= 0 || !Number.isFinite(batch.gpu_inference_ms)) return null;
  return batch.gpu_inference_ms / batch.rows_scored;
}

/** Hourly price applied to measured latency: what 10,000 rows would cost on that hardware. Not a billed amount. */
export function gpuCostPer10k(hourlyUsd: number, perRowMs: number): number {
  return (hourlyUsd * perRowMs * DECISIONS) / MS_PER_HOUR;
}

export interface CostRow {
  label: string;
  hourlyUsd: number | null;
  perRowMs: number | null;
  costUsd: number | null;
  /** What the cost says when there is no figure. */
  missing: string;
}

export function gpuRow(label: string, price: Price, perRowMs: number | null): CostRow {
  const hourlyUsd = price.state === "ok" ? price.value : null;
  if (hourlyUsd === null) return { label, hourlyUsd, perRowMs, costUsd: null, missing: "Not configured" };
  if (perRowMs === null) return { label, hourlyUsd, perRowMs, costUsd: null, missing: "Not measured" };
  return { label, hourlyUsd, perRowMs, costUsd: gpuCostPer10k(hourlyUsd, perRowMs), missing: "" };
}

/** Tokens per decision are measured only by an arena run, and the Arena screen reports that cost. */
export const CSV_ROW: CostRow = { label: "CSV in prompt", hourlyUsd: null, perRowMs: null, costUsd: null, missing: "Not measured" };

const cost = (value: number) => usd(value, value < 1 ? 4 : 2);

/** One bar per option; the cheaper of two or more priced options wears `accent-text`, the rest `series-none`. A row with no figure says why and has no bar. */
export function costBars(rows: readonly CostRow[]): BarRow[] {
  const priced = rows.flatMap((row) => (row.costUsd === null ? [] : [row.costUsd]));
  const cheapest = priced.length >= 2 ? Math.min(...priced) : null;
  return rows.map((row) => ({
    key: row.label,
    label: row.label,
    value: row.costUsd,
    token: row.costUsd !== null && row.costUsd === cheapest ? "accent-text" : "series-none",
    text: row.costUsd === null ? null : cost(row.costUsd),
    missing: row.missing,
    tip: {
      title: row.label,
      rows: [
        { label: "Per 10,000 decisions", value: row.costUsd === null ? row.missing : cost(row.costUsd) },
        ...(row.hourlyUsd !== null && row.perRowMs !== null ? [{ label: "Computed from", value: `${usd(row.hourlyUsd, 2)} per hour at ${ms(row.perRowMs)} per row` }] : []),
      ],
    },
  }));
}

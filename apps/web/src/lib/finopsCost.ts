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

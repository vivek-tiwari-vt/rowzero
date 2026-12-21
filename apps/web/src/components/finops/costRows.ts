import { gpuCostPer10k, type Price } from "@/lib/finopsCost";

export interface CostRow {
  label: string;
  hourlyUsd: number | null;
  perRowMs: number | null;
  costUsd: number | null;
  /** What the cost cell says when there is no figure. */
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

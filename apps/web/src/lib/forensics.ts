import type { ForensicBrief, LedgerQuery } from "./api/types.ts";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** A report stored on a decision is untyped JSON; accept it only when it has the shape of a brief. */
export function parseBrief(report: unknown): ForensicBrief | null {
  if (!isObject(report)) return null;
  const ok =
    typeof report.headline === "string" &&
    typeof report.narrative_withheld === "boolean" &&
    typeof report.model === "string" &&
    Array.isArray(report.verified_metrics) &&
    Array.isArray(report.ledger) &&
    Array.isArray(report.rejected_metrics) &&
    Array.isArray(report.ungrounded_numbers);
  return ok ? (report as unknown as ForensicBrief) : null;
}

export interface TraceRow {
  number: number;
  hash: string;
  label: string;
  rows: number;
  elapsedMs: number;
}

/** The trace as the ledger returned it: query number, hash, rows and time. */
export const traceRows = (ledger: readonly LedgerQuery[]): TraceRow[] =>
  ledger.map((query, at) => ({
    number: at + 1,
    hash: query.query_hash,
    label: query.metric_label,
    rows: query.rows.length,
    elapsedMs: query.elapsed_ms,
  }));

export function ledgerFor(ledger: readonly LedgerQuery[], hash: string): LedgerQuery | undefined {
  return ledger.find((query) => query.query_hash === hash);
}

export const PREVIEW_ROWS = 6;

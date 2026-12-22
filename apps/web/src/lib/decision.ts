import type { Decision, ExecutionMode, FeedbackResponse, RescueAction } from "./api/types.ts";
import { usd } from "./format.ts";

export type Status = Decision["execution_status"];
export type StateTone = "neutral" | "warn" | "critical" | "safe";

export interface StateView {
  label: string;
  tone: StateTone;
  /** An action has been taken; the cell shows a check. */
  done: boolean;
}

const STATES: Record<Status, StateView> = {
  no_action: { label: "Nominal", tone: "neutral", done: false },
  no_viable_action: { label: "No rescue", tone: "critical", done: false },
  shadow_logged: { label: "Logged", tone: "warn", done: false },
  awaiting_approval: { label: "Needs review", tone: "warn", done: false },
  auto_executed: { label: "Auto-executed", tone: "safe", done: true },
  approved: { label: "Approved", tone: "safe", done: true },
  declined: { label: "Declined", tone: "neutral", done: false },
};

export const stateView = (status: Status): StateView => STATES[status];

/** The API accepts an approval only for these two states. */
export const canApprove = (status: Status): boolean => status === "awaiting_approval" || status === "shadow_logged";

/** Recommended action first, then up to two alternatives: the index is what `approveDecision` takes. */
export function actionsOf(decision: Pick<Decision, "recommended_action" | "alternative_actions">): RescueAction[] {
  return decision.recommended_action ? [decision.recommended_action, ...decision.alternative_actions].slice(0, 3) : [];
}

const sameChanges = (a: RescueAction["changes"], b: RescueAction["changes"]) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/** Index of the executed action among `actionsOf`, or -1 when nothing was executed. */
export function executedIndex(decision: Pick<Decision, "recommended_action" | "alternative_actions" | "executed_action">): number {
  const executed = decision.executed_action;
  if (!executed) return -1;
  return actionsOf(decision).findIndex((action) => sameChanges(action.changes, executed.changes));
}

export interface Change {
  column: string;
  from: string;
  to: string;
}

const shown = (value: unknown): string => (value === null || value === undefined ? "none" : String(value));

export function describeChanges(changes: RescueAction["changes"], payload: Decision["masked_payload"]): Change[] {
  return Object.entries(changes).map(([column, to]) => ({ column, from: shown(payload[column]), to: shown(to) }));
}

/** Probability that the row ends unsafe, from the model's `p_safe`. */
export const riskOf = (pSafe: number): number => 1 - pSafe;

/** Expected dollars lost: value at risk times the chance of an unsafe outcome. */
export const atRiskUsd = (valueAtRisk: number, pSafe: number): number => valueAtRisk * riskOf(pSafe);

export function modeOptions(autoApproveMaxUsd: number): { value: ExecutionMode; label: string }[] {
  const limit = usd(autoApproveMaxUsd, Number.isInteger(autoApproveMaxUsd) ? 0 : 2);
  return [
    { value: "shadow", label: "Shadow" },
    { value: "copilot", label: "Copilot" },
    { value: "autonomous", label: `Autonomous up to ${limit}` },
  ];
}

const f1 = (value: number | null) => (value === null ? "not available" : value.toFixed(3));

/** One sentence for the Teach result: holdout Macro-F1 before, after and the lift. */
export function teachSummary(result: Pick<FeedbackResponse, "f1_before" | "f1_after" | "validation_rows">): string {
  const { f1_before: before, f1_after: after } = result;
  const lift = before === null || after === null ? "" : `, a lift of ${after - before >= 0 ? "+" : "−"}${Math.abs(after - before).toFixed(3)}`;
  return `Holdout Macro-F1 went from ${f1(before)} to ${f1(after)}${lift}, over ${result.validation_rows} validation rows.`;
}

/** The largest Net ΔEV magnitude among the recommended actions of `decisions`: the scale of the grid's delta chips. 0 when there is none. */
export function maxDeltaEv(decisions: readonly Pick<Decision, "recommended_action">[]): number {
  let largest = 0;
  for (const { recommended_action: action } of decisions) {
    if (action && Number.isFinite(action.delta_ev_usd)) largest = Math.max(largest, Math.abs(action.delta_ev_usd));
  }
  return largest;
}

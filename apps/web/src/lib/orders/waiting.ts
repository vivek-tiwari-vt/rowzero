import type { Decision, Run } from "../api/types.ts";
import { usd } from "../format.ts";
import { costParts } from "./change.ts";

/** Cents only where there are some. */
export const money = (value: number) => usd(value, Number.isInteger(value) ? 0 : 2);

/** Why this order waits, was started or was only noted, in words; "" when nothing was decided about it. */
export function decidedText(decided: Decision["decided_by"], status: Decision["execution_status"]): string {
  if (!decided) return status === "awaiting_approval" ? "Waits for you" : "";
  const limit = money(decided.limit_usd ?? 0);
  if (status === "auto_executed") return decided.by === "limit" ? `Started alone: within your ${limit} limit` : "Started by your rule";
  const lead = status === "awaiting_approval" ? "Waits for you" : status === "shadow_logged" ? "Only noted" : "Waited for you";
  if (decided.by === "limit") return `${lead}: over your ${limit} limit`;
  if (decided.by === "stop") return `${lead}: everything is stopped`;
  if (decided.by === "automation") return `${lead}: your rule says so`;
  return `${lead}: ${status === "shadow_logged" ? "it is only watching" : "it asks first"}`;
}

export const approveLabel = (cost: number): string => (cost > 0 ? `Approve for ${money(cost)}` : "Approve");

/** The limit counts more than what is paid; this names both parts. Null when they are the same. */
export function costLine(fix: { direct_cost_usd: number; total_cost_usd: number }): string | null {
  const { direct, trouble, total } = costParts(fix);
  if (trouble <= 0) return null;
  return `${money(direct)} to pay and ${money(trouble)} for the trouble it causes: ${money(total)} in all.`;
}

export const APP_STATE = { ready: "Will be sent", off: "Switched off", needs_key: "Not connected", failing: "Failing", stand_in: "A stand-in is running" } as const;

export const STEP_WORDS: Record<Run["spans"][number]["name"], string> = {
  check_order: "Check the order",
  hide_details: "Hide personal details",
  load_rules: "Load your rules",
  ask_model: "Ask the model",
  model_compute: "The model works it out",
  price_fixes: "Price every fix",
  check_limits: "Check your limits",
  save: "Save",
  send_to_app: "Send to your apps",
  ai_call: "Ask the AI",
  learn: "Learn",
  investigate: "Look into it",
  benchmark: "Test",
  write_screen: "Write a screen",
  workflow: "Automation",
  workflow_step: "Automation step",
  api_request: "Request",
  web_search: "Search official sites",
};

/** A stored run as the steps a timeline draws. */
export function stepsOf(run: Run) {
  const start = Date.parse(run.started_at);
  return [...run.spans]
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
    .map((span) => ({
      id: span.id,
      label: STEP_WORDS[span.name] ?? span.name,
      startMs: Math.max(0, Date.parse(span.started_at) - start),
      durationMs: span.duration_ms,
      depth: span.parent_id ? 1 : 0,
      color: "series-1" as const,
      failed: span.error ?? undefined,
    }));
}

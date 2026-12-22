/** The figures of "Spend a budget best". "Worth" in a plan is before the fixes' cost (workshop/fix_plan.py). */
import type { FixPlan } from "../api/types.ts";
import { usd } from "../format.ts";

/** A real cost is never rounded away: cents show whenever there are any. */
export const money = (value: number): string => usd(value, Number.isInteger(value) ? 0 : 2);

/** The curve's budgets, one of each, with the chosen budget as a step of its own. */
export function budgetSteps(plan: Pick<FixPlan, "curve" | "budget_usd" | "worth_usd" | "chosen">): FixPlan["curve"] {
  const steps = new Map(plan.curve.map((point) => [point.budget_usd, point]));
  steps.set(plan.budget_usd, { budget_usd: plan.budget_usd, worth_usd: plan.worth_usd, fixes: plan.chosen.length });
  return [...steps.values()].sort((a, b) => a.budget_usd - b.budget_usd);
}

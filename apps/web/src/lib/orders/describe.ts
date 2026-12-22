import type { Decision, RescueAction } from "../api/types.ts";
import { usd, usdDelta } from "../format.ts";
import { fixOf, problemOf, rowName, valueText, type IndustryWords } from "../labels/index.ts";
import { problemKey } from "./filter.ts";

/** "Crypto voucher, $1,284": the first name among its values that no fix changes, and its money. */
export function orderTitle(words: IndustryWords, order: Pick<Decision, "masked_payload" | "value_at_risk_usd">, columns: readonly { name: string; kind: string }[], fixed: readonly string[]): string {
  const named = columns
    .filter((column) => column.kind === "categorical" && !fixed.includes(column.name) && order.masked_payload[column.name] != null)
    .sort((a, b) => (words.columns[a.name]?.order ?? 0) - (words.columns[b.name]?.order ?? 0))[0];
  const what = named ? valueText(words, named.name, order.masked_payload[named.name]) : words.noun.id;
  return `${what}, ${usd(order.value_at_risk_usd)}`;
}

/** "Order 121, 18:40 UTC"; the API sends UTC. */
export const orderWhen = (words: IndustryWords, order: Pick<Decision, "external_row_id" | "created_at">): string =>
  `${rowName(words, order.external_row_id)}, ${order.created_at.slice(11, 16)} UTC`;

/** The problem an order is counted under, with the chance the model gives it. */
export function looksOf(words: IndustryWords, order: Pick<Decision, "execution_status" | "predicted_class" | "class_probabilities">, safe: readonly string[]) {
  const key = problemKey(order, safe);
  const fine = key === "fine";
  const problem = fine ? "Fine" : problemOf(words, key).name;
  return { key, fine, safe: fine, problem, share: order.class_probabilities[fine ? order.predicted_class : key] ?? 0 };
}

/** Both chances of one order in one line: of any trouble, and of the problem it is counted under. */
export function troubleLine(words: IndustryWords, order: Pick<Decision, "execution_status" | "predicted_class" | "class_probabilities" | "p_safe">, safe: readonly string[]): string {
  const looks = looksOf(words, order, safe);
  const wrong = `${Math.round((1 - order.p_safe) * 100)} in 100 that something is wrong.`;
  if (!looks.fine) return `${wrong} Most likely “${looks.problem}” (${Math.round(looks.share * 100)}).`;
  // Fine only means under the business's limit, which can be close to half.
  return Math.round((1 - order.p_safe) * 100) < 20 ? `${wrong} It looks fine.` : `${wrong.slice(0, -1)}, too little to act on.`;
}

/** "Ask for a face check and hold for 15 minutes": two changes read as one sentence. */
export const fixName = (words: IndustryWords, fix: RescueAction): string => {
  const names = Object.entries(fix.changes).map(([column, value]) => fixOf(words, column, value).name);
  const rest = names.slice(1).map((name) => (/^[A-Z][a-z]/.test(name) || /^[A-Z] /.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name));
  const all = [...names.slice(0, 1), ...rest];
  return all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};

/** The fix that was started, else the best one on offer, with its worth written out. */
export function bestFix(words: IndustryWords, order: Pick<Decision, "executed_action" | "recommended_action">) {
  const fix = order.executed_action ?? order.recommended_action;
  return fix ? { fix, name: fixName(words, fix), worth: usdDelta(fix.delta_ev_usd) } : null;
}

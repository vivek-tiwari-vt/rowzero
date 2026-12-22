import type { Decision } from "../api/types.ts";

export const FINE = "fine";

/** What an order is counted under, as the server's figures count it. */
export function problemKey(order: Pick<Decision, "execution_status" | "predicted_class" | "class_probabilities">, safe: readonly string[]): string {
  if (order.execution_status === "no_action") return FINE;
  if (!safe.includes(order.predicted_class)) return order.predicted_class;
  const problems = Object.entries(order.class_probabilities).filter(([name]) => !safe.includes(name));
  return problems.sort((a, b) => b[1] - a[1])[0]?.[0] ?? order.predicted_class;
}

/** Fine and nothing to do: what may be folded away. */
export const isOrdinary = (order: Pick<Decision, "execution_status">): boolean => order.execution_status === "no_action";

/** What the two linked charts have chosen. */
export interface Chosen {
  dots: ReadonlySet<string> | null;
  problem: string | null;
}

export const NOTHING_CHOSEN: Chosen = { dots: null, problem: null };

export const isChoosing = (chosen: Chosen): boolean => chosen.dots !== null || chosen.problem !== null;
export const chooseDots = (chosen: Chosen, ids: readonly string[] | null): Chosen => ({ ...chosen, dots: ids?.length ? new Set(ids) : null });
/** A second choice of the same bar lets it go. */
export const chooseProblem = (chosen: Chosen, problem: string): Chosen => ({ ...chosen, problem: chosen.problem === problem ? null : problem });

export const matches = (chosen: Chosen, id: string, problem: string): boolean =>
  (chosen.dots === null || chosen.dots.has(id)) && (chosen.problem === null || chosen.problem === problem);

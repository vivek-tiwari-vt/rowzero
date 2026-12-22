import type { Decision } from "../api/types.ts";

export const waits = (order: Pick<Decision, "execution_status">): boolean => order.execution_status === "awaiting_approval";

/** The order to keep on screen: the held one whatever became of it, else the newest that waits. */
export const heldOrder = (decisions: readonly Decision[], heldId: string | null): Decision | null =>
  decisions.find((order) => order.id === heldId) ?? decisions.find(waits) ?? null;

/** The next one that waits below (1) or above (-1) `fromId`; null when there is none on that side. */
export function nextWaiting(decisions: readonly Decision[], fromId: string, step: 1 | -1): string | null {
  for (let at = decisions.findIndex((order) => order.id === fromId) + step; at >= 0 && at < decisions.length; at += step) {
    if (waits(decisions[at]!)) return decisions[at]!.id;
  }
  return null;
}

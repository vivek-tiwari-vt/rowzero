import type { Decision } from "../api/types.ts";

/** The live list and the older pages (`paged` names them) as one list, newest first, each order once. */
export function withOlder(live: readonly Decision[], others: readonly Decision[], paged: ReadonlySet<string>): Decision[] {
  const seen = new Set(live.map((order) => order.id));
  const older = others.filter((order) => paged.has(order.id) && !seen.has(order.id));
  return [...live, ...older].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id));
}

/** What a reader further down is shown: nothing newer than what was on top when they left it, unless nothing else is left. */
export function heldBack(orders: readonly Decision[], from: string | null): readonly Decision[] {
  if (from === null) return orders;
  const read = orders.filter((order) => Date.parse(order.created_at) <= Date.parse(from));
  return read.length ? read : orders;
}

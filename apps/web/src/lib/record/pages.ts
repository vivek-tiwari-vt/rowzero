import type { ActivityLine, ActivityPage } from "../api/types.ts";

export interface Held {
  lines: ActivityLine[];
  /** The time to ask older lines from; null when there are none. */
  next: string | null;
  /** Ids that came with the last reload. */
  fresh: readonly string[];
}

export const firstPage = (page: ActivityPage): Held => ({ lines: page.items, next: page.next_before ?? null, fresh: [] });

/**
 * The newest page put on top of what is held. When the two no longer overlap, lines in between were never loaded, so
 * the held ones are dropped rather than shown as if nothing lay between.
 */
export function mergePage(held: Held, page: ActivityPage): Held {
  const known = new Set(held.lines.map((line) => line.id));
  const fresh = page.items.filter((line) => !known.has(line.id));
  if (fresh.length === page.items.length && page.next_before) return { ...firstPage(page), fresh: fresh.map((line) => line.id) };
  return { lines: [...fresh, ...held.lines], next: held.next, fresh: fresh.map((line) => line.id) };
}

export function olderPage(held: Held, page: ActivityPage): Held {
  const known = new Set(held.lines.map((line) => line.id));
  return { lines: [...held.lines, ...page.items.filter((line) => !known.has(line.id))], next: page.next_before ?? null, fresh: [] };
}

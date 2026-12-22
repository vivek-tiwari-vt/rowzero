/** Where the chosen row stands in its scrolled box's content (`at`), and its place among all rows that could be listed. */
export interface Spot {
  at: number;
  place: number;
}

/**
 * Whether the box scrolls to the chosen row: always when it is newly chosen; when rows above it moved it, only if it was
 * in view, so someone who scrolled away stays. `place` ignores held-back rows, so showing them moves nothing.
 */
export function follows(before: Spot | null, now: Spot, height: number, view: { scrollTop: number; clientHeight: number }): boolean {
  if (before === null) return true;
  if (before.place === now.place || before.at === now.at) return false;
  return before.at + height > view.scrollTop && before.at < view.scrollTop + view.clientHeight;
}

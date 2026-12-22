import type { Bubble } from "../charts.ts";

export const MOST_BUBBLES = 300;

/** The largest first, so small ones are drawn on top and stay reachable. */
export const shownBubbles = (points: readonly Bubble[]) => [...points].sort((a, b) => b.size - a.size).slice(0, MOST_BUBBLES);

/** The ids whose centre lies in the box dragged from `a` to `b`, whichever way it was dragged. */
export function inBox(marks: readonly { id: string; x: number; y: number }[], a: { x: number; y: number }, b: { x: number; y: number }) {
  const within = (value: number, p: number, q: number) => value >= Math.min(p, q) && value <= Math.max(p, q);
  return marks.filter((mark) => within(mark.x, a.x, b.x) && within(mark.y, a.y, b.y)).map((mark) => mark.id);
}

/** The choice with `id` added or taken out; null when nothing is left, as a click beside every dot gives. */
export function toggled(chosen: ReadonlySet<string> | undefined, id: string): string[] | null {
  const next = new Set(chosen);
  if (!next.delete(id)) next.add(id);
  return next.size ? [...next] : null;
}

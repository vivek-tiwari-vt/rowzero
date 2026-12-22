import { runs, segments, type Point } from "./paths.ts";

/** The height of the drawn line at any `x`, not only at its points; null where nothing is drawn. */
export function curveAt(points: readonly (Point | null)[]): (x: number) => number | null {
  const parts = runs(points).flatMap((run) => (run.length === 1 ? [[run[0], run[0], run[0], run[0]]] : segments(run)));
  return (x) => {
    const part = parts.find(([from, , , to]) => x >= from.x - 0.01 && x <= to.x + 0.01);
    if (!part) return null;
    const [p0, p1, p2, p3] = part;
    // The controls stand at thirds, so `x` is even in `t` and needs no search.
    const t = p3.x === p0.x ? 0 : Math.min(1, Math.max(0, (x - p0.x) / (p3.x - p0.x)));
    const u = 1 - t;
    return u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y;
  };
}

export type Side = "after" | "before";

/** Closer than this, a tooltip would lie on the dot it speaks of. */
const CLEAR = 6;

/**
 * Where a box `size` long starts beside `at` in a room `room` long, on one axis. It keeps the side it had for as
 * long as that is clear, giving up some of its gap, so it does not swap to and fro. It never leaves the room.
 */
export function beside(at: number, size: number, room: number, gap: number, was: Side): { side: Side; start: number } {
  const other = was === "after" ? "before" : "after";
  const fits = (side: Side) => (side === "after" ? at + CLEAR + size <= room : at - CLEAR - size >= 0);
  const side = fits(was) || !fits(other) ? was : other;
  const start = side === "after" ? at + gap : at - gap - size;
  return { side, start: Math.max(0, Math.min(start, room - size)) };
}

/** The index a key leads to from `from` (null: nowhere yet), or null when the key is not one of ours. */
export function keyStep(key: string, from: number | null, count: number, { down = 0 } = {}): number | null {
  if (!count) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -down, ArrowDown: down }[key];
  if (!by) return null;
  const to = (from ?? (by > 0 ? -1 : count)) + by;
  // Down from the last row of a grid stays: the last cell would be a step sideways.
  if (key === "ArrowUp" || key === "ArrowDown") return to < 0 || to >= count ? from : to;
  return Math.min(count - 1, Math.max(0, to));
}

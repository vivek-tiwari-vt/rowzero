// Partly adapted from Bklit UI (github.com/bklit/bklit-ui, commit 2dbc18a), MIT License, Copyright (c) 2026 uixmat. Full text: THIRD_PARTY_NOTICES.md.
import { runs, segments, type Point } from "./paths.ts";

/** A drawn edge as points close enough to be a curve; one list per run between gaps. */
export type Traced = Point[][];

/** Every 2 px, or at each measured point where those are closer. */
export const trace = (points: readonly (Point | null)[]): Traced =>
  runs(points).map((run) => [
    ...segments(run).flatMap(([a, b, c, d]) => {
      const steps = Math.max(1, Math.ceil((d.x - a.x) / 2));
      return Array.from({ length: steps }, (_, i) => {
        const t = i / steps;
        const s = 1 - t;
        return { x: a.x + t * (d.x - a.x), y: s ** 3 * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t ** 3 * d.y };
      });
    }),
    run[run.length - 1],
  ]);

/** Height at `x`; past an end, that end; in a gap, straight across. */
export function heightAt(line: readonly Point[], x: number): number {
  let low = 0;
  let high = line.length - 1;
  if (x <= line[0].x) return line[0].y;
  if (x >= line[high].x) return line[high].y;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (line[middle].x <= x) low = middle;
    else high = middle;
  }
  const [a, b] = [line[low], line[high]];
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
}

/** The shapes between two edges, `t` from 0 to 1. Null when either has fewer than two points: then it just changes. */
export function between(from: Traced, to: Traced): ((t: number) => Traced) | null {
  const old = from.flat();
  if (old.length < 2 || to.flat().length < 2) return null;
  const lines = to.map((run) => run.map(({ x, y }) => ({ x, y, was: heightAt(old, x) })));
  return (t) => lines.map((run) => run.map(({ x, y, was }) => ({ x, y: was + (y - was) * t })));
}

/** The path of one edge (a line) or two (an area). */
export function outline([top, bottom]: readonly Traced[]): string {
  const walk = (run: readonly Point[]) => run.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
  return top.map((run, i) => `M${walk(run)}${bottom ? `L${walk([...bottom[i]].reverse())}Z` : ""}`).join("");
}

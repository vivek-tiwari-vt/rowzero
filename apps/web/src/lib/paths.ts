/** SVG path strings and arc lengths for the chart kit. Pixels in, strings out. */

export interface Point {
  x: number;
  y: number;
}

/** Runs of consecutive measured points: a null breaks the line, it is never drawn as zero. */
export function runs(points: readonly (Point | null)[]): Point[][] {
  const out: Point[][] = [];
  let open: Point[] | null = null;
  for (const point of points) {
    if (!point) open = null;
    else if (open) open.push(point);
    else out.push((open = [point]));
  }
  return out;
}

const at = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

export const linePath = (points: readonly (Point | null)[]): string =>
  runs(points)
    .map((run) => `M${run.map(at).join("L")}`)
    .join("");

/** The area between `top` and `bottom` (same x positions, same gaps). */
export function bandPath(top: readonly (Point | null)[], bottom: readonly (Point | null)[]): string {
  const both = top.map((point, index) => (bottom[index] ? point : null));
  let index = 0;
  return runs(both)
    .map((run) => {
      while (both[index] !== run[0]) index += 1;
      const back = bottom.slice(index, index + run.length) as Point[];
      return `M${run.map(at).join("L")}L${back.reverse().map(at).join("L")}Z`;
    })
    .join("");
}

/**
 * Running totals for stacked areas: `[floor, roof]` per series per index. An index where any series is unmeasured
 * is null for every series, and a value below zero counts as zero.
 */
export function stack(series: readonly (readonly (number | null)[])[], length: number): ([number, number] | null)[][] {
  const sums = Array.from({ length }, (_, index): number | null => (series.every((values) => typeof values[index] === "number") ? 0 : null));
  return series.map((values) =>
    sums.map((floor, index): [number, number] | null => {
      if (floor === null) return null;
      const roof = floor + Math.max(0, values[index] as number);
      sums[index] = roof;
      return [floor, roof];
    }),
  );
}

export interface Arc {
  /** Index into the values given. */
  index: number;
  /** Length and start along the circle, for `stroke-dasharray` with round caps. */
  length: number;
  start: number;
}

/**
 * Arcs of a ring whose round ends stay `gap` apart. A share too small for its own round ends is drawn as a dot, and
 * the larger parts give up the room. Values of zero or less, or unmeasured, have no arc.
 */
export function ringArcs(values: readonly (number | null)[], circumference: number, cap: number, gap: number): Arc[] {
  const shown = values.flatMap((value, index) => (value !== null && value > 0 ? [{ index, value }] : []));
  const spare = shown.length > 1 ? cap + gap : 0;
  const least = spare && spare + 0.01;
  const small = new Set<number>();
  let shares: number[] = [];
  for (;;) {
    const rest = shown.reduce((sum, part, at) => (small.has(at) ? sum : sum + part.value), 0);
    shares = shown.map((part, at) => (small.has(at) ? least : (part.value / rest) * (circumference - small.size * least)));
    const short = shares.findIndex((share) => share < least - 1e-9);
    if (short < 0) break;
    small.add(short);
  }
  let start = 0;
  return shown.map(({ index }, at) => {
    const share = shares[at];
    const arc = { index, length: Math.max(0.01, share - spare), start: start + spare / 2 };
    start += share;
    return arc;
  });
}

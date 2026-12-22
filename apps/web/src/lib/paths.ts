/** SVG path strings and arc lengths for the chart kit. Pixels in, strings out. */

export interface Point {
  x: number;
  y: number;
  /** The slope of the curve here, when something else than its own neighbours decides it (a stack). */
  m?: number;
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

/**
 * Slopes of a monotone curve (Steffen 1990, as d3's monotoneX): between two points it never leaves their range, so
 * nothing is drawn above or below what was measured. `x` rises along the run.
 */
export function slopes(run: readonly Point[]): number[] {
  const secant = run.slice(1).map((to, i) => (to.y - run[i].y) / (to.x - run[i].x || 1));
  if (!secant.length) return run.map(() => 0);
  const inner = secant.slice(1).map((after, i) => {
    const before = secant[i];
    const [h0, h1] = [run[i + 1].x - run[i].x, run[i + 2].x - run[i + 1].x];
    const middle = (before * h1 + after * h0) / (h0 + h1 || 1);
    return (Math.sign(before) + Math.sign(after)) * Math.min(Math.abs(before), Math.abs(after), 0.5 * Math.abs(middle)) || 0;
  });
  if (!inner.length) return [secant[0], secant[0]];
  return [(3 * secant[0] - inner[0]) / 2, ...inner, (3 * secant[secant.length - 1] - inner[inner.length - 1]) / 2];
}

/** One cubic per pair of neighbours: start, two controls, end. */
export function segments(run: readonly Point[]): [Point, Point, Point, Point][] {
  const own = slopes(run);
  const m = run.map((point, i) => point.m ?? own[i]);
  return run.slice(1).map((to, i) => {
    const from = run[i];
    const third = (to.x - from.x) / 3;
    return [from, { x: from.x + third, y: from.y + third * m[i] }, { x: to.x - third, y: to.y - third * m[i + 1] }, to];
  });
}

/** The path commands after the first point of a run; `back` walks the very same curve the other way. */
function after(run: readonly Point[], back = false): string {
  // Two points are a straight line, unless a stack bends them.
  if (run.length === 2 && run.every((point) => point.m === undefined)) return `L${at(run[back ? 0 : 1])}`;
  const parts = segments(run);
  return (back ? parts.reverse().map(([p0, c1, c2]) => `C${at(c2)} ${at(c1)} ${at(p0)}`) : parts.map(([, c1, c2, p1]) => `C${at(c1)} ${at(c2)} ${at(p1)}`)).join("");
}

export const linePath = (points: readonly (Point | null)[]): string =>
  runs(points)
    .map((run) => `M${at(run[0])}${after(run)}`)
    .join("");

/** The area between `top` and `bottom` (same x positions, same gaps), with the curves their lines have. */
export function bandPath(top: readonly (Point | null)[], bottom: readonly (Point | null)[]): string {
  const both = top.map((point, index) => (bottom[index] ? point : null));
  let index = 0;
  return runs(both)
    .map((run) => {
      while (both[index] !== run[0]) index += 1;
      const under = bottom.slice(index, index + run.length) as Point[];
      return `M${at(run[0])}${after(run)}L${at(under[under.length - 1])}${after(under, true)}Z`;
    })
    .join("");
}

/**
 * The edge of a stacked layer: its roof, only along the stretches where the layer has some thickness at one end. A
 * layer worth nothing would otherwise be drawn in its own colour over the edge of the layer below.
 */
export function layerEdge(roof: readonly (Point | null)[], floor: readonly (Point | null)[]): string {
  const thick = (i: number) => hasThickness(roof[i], floor[i]);
  return roof
    .slice(1)
    .map((_, i) => (thick(i) || thick(i + 1) ? linePath(roof.slice(i, i + 2)) : ""))
    .join("");
}

/**
 * The roof with gaps where a stacked layer is worth nothing here and on both sides, so that its gliding edge is not
 * drawn over the layer below either.
 */
// shortcut: two such points in a row between thick ones stay joined while gliding, unlike `layerEdge`; to be exact,
// useMorph would have to glide segments instead of points.
export const thickRoof = (roof: readonly (Point | null)[], floor: readonly (Point | null)[]) =>
  roof.map((point, i) => ([i - 1, i, i + 1].some((j) => hasThickness(roof[j], floor[j])) ? point : null));

export const hasThickness = (roof: Point | null | undefined, floor: Point | null | undefined) => !!roof && !!floor && floor.y - roof.y > 1e-9;

/**
 * The edges of a range around a line, curved as the line plus the two distances to it. Each curved on its own, the
 * line could leave the band between two points at which it is inside.
 */
export function bandAround(line: readonly (Point | null)[], low: readonly (Point | null)[], high: readonly (Point | null)[]) {
  const lineSlope = new Map(runs(line).flatMap((run) => slopes(run).map((m, i) => [run[i].x, m] as const)));
  const edge = (points: readonly (Point | null)[]) => {
    const apart = runs(points.map((point, i) => (point && line[i] ? { x: point.x, y: point.y - (line[i] as Point).y } : null)));
    const apartSlope = new Map(apart.flatMap((run) => slopes(run).map((m, i) => [run[i].x, m] as const)));
    return points.map((point) => {
      const [along, off] = point ? [lineSlope.get(point.x), apartSlope.get(point.x)] : [];
      return point && along !== undefined && off !== undefined ? { ...point, m: along + off } : point;
    });
  };
  return { low: edge(low), high: edge(high) };
}

/**
 * Gives the roofs of stacked layers their slopes: the slope of the layer below plus that of the layer's own
 * thickness, so a layer is never thinner than nothing between two points. Where those add up to more than the slope
 * of the total's own curve, all layers are scaled down, or the top would rise above the measured totals. `lines` are
 * in pixels, lowest first.
 */
export function stackSlopes(lines: readonly (readonly (Point | null)[])[], baseline: number): { floors: (Point | null)[][]; roofs: (Point | null)[][] } {
  let under: (Point | null)[] = (lines[0] ?? []).map((point) => point && { x: point.x, y: baseline, m: 0 });
  const slopesAt = (points: readonly (Point | null)[]) => {
    const m = runs(points).flatMap(slopes);
    let next = 0;
    return points.map((point) => (point ? m[next++] : 0));
  };
  const height = (point: Point | null, from: number) => point && { x: point.x, y: from - point.y };
  const thickness = lines.map((line, which) => slopesAt(line.map((point, i) => height(point, which ? (lines[which - 1][i] as Point | null)?.y ?? baseline : baseline))));
  const total = slopesAt((lines[lines.length - 1] ?? []).map((point) => height(point, baseline)));
  const scale = total.map((slope, i) => {
    const sum = thickness.reduce((all, layer) => all + layer[i], 0);
    return sum ? Math.max(0, Math.min(1, slope / sum)) : 1;
  });
  const floors: (Point | null)[][] = [];
  const roofs = lines.map((line, which) => {
    floors.push(under);
    // Pixels grow downwards, so a layer that thickens lowers its roof's slope.
    const roof = line.map((point, i) => point && { ...point, m: ((under[i] as Point).m as number) - scale[i] * thickness[which][i] });
    under = roof;
    return roof;
  });
  return { floors, roofs };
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

/** Columns side by side from `left`, `step` wide and reaching `tops`, as one outline with no seams between them. */
export const stepPath = (tops: readonly number[], left: number, step: number, floor: number) =>
  `M${left} ${floor}${tops.map((top, index) => `V${top}H${left + (index + 1) * step}`).join("")}V${floor}`;

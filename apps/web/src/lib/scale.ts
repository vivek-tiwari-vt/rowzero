import { yScale, type YScale } from "./yAxis.ts";

export type Scale = (value: number) => number;

/** Maps `domain` onto `range`. A domain of no width maps everything to the middle of the range. */
export function linear([d0, d1]: readonly [number, number], [r0, r1]: readonly [number, number]): Scale {
  return d1 === d0 ? () => (r0 + r1) / 2 : (value) => r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

/** For areas and radii: equal steps in value are equal steps in area. Negative values keep their sign. */
export function squareRoot(domain: readonly [number, number], range: readonly [number, number]): Scale {
  const root = (value: number) => Math.sign(value) * Math.sqrt(Math.abs(value));
  const scale = linear([root(domain[0]), root(domain[1])], range);
  return (value) => scale(root(value));
}

/**
 * A value axis with 3 to 6 round, evenly spaced ticks whose ends cover every value. `zero` keeps 0 on the axis;
 * `whole` is for counts, which have no ticks between whole numbers.
 */
export function niceScale(values: readonly (number | null | undefined)[], { zero = false, whole = false } = {}): YScale {
  const known = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (zero || known.length === 0) known.push(0);
  const lo = known.reduce((a, b) => Math.min(a, b));
  const hi = known.reduce((a, b) => Math.max(a, b));
  const flat = lo === hi && lo !== 0;
  const scale = yScale(flat ? Math.min(0, lo) : lo, flat ? Math.max(0, hi) : hi, ["auto", "auto"], 4);
  if (!whole) return scale;
  const ticks = scale.ticks.filter(Number.isInteger);
  if (ticks.length > 1) return { domain: scale.domain, ticks };
  const ends: [number, number] = [Math.floor(scale.domain[0]), Math.max(Math.ceil(scale.domain[1]), Math.floor(scale.domain[0]) + 1)];
  return { domain: ends, ticks: ends };
}

/** The centre nearest to `center` at which a label `width` wide stays between `from` and `to`. */
export const clampCenter = (center: number, width: number, from: number, to: number) => Math.max(from + width / 2, Math.min(center, to - width / 2));

/** How far a label may be pushed off its mark before the steps would look uneven. */
const NUDGE = 4;

/**
 * Which labels to print and where: every n-th index, for the smallest n that leaves `gap` between neighbours and at
 * most `most` of them. The first is always shown. A later one that would have to move to stay inside is left out only
 * at the end; anywhere else it sends on to the next n, so the steps stay equal. `centers` must rise.
 */
export function fitLabels(centers: readonly number[], widths: readonly number[], from: number, to: number, gap = 12, most = 6) {
  const all = centers.map((center, index) => ({ index, at: clampCenter(center, widths[index], from, to) }));
  for (let step = 1; ; step += 1) {
    const kept = all.filter(({ index, at }) => index % step === 0 && (index === 0 || Math.abs(at - centers[index]) <= NUDGE));
    const clear = kept.every(({ index, at }, i) => !i || at - widths[index] / 2 >= kept[i - 1].at + widths[kept[i - 1].index] / 2 + gap - 1e-9);
    const even = kept.every(({ index }, i) => index === i * step);
    if (clear && even && kept.length <= most) return kept;
  }
}

/** The index of the point nearest `x`, for `count` points spread evenly from `left` to `right`. */
export function nearestIndex(x: number, left: number, right: number, count: number): number {
  const step = count > 1 ? (right - left) / (count - 1) : 1;
  return Math.min(count - 1, Math.max(0, Math.round((x - left) / step) || 0));
}

/** Where a tooltip of `tip` size goes beside the point: right of and below it, flipped or pushed to stay in `box`. */
export function placeTip(point: { x: number; y: number }, tip: { width: number; height: number }, box: { width: number; height: number }) {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
  const left = point.x + 12 + tip.width <= box.width ? point.x + 12 : point.x - 12 - tip.width;
  const top = point.y + 12 + tip.height <= box.height ? point.y + 12 : point.y - 12 - tip.height;
  return { left: clamp(left, box.width - tip.width), top: clamp(top, box.height - tip.height) };
}

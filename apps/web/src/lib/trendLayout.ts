import type { Format, Reference, Series } from "./charts.ts";
import { formatTicks } from "./format.ts";
import { runs, stack, type Point } from "./paths.ts";
import { linear, niceScale } from "./scale.ts";

export interface Range {
  /** What the band means, for the legend and the tooltip. */
  label: string;
  low: readonly (number | null)[];
  high: readonly (number | null)[];
}

export interface TrendData {
  kind: "line" | "area" | "stack";
  labels: readonly string[];
  series: readonly Series[];
  format: Format;
  reference?: Reference;
  range?: Range;
}

export const TOP = 16;
export const BOTTOM = 24;
export const CHAR = 7;
/** Line-end names need this much room between them, and a chart this wide to sit beside. */
const NAME_GAP = 16;
const NAME_WIDTH = 140;
const MIN_WIDTH_FOR_NAMES = 360;

/** Where everything of a line, area or stack chart goes in a box of this size. */
export function trendLayout({ kind, labels, series, reference, range, format }: TrendData, width: number, height: number) {
  const layers = kind === "stack" ? stack(series.map((entry) => entry.values), labels.length) : null;
  const measured = layers ? layers.flat().flatMap((pair) => (pair ? [pair[1]] : [])) : series.flatMap((entry) => [...entry.values]);
  const all = [...measured, ...(range ? [...range.low, ...range.high] : []), reference?.value];
  const known = all.filter((value): value is number => typeof value === "number");
  const low = known.reduce((a, b) => Math.min(a, b), Infinity);
  const high = known.reduce((a, b) => Math.max(a, b), -Infinity);
  const zero = kind !== "line" || (low >= 0 && low < high / 2);
  const scale = niceScale(all, { zero, whole: format === "count" || format === "score" });
  const texts = formatTicks(format, scale.ticks);
  const ticks = scale.ticks.map((value, index) => ({ value, text: texts[index] }));
  const left = 8 + CHAR * Math.max(...ticks.map((tick) => tick.text.length));
  const y = linear(scale.domain, [height - BOTTOM, TOP]);

  const last = series.map((entry, which) => labels.findLastIndex((_, index) => (layers ? layers[which][index] : typeof entry.values[index] === "number")));
  const nameAt = series.map((entry, which) => {
    const at = last[which];
    const pair = layers?.[which]?.[at];
    return at < 0 ? null : y(pair ? (pair[0] + pair[1]) / 2 : (entry.values[at] as number));
  });
  const nameWidth = 16 + CHAR * Math.max(0, ...series.map((entry) => entry.label.length));
  const ys = nameAt.filter((value): value is number => value !== null).sort((a, b) => a - b);
  // Whether names could sit at the line ends on a wide enough chart. It does not depend on the width.
  const fits = series.length > 1 && series.length <= 4 && nameWidth <= NAME_WIDTH && ys.every((value, index) => !index || value - ys[index - 1] >= NAME_GAP);
  const named = fits && width >= MIN_WIDTH_FOR_NAMES;
  const right = width - (named ? nameWidth : 8);
  const x = labels.length > 1 ? linear([0, labels.length - 1], [left, right]) : () => (left + right) / 2;

  const at = (index: number, value: number | null | undefined): Point | null => (typeof value === "number" ? { x: x(index), y: y(value) } : null);
  const lines = series.map((entry, which) => labels.map((_, index) => at(index, layers ? layers[which][index]?.[1] : entry.values[index])));
  // An area stands on zero, which its scale always includes, so losses hang below the baseline.
  const floors = kind === "line" ? [] : series.map((_, which) => labels.map((__, index) => at(index, layers ? layers[which][index]?.[0] : lines[which][index] ? 0 : null)));
  const band = range && { low: labels.map((_, index) => at(index, range.low[index])), high: labels.map((_, index) => at(index, range.high[index])) };
  const drawn = [...lines, ...(band ? [band.low, band.high] : [])].flatMap(runs);
  const referenceAt = reference && freeSpot(drawn, CHAR * reference.label.length, y(reference.value), left, right, height - BOTTOM);
  return { ticks, left, right, x, y, lines, floors, band, last, nameAt, named, fits, referenceAt };
}

/** Where the reference label covers the fewest lines: left or right end, above or below its own line. */
function freeSpot(drawn: readonly Point[][], width: number, line: number, left: number, right: number, floor: number) {
  const spots = [line - 6, line + 14].flatMap((y) => [left + 4, right - 4 - width].map((x) => ({ x, y })));
  const inside = spots.filter(({ y }) => y - 11 >= 0 && y + 3 <= floor);
  const covers = ({ x, y }: Point) =>
    drawn.reduce(
      (sum, run) =>
        sum +
        run.filter((from, index) => {
          const to = run[index + 1] ?? from;
          const [start, end] = [Math.max(from.x, x), Math.min(to.x, x + width)];
          if (start > end) return false;
          const at = (px: number) => (to.x === from.x ? from.y : from.y + ((px - from.x) / (to.x - from.x)) * (to.y - from.y));
          return Math.max(at(start), at(end)) >= y - 11 && Math.min(at(start), at(end)) <= y + 3;
        }).length,
      0,
    );
  return (inside.length ? inside : spots).reduce((best, spot) => (covers(spot) < covers(best) ? spot : best));
}

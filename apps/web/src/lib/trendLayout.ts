import type { Format, Reference, Series } from "./charts.ts";
import { formatTicks } from "./format.ts";
import { spread } from "./layout/spread.ts";
import { bandAround, runs, stack, stackSlopes, type Point } from "./paths.ts";
import { fitLabels, linear, niceScale } from "./scale.ts";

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
const NAME_GAP = 24;
const NAME_WIDTH = 140;
const MIN_WIDTH_FOR_NAMES = 360;
/** The most of the width the plot gives up at one end for half of a label. */
const END_ROOM = 0.15;

const nameRoom = (series: readonly Series[]) => 16 + CHAR * Math.max(0, ...series.map((entry) => entry.label.length));

/** Whether names can sit at the line ends of a wide enough chart. It does not depend on the width. */
export const namesFit = (series: readonly Series[]) => series.length > 1 && series.length <= 4 && nameRoom(series) <= NAME_WIDTH;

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
  // Room for the tick words, and for half of the first label, which is centred on the first point.
  const half = (label: string | undefined) => Math.min(Math.ceil((CHAR * (label?.length ?? 0)) / 2), Math.floor(END_ROOM * width));
  const left = Math.max(8 + CHAR * Math.max(...ticks.map((tick) => tick.text.length)), labels.length > 1 ? half(labels[0]) : 0);
  const y = linear(scale.domain, [height - BOTTOM, TOP]);

  const last = series.map((entry, which) => labels.findLastIndex((_, index) => (layers ? layers[which][index] : typeof entry.values[index] === "number")));
  const nameAt = series.map((entry, which) => {
    const at = last[which];
    const pair = layers?.[which]?.[at];
    return at < 0 ? null : y(pair ? (pair[0] + pair[1]) / 2 : (entry.values[at] as number));
  });
  const nameWidth = nameRoom(series);
  const fits = namesFit(series);
  const named = fits && width >= MIN_WIDTH_FOR_NAMES;
  const right = width - (named ? nameWidth : Math.max(8, half(labels.at(-1))));
  const marked = nameAt.filter((value): value is number => value !== null);
  const spaced = spread(marked, NAME_GAP, TOP, height - BOTTOM);
  let taken = 0;
  /** Where each name is written: at its mark, or spread off it when two would touch. */
  const nameY = nameAt.map((value) => (value === null ? null : spaced[taken++]));
  const x = labels.length > 1 ? linear([0, labels.length - 1], [left, right]) : () => (left + right) / 2;

  const at = (index: number, value: number | null | undefined): Point | null => (typeof value === "number" ? { x: x(index), y: y(value) } : null);
  const points = series.map((entry, which) => labels.map((_, index) => at(index, layers ? layers[which][index]?.[1] : entry.values[index])));
  const stacked = layers ? stackSlopes(points, y(0)) : null;
  const lines = stacked?.roofs ?? points;
  // An area stands on zero, which its scale always includes, so losses hang below the baseline.
  const floors = stacked?.floors ?? (kind === "line" ? [] : lines.map((line) => line.map((point) => point && { x: point.x, y: y(0) })));
  const edges = range && { low: labels.map((_, index) => at(index, range.low[index])), high: labels.map((_, index) => at(index, range.high[index])) };
  const band = edges && bandAround(lines[0] ?? [], edges.low, edges.high);
  const drawn = [...lines, ...(band ? [band.low, band.high] : [])].flatMap(runs);
  const referenceAt = reference && freeSpot(drawn, CHAR * reference.label.length, y(reference.value), left, right, height - BOTTOM);
  // A first label wider than its room is cut short, or it would be pushed over its neighbours. The tooltip has it whole.
  const most = Math.max(1, Math.floor((2 * x(0)) / CHAR));
  const words = labels.map((label, index) => (index === 0 && label.length > most ? `${label.slice(0, most - 1)}…` : label));
  const axis = !labels.length ? [] : fitLabels(labels.map((_, index) => x(index)), words.map((word) => word.length * CHAR), 0, width).map(({ index, at }) => ({ index, at, text: words[index] }));
  return { ticks, axis, left, right, x, y, lines, floors, band, last, nameAt, nameY, named, fits, referenceAt };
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

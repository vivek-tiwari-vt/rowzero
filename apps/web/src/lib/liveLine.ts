import { CHAR, type Format } from "./charts.ts";
import { formatTicks } from "./format.ts";
import type { Point } from "./paths.ts";
import { linear, niceScale } from "./scale.ts";
import { BOTTOM } from "./trendLayout.ts";

/** One thing that arrived. Points are oldest first; `total` is the running total with this one in it. */
export interface LivePoint {
  id: string;
  /** Names it in the tooltip. */
  label: string;
  /** The UTC time it arrived, as written under the axis: "14:05:12". */
  at: string;
  total: number;
}

/** What is on screen at one moment. `edge` counts points and may stand between two of them. */
export interface Frame {
  edge: number;
  low: number;
  high: number;
}

/** How many of the newest points are on screen. */
export const SHOWN = 40;
/** Above the plot is room for the figure over the dot. */
export const TOP = 40;
/** The view never trails by more: after a hidden tab or a burst it starts this many points back. */
const BEHIND = 3;
/** Room for "14:05:12" and the 12 px between two labels. */
const TIME = 8 * CHAR.micro;
/** The least space between two times. */
const APART = 12;
/** The line's window fades in over this much at its left edge (`.live-window`). */
const FADE = 16;
/** Room for "$99,999", so the plot does not move sideways each time the total gains a digit. */
const ROOM = 7;

/** The running total after the first `count` points; nothing had arrived before them. */
export const after = (points: readonly LivePoint[], count: number) => points[Math.min(count, points.length) - 1]?.total ?? 0;

/** The total at the dot. It is the height of the drawn curve there, so the dot never leaves the line. */
export function totalAt(points: readonly LivePoint[], edge: number): number {
  const whole = Math.floor(edge);
  const share = edge - whole;
  const from = after(points, whole);
  return from + (after(points, whole + 1) - from) * share * share * (3 - 2 * share);
}

/** `frame` with room for the dot: in a burst the total is far above the old axis before the axis gets there. */
export function framed(points: readonly LivePoint[], frame: Frame): Frame {
  const total = totalAt(points, frame.edge);
  return { edge: frame.edge, low: Math.min(frame.low, total), high: Math.max(frame.high, total) };
}

export const between = (from: Frame, to: Frame, share: number): Frame => {
  const mix = (a: number, b: number) => (share === 1 ? b : a + (b - a) * share);
  return { edge: mix(from.edge, to.edge), low: mix(from.low, to.low), high: mix(from.high, to.high) };
};

/** Where the glide to `to` begins. A list that got shorter was reset: that is a cut, not a ride back. */
export const startFrom = (shown: Frame | null, to: Frame): Frame => (!shown || shown.edge > to.edge ? to : { ...shown, edge: Math.max(shown.edge, to.edge - BEHIND) });

/** Everything about the picture that does not move: the axis, its room, and which points carry a time. */
export function liveLayout(points: readonly LivePoint[], end: number, format: Format, width: number) {
  const seen = Array.from({ length: SHOWN + 1 }, (_, back) => after(points, end - back));
  const [low, high] = [Math.min(...seen), Math.max(...seen)];
  const scale = niceScale(seen, { zero: low >= 0 && low < high / 2, whole: true });
  const texts = formatTicks(format, scale.ticks);
  const longest = Math.max(...texts.map((text) => text.length));
  // shortcut: the plot jumps once at $100,000 and at $10,000,000; put `left` into `Frame` if that shows.
  const left = 8 + CHAR.micro * (longest <= ROOM ? ROOM : Math.max(ROOM + 3, longest));
  const right = width - 8;
  const step = (right - left) / SHOWN;
  const every = Math.max(10, 5 * Math.ceil((TIME + APART) / step / 5));
  const times = points.slice(0, end).flatMap(({ at }, index) => ((index + 1) % every === 0 && index + 1 >= end - SHOWN - BEHIND ? [{ count: index + 1, at }] : []));
  // The first and the newest on screen are always timed: these two stand still, the others ride between them.
  const oldest = Math.max(1, end - SHOWN + 1);
  const under = right - (end - oldest) * step - TIME / 2;
  const first = end > oldest ? { x: Math.min(Math.max(left, under), right - 2 * TIME - APART), at: points[oldest - 1].at } : null;
  return {
    first,
    last: points[end - 1]?.at ?? "",
    target: { edge: end, low: scale.domain[0], high: scale.domain[1] } satisfies Frame,
    ticks: scale.ticks.map((value, index) => ({ value, text: texts[index] })),
    left,
    right,
    step,
    times,
  };
}

export type LiveLayout = ReturnType<typeof liveLayout>;

/** Pixels for one frame. Points are named by their count: the first that arrived is 1. */
export function place({ left, right, step, first }: Pick<LiveLayout, "left" | "right" | "step" | "first">, { edge, low, high }: Frame, height: number) {
  const x = (count: number) => right - (edge - count) * step;
  const y = linear([low, high], [height - BOTTOM, TOP]);
  const from = Math.max(left + FADE, first ? first.x + TIME + APART : 0);
  return { x, y, isWhole: (count: number) => x(count) - TIME / 2 >= from && x(count) + TIME / 2 <= right - TIME - APART };
}

/** The line: level until a point arrives, then one soft step to its total (`m: 0` makes every step start and end level).
 * Past the edge it stays level, so points that arrive while it is held change nothing. */
export function livePoints(points: readonly LivePoint[], frame: Frame, at: ReturnType<typeof place>): Point[] {
  const first = Math.floor(frame.edge) - SHOWN - 1;
  const last = Math.ceil(frame.edge);
  return Array.from({ length: SHOWN + 3 }, (_, index) => ({ x: at.x(first + index), y: at.y(after(points, Math.min(first + index, last))), m: 0 }));
}

/** The count of the point nearest to `x`, among those on screen. */
export const countAt = (x: number, { right, step }: Pick<LiveLayout, "right" | "step">, edge: number, end: number) =>
  Math.min(end, Math.max(1, end - SHOWN + 1, Math.round(edge - (right - x) / step)));

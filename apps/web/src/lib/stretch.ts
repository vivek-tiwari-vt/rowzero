/** Reading a stretch of a trend chart: how it is chosen, and what may be said about the points inside it. */

import type { Format } from "./charts.ts";
import { formatAs } from "./format.ts";
import { slopeWords } from "./layout/figures.ts";
import { isSideways } from "./layout/limit.ts";

/** Two point numbers: `anchor` is where it began, `head` the end that moves. Either may be the later one. */
export interface Stretch {
  anchor: number;
  head: number;
}

export const endsOf = ({ anchor, head }: Stretch): readonly [number, number] => [Math.min(anchor, head), Math.max(anchor, head)];

export interface Gesture {
  press: { pointer: number; x: number; y: number; index: number; isDragging: boolean } | null;
  /** On screen now. */
  live: Stretch | null;
  /** What a drag that is taken away goes back to. */
  kept: Stretch | null;
}

export const atRest = (kept: Stretch | null): Gesture => ({ press: null, live: kept, kept });

export type Act =
  | { type: "down"; pointer: number; x: number; y: number; index: number }
  | { type: "move"; pointer: number; x: number; y: number; index: number; isHeld: boolean }
  | { type: "up"; pointer: number }
  | { type: "cancel"; pointer: number };

/** The gesture after one pointer event. The same object back means that nothing on screen changes. */
export function step(now: Gesture, act: Act): Gesture {
  const { press } = now;
  // A second finger never takes over from the first.
  if (press && press.pointer !== act.pointer) return now;
  if (act.type === "down") return { ...now, press: { pointer: act.pointer, x: act.x, y: act.y, index: act.index, isDragging: false } };
  if (!press) return now;
  if (act.type === "cancel") return atRest(now.kept);
  if (act.type === "up" || !act.isHeld) return atRest(now.live);
  if (!press.isDragging && !isSideways(act.x - press.x, act.y - press.y)) return now;
  if (press.isDragging && now.live?.head === act.index) return now;
  return { ...now, press: { ...press, isDragging: true }, live: { anchor: press.index, head: act.index } };
}

/**
 * The gesture once the points are drawn anew. A drag goes on from the point it began at, wherever that stands now; its
 * other end stays under the pointer. When that point is gone, so is the drag.
 */
export function redrawn(now: Gesture, before: readonly string[], labels: readonly string[], kept: Stretch | null): Gesture {
  const { press, live } = now;
  const index = press ? labels.indexOf(before[press.index]) : -1;
  if (!press || index < 0) return atRest(kept);
  return { press: { ...press, index }, kept, live: press.isDragging && live ? { anchor: index, head: Math.min(live.head, labels.length - 1) } : kept };
}

/** Shift with an arrow, Home or End. It goes on from the stretch's moving end, or starts at the point the person is on. */
export function stretchForKey(press: { key: string; shiftKey: boolean; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }, now: Stretch | null, at: number, count: number): Stretch | null {
  if (!press.shiftKey || press.metaKey || press.ctrlKey || press.altKey || count < 2) return null;
  const from = now?.head === at ? now : { anchor: at, head: at };
  const head = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[press.key];
  return head === undefined ? null : { anchor: from.anchor, head: Math.min(count - 1, Math.max(0, head)) };
}

export interface Reading {
  /**
   * What the measure is, which decides what may be said. `amount`: each point is its own amount, so they add up.
   * `level`: each point is an average or a share. `running`: a total so far, starting from 0. `spread`: a percentile,
   * which can be neither added nor averaged.
   */
  kind: "amount" | "level" | "running" | "spread";
  /** "Orders 41 to 66", for the points `from` to `to`. */
  span: (from: number, to: number) => string;
  /** How many things each point was worked out over. Said beside the figures, and the weight of every average. */
  over?: { counts: readonly number[]; one: string; many: string };
  /** One point, for "Per hour". `over` says "Per order" instead. */
  step: string;
}

type Values = readonly (number | null)[];
type Ends = readonly [number, number];

const isKnown = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

function figuresOf(values: Values, [from, to]: Ends, { over }: Reading) {
  let [total, weighed, weight, orders] = [0, 0, 0, 0];
  let [low, high] = [Infinity, -Infinity];
  let first: number | null = null;
  let last: number | null = null;
  for (let index = from; index <= to; index += 1) {
    const value = values[index];
    const count = over ? (over.counts[index] ?? 0) : 1;
    orders += count;
    if (!isKnown(value)) continue;
    total += value;
    weighed += value * count;
    weight += count;
    low = Math.min(low, value);
    high = Math.max(high, value);
    first ??= value;
    last = value;
  }
  const before = from === 0 ? 0 : (values.slice(0, from).findLast(isKnown) ?? null);
  const none = last === null;
  return {
    total: none ? null : total,
    each: weight ? total / weight : null,
    average: weight ? weighed / weight : null,
    low: none ? null : low,
    high: none ? null : high,
    first,
    last,
    added: last === null || before === null ? null : last - before,
    orders,
  };
}

const signed = (format: Format): Format => (format === "usd" ? "usd_change" : format);
/** An average of whole things is not whole. */
const averaged = (format: Format): Format => (format === "count" ? "decimal" : format);

function between(format: Format, low: number | null, high: number | null) {
  const [a, b] = [formatAs(format, low), formatAs(format, high)];
  return a === b ? a : `${a} to ${b}`;
}

export interface Cell {
  label: string;
  value: string;
}

/** The three figures under one line. */
export function readOne(values: Values, ends: Ends, reading: Reading, format: Format): Cell[] {
  const found = figuresOf(values, ends, reading);
  const per = `Per ${reading.over?.one ?? reading.step}`;
  const words = slopeWords({ before: found.first, after: found.last }, format).change ?? "not measured";
  // From 71% to 75% is 4 points up, not 4%.
  const change = { label: "First to last", value: format === "percent" ? words.replace("%", " points") : words };
  switch (reading.kind) {
    case "amount":
      return [{ label: "Total", value: formatAs(format, found.total) }, { label: per, value: formatAs(averaged(format), found.each) }, change];
    case "level":
      return [{ label: "Average", value: formatAs(averaged(format), found.average) }, change, { label: "Low to high", value: between(format, found.low, found.high) }];
    case "running":
      return [
        { label: "Added", value: formatAs(signed(format), found.added) },
        { label: per, value: formatAs(signed(averaged(format)), found.added === null || !found.orders ? null : found.added / found.orders) },
        { label: "Reached", value: formatAs(format, found.last) },
      ];
    case "spread":
      return [{ label: "Lowest", value: formatAs(format, found.low) }, { label: "Highest", value: formatAs(format, found.high) }, change];
  }
}

/** The one figure each of several lines gets. */
export function readBrief(values: Values, ends: Ends, reading: Reading, format: Format): string {
  const found = figuresOf(values, ends, reading);
  switch (reading.kind) {
    case "amount":
      return formatAs(format, found.total);
    case "level":
      return formatAs(averaged(format), found.average);
    case "running":
      return formatAs(signed(format), found.added);
    case "spread":
      return between(format, found.low, found.high);
  }
}

const BRIEF_WORD: Record<Reading["kind"], string> = { amount: "total", level: "average", running: "added", spread: "low to high" };

/** "26 of 200 orders, 2 of 4 points not measured": what the figures were worked out over. */
export function readOver(series: readonly Values[], [from, to]: Ends, { over }: Reading): string {
  const points = to - from + 1;
  const parts: string[] = [];
  if (over) {
    const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
    const [here, all] = [sum(over.counts.slice(from, to + 1)), sum(over.counts)];
    const part = here === all ? "" : `${here.toLocaleString("en-US")} of `;
    parts.push(`${part}${all.toLocaleString("en-US")} ${all === 1 ? over.one : over.many}`);
  }
  let missing = 0;
  for (let index = from; index <= to; index += 1) if (series.some((values) => !isKnown(values[index]))) missing += 1;
  if (missing) parts.push(`${missing} of ${points} ${points === 1 ? "point" : "points"} not measured`);
  return parts.join(", ");
}

/** Every text of the strip above a chart, in the order they stand: which points, over how many, then the figures. */
export function stripTexts(series: readonly Values[], ends: Ends | null, count: number, reading: Reading, format: Format): string[] {
  const all: Ends = [0, count - 1];
  const here = ends ?? all;
  const about = [readOver(series, here, reading), series.length > 1 ? BRIEF_WORD[reading.kind] : ""].filter(Boolean).join(", ");
  return [
    count ? reading.span(...here) : "",
    ends || count < 2 ? about : [about, "Drag to read a part"].filter(Boolean).join(". "),
    ...(series.length > 1 ? series.map((values) => readBrief(values, here, reading, format)) : readOne(series[0] ?? [], here, reading, format).map((cell) => cell.value)),
  ];
}

/** The same as one sentence, for a screen reader. `names` are the lines', when there are several. */
export function stretchSaid(series: readonly Values[], ends: Ends, reading: Reading, format: Format, names: readonly string[]): string {
  const figures =
    series.length > 1 ? series.map((values, index) => `${names[index]} ${readBrief(values, ends, reading, format)}`) : readOne(series[0] ?? [], ends, reading, format).map((cell) => `${cell.label} ${cell.value}`);
  const [span, about] = stripTexts(series, ends, ends[1] + 1, reading, format);
  return `${[span, about].filter(Boolean).join(", ")}: ${figures.join(", ")}`;
}

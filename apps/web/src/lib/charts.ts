/** What every chart of the kit takes. Plain data only: no product words, no JSX, so generated screens can use the same shapes. */

export type ColorKey =
  | "series-1"
  | "series-2"
  | "series-3"
  | "series-4"
  | "series-5"
  | "series-6"
  | "series-none"
  | "status-safe"
  | "status-warn"
  | "status-critical";

export type Format = "usd" | "usd_change" | "count" | "percent" | "chance" | "ms" | "score" | "decimal" | "hours";

/** The heights a chart is drawn at, so two beside each other match (docs/03 11.2). */
export const CHART_HEIGHT = { low: 160, mid: 220, high: 300 } as const;

/** A ring's stroke and widest size, shared with its waiting outline. */
export const RING = { thick: 10, max: 280 } as const;

/** About the width of one character at the two small type sizes, to make room before anything is drawn. */
export const CHAR = { micro: 7, dense: 7.5 } as const;

/** A colour mixed into the card, for large areas and for the bars a title does not talk about. */
export const tintOf = (color: ColorKey, percent: number) => `color-mix(in oklab, var(--${color}) ${percent}%, var(--bg-panel))`;

/** A plain area is strongest far from zero and almost clear on the zero line. */
export const AREA_TOP = 0.28;
export const AREA_FOOT = 0.04;

/** Three gradient stops from `top` to `bottom`. The same distance from `zero` always has the same strength, gain or loss. */
export function fillStops(top: number, zero: number, bottom: number): { offset: number; opacity: number }[] {
  const far = Math.max(zero - top, bottom - zero);
  return [top, zero, bottom].map((at) => ({ offset: (at - top) / (bottom - top), opacity: AREA_FOOT + ((AREA_TOP - AREA_FOOT) * Math.abs(at - zero)) / far }));
}

/** The solid edge of a tinted area: nudged towards the ink, so every hue stands 3:1 off the card. */
export const EDGE_MIX = 85;
export const edgeOf = (color: ColorKey) => `color-mix(in oklab, var(--${color}) ${EDGE_MIX}%, var(--text-primary))`;

/** The table behind a chart: shown at full size and read by screen readers. */
export interface TableData {
  head: readonly string[];
  rows: readonly (readonly (string | number | null)[])[];
}

/** The words every chart must carry (docs/03 5.1). `finding` comes from a tested function in src/lib/findings. */
export interface ChartWords {
  finding: string;
  shows: string;
  howToRead: string;
  source: string;
  table: TableData;
}

export interface LegendItem {
  label: string;
  color: ColorKey;
  mark?: "dot" | "line" | "dashed";
}

/** One measured thing. `value` null is "not measured" and is never drawn as zero. */
export interface Datum {
  id: string;
  label: string;
  value: number | null;
  color?: ColorKey;
  /** Said under the figure or in the tooltip. */
  note?: string;
  /** The value written out, when the whole column shares a unit that `format` cannot know. */
  figure?: string;
}

export interface Series {
  id: string;
  label: string;
  color: ColorKey;
  values: readonly (number | null)[];
  dashed?: boolean;
}

export interface Reference {
  value: number;
  label: string;
}

/** Props every chart takes. `onPick` makes marks buttons; charts without it are pictures with a text alternative. */
export interface ChartBase {
  format: Format;
  height?: number;
  onPick?: (id: string) => void;
}

export interface FigureTileData {
  label: string;
  value: number | null;
  format: Format;
  /** Change against the period before; `good` says which direction is welcome. */
  change?: { value: number; format: Format; good: "up" | "down" | "none"; against: string };
  trend?: readonly number[];
  /** The colour of the thing the figure counts, for its sparkline. */
  color?: ColorKey;
  note?: string;
  /** Where the lines behind the figure are, said after the note. */
  link?: { href: string; label: string };
}

export interface SquaresData {
  filled: number;
  color: ColorKey;
  filledLabel: string;
  emptyLabel: string;
}

/** Steps add up from zero; a `total` step draws from the baseline to the running sum. */
export interface WaterfallStep {
  id: string;
  label: string;
  value: number;
  kind: "add" | "take" | "total";
  note?: string;
}

export interface SlopeRow {
  id: string;
  label: string;
  before: number | null;
  after: number | null;
  color?: ColorKey;
  /** Said in the tooltip when `label` is only a number. */
  name?: string;
}

export interface StripMark {
  id: string;
  value: number;
  label: string;
  emphasis?: boolean;
}

export interface FlowNode {
  id: string;
  label: string;
  /** Column from the left, 0 first. */
  stage: number;
  color: ColorKey;
}

export interface FlowEdge {
  source: string;
  target: string;
  value: number;
}

export interface TreeGroup {
  id: string;
  label: string;
  color: ColorKey;
  children: readonly { id: string; label: string; value: number }[];
}

export interface Bubble {
  id: string;
  x: number;
  y: number;
  size: number;
  color: ColorKey;
  label: string;
}

export interface LimitDot {
  id: string;
  cost: number;
  worth: number;
  label: string;
}

export interface HeatRow {
  id: string;
  label: string;
  cells: readonly { value: number | null; note?: string }[];
}

export interface HonestyPoint {
  said: number;
  was: number | null;
  count: number;
}

export interface StepBar {
  id: string;
  label: string;
  startMs: number;
  durationMs: number;
  depth: number;
  color: ColorKey;
  failed?: string;
  note?: string;
}

export interface UptimeRow {
  id: string;
  label: string;
  state: string;
  tone: "safe" | "warn" | "critical" | "neutral";
  /** Oldest first: share of checks that found it running, null when nothing was checked. */
  bars: readonly { at: string; share: number | null }[];
}

export interface StripEvent {
  id: string;
  at: number;
  label: string;
  color: ColorKey;
}

export interface MapDot {
  id: string;
  x: number;
  y: number;
  color: ColorKey;
  /** Hollow dots are the ones made by the product, filled dots are real. */
  hollow?: boolean;
  label: string;
}

export interface ShapeBin {
  label: string;
  a: number;
  b: number;
}

export interface LadderRow {
  id: string;
  label: string;
  value: number;
  low: number;
  high: number;
  color?: ColorKey;
  isLive?: boolean;
  isPicked?: boolean;
  note?: string;
}

export interface RangeData {
  low: number;
  likely: number;
  high: number;
  actual?: number | null;
}

export interface GraphNode {
  id: string;
  label: string;
  note?: string;
  /** Said in place of the state's own word. */
  word?: string;
  column: number;
  row: number;
  state: "waiting" | "running" | "done" | "skipped" | "failed" | "needs_you";
}

export interface GraphEdge {
  source: string;
  target: string;
  /** Dots travel along the line. Only while something is really running. */
  isBusy?: boolean;
}

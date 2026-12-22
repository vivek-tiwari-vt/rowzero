"use client";

import { CHART_HEIGHT, type ColorKey, type Format } from "@/lib/charts";
import type { LivePoint } from "@/lib/liveLine";
import { LiveSurface } from "./LiveSurface";
import { Plot } from "./Plot";

export interface LiveLineProps {
  /** Oldest first. The newest 40 are drawn. */
  points: readonly LivePoint[];
  format: Format;
  /** What the running total and one point's own part of it are called in the tooltip. */
  names: { total: string; step: string };
  color?: ColorKey;
  height?: number;
  /** Receives the id of the point. */
  onPick?: (id: string) => void;
}

/** A running total that grows while things arrive, and rests when nothing does. */
export function LiveLine({ height = CHART_HEIGHT.mid, ...props }: LiveLineProps) {
  return <Plot height={height}>{(width) => (width && props.points.length ? <LiveSurface {...props} width={width} height={height} /> : null)}</Plot>;
}

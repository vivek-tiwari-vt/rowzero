"use client";

import { CHART_HEIGHT, type ColorKey, type Format } from "@/lib/charts";
import { useSize } from "@/hooks/useSize";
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

/** A running total that grows while things arrive, and rests when nothing does. At least `height`; more where there is room. */
export function LiveLine({ height = CHART_HEIGHT.mid, ...props }: LiveLineProps) {
  const room = useSize();
  const tall = Math.max(height, room.height);
  // The chart lies over the measured box, so its own height never feeds back into it.
  return (
    <div ref={room.ref} className="relative min-w-0 flex-1" style={{ minHeight: height }}>
      <div className="absolute inset-x-0 top-0">
        <Plot height={tall}>{(width) => (width && props.points.length ? <LiveSurface {...props} width={width} height={tall} /> : null)}</Plot>
      </div>
    </div>
  );
}

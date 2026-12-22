"use client";

import { useCountUp } from "@/hooks/useCountUp";
import { edgeOf, tintOf, type FigureTileData } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { bandPath, linePath } from "@/lib/paths";
import { linear } from "@/lib/scale";
import { FigureChange } from "./FigureChange";
import { Plot } from "./Plot";

/** One total: its figure, how it changed and where it has been. */
export function FigureTile({ data, height = 40 }: { data: FigureTileData; height?: number }) {
  const shown = useCountUp(data.value);
  const trend = data.trend ?? [];
  const low = Math.min(...trend);
  const high = Math.max(...trend);
  const color = data.color ?? "series-1";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-dense text-secondary">{data.label}</p>
      <p className={cn("num break-words text-figure font-medium", data.value === null && "text-muted")}>{data.value === null ? "Not measured" : formatAs(data.format, shown)}</p>
      {data.change ? <FigureChange change={data.change} /> : null}
      {trend.length > 1 ? (
        <Plot height={height}>
          {(width) => {
            const y = linear([low, high], [height - 6, 4]);
            // Room for the end dot on every side.
            const inner = linear([0, trend.length - 1], [4, width - 4]);
            const points = trend.map((value, index) => ({ x: inner(index), y: y(value) }));
            const end = points[points.length - 1];
            return width ? (
              <svg width={width} height={height} aria-hidden className="draw-x">
                {/* A flat line is its own lowest value: there is nothing under it to fill. */}
                {high > low ? <path d={bandPath(points, points.map((point) => ({ x: point.x, y: height - 4 })))} fill={tintOf(color, 18)} /> : null}
                <path d={linePath(points)} fill="none" stroke={edgeOf(color)} strokeWidth={2} strokeLinecap="round" />
                <circle cx={end.x} cy={end.y} r={3} fill={edgeOf(color)} />
              </svg>
            ) : null;
          }}
        </Plot>
      ) : null}
      {data.note ? <p className="text-dense text-muted">{data.note}</p> : null}
    </div>
  );
}

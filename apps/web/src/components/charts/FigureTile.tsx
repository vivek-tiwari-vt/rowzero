"use client";

import { useCountUp } from "@/hooks/useCountUp";
import type { FigureTileData } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { linePath } from "@/lib/paths";
import { linear } from "@/lib/scale";
import { FigureChange } from "./FigureChange";
import { Plot } from "./Plot";

/** One total: its figure, how it changed and where it has been. */
export function FigureTile({ data, height = 40 }: { data: FigureTileData; height?: number }) {
  const shown = useCountUp(data.value);
  const trend = data.trend ?? [];
  const low = Math.min(...trend);
  const high = Math.max(...trend);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-dense text-secondary">{data.label}</p>
      <p className={cn("num break-words text-figure font-medium", data.value === null && "text-muted")}>{formatAs(data.format, shown)}</p>
      {data.change ? <FigureChange change={data.change} /> : null}
      {trend.length > 1 ? (
        <Plot height={height}>
          {(width) => {
            const x = linear([0, trend.length - 1], [1, width - 1]);
            const y = linear([low, high], [height - 2, 2]);
            const d = linePath(trend.map((value, index) => ({ x: x(index), y: y(value) })));
            return width ? (
              <svg width={width} height={height} aria-hidden className="draw-x">
                <path d={d} fill="none" stroke="var(--accent-text)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            ) : null;
          }}
        </Plot>
      ) : null}
      {data.note ? <p className="text-dense text-muted">{data.note}</p> : null}
    </div>
  );
}

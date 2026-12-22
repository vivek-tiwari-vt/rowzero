"use client";

import { useCountUp } from "@/hooks/useCountUp";
import { edgeOf, tintOf, type FigureTileData } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs, tileFigure } from "@/lib/format";
import { linear } from "@/lib/scale";
import { FigureChange } from "./FigureChange";
import { MorphPath } from "./MorphPath";
import { Plot } from "./Plot";

/** One total: its figure, how it changed and where it has been. */
export function FigureTile({ data, height = 40 }: { data: FigureTileData; height?: number }) {
  // Whole figures count in whole steps, or $2 to $8 would pass through cents. A share is a fraction of 1.
  const isWhole = data.format !== "percent" && Number.isInteger(data.value);
  const figure = useCountUp<HTMLParagraphElement>(data.value, (value) => tileFigure(data.format, isWhole ? Math.round(value) : value));
  const trend = data.trend ?? [];
  const low = Math.min(...trend);
  const high = Math.max(...trend);
  const color = data.color ?? "series-1";
  // Said only where the figure is shortened: a phone cannot hover for it.
  const full = data.value !== null && tileFigure(data.format, data.value) !== formatAs(data.format, data.value) ? formatAs(data.format, data.value) : null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-dense text-secondary">{data.label}</p>
      <p ref={figure} title={full ?? undefined} className={cn("num break-words text-figure font-medium", data.value === null && "text-muted")}>{data.value === null ? "Not measured" : tileFigure(data.format, data.value)}</p>
      {full ? <p className="num break-words text-dense text-muted">{full}</p> : null}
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
              <svg width={width} height={height} aria-hidden>
                <g className="draw-x">
                  {/* A flat line is its own lowest value: there is nothing under it to fill. */}
                  {high > low ? <MorphPath top={points} bottom={points.map((point) => ({ x: point.x, y: height - 4 }))} width={width} fill={tintOf(color, 18)} /> : null}
                  <MorphPath top={points} width={width} fill="none" stroke={edgeOf(color)} strokeWidth={2} strokeLinecap="round" />
                </g>
                <circle className="move draw-end" cx={end.x} cy={end.y} r={3} fill={edgeOf(color)} />
              </svg>
            ) : null;
          }}
        </Plot>
      ) : null}
      {data.note || data.link ? (
        <p className="text-dense text-muted">
          {data.note}{" "}
          {data.link ? (
            <a href={data.link.href} className="hit text-accent-text hover:underline">
              {data.link.label}
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

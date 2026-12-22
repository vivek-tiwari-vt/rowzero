"use client";

import { CHART_HEIGHT, type ChartBase, type Reference } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs, formatTicks } from "@/lib/format";
import { drawAt, EACH_MAX } from "@/lib/motion";
import { stepPath } from "@/lib/paths";
import { fitLabels, linear, niceScale } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const TOP = 20;
const BOTTOM = 24;
const CHAR = 7;

interface Props extends ChartBase {
  /** A `label` names the whole range, "80 to 90". Labels are unique when `onPick` is given. */
  bins: readonly { label: string; value: number }[];
  /** A line across the bins: its `value` counts bins from the left edge, so 2.5 is the middle of the third. */
  marker?: Reference;
  /** `onPick` receives the label of the bin. */
  onPick?: (id: string) => void;
}

/** How often each range happened. */
export function Histogram({ bins, marker, format, height = CHART_HEIGHT.mid, onPick }: Props) {
  const scale = niceScale(bins.map((bin) => bin.value), { zero: true, whole: format === "count" || format === "score" });
  const texts = formatTicks(format, scale.ticks);
  const y = linear(scale.domain, [height - BOTTOM, TOP]);
  const left = 8 + CHAR * Math.max(...texts.map((text) => text.length));

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width || !bins.length) return null;
        const step = (width - left) / bins.length;
        // A gap would swallow a very narrow bar, and separate ones leave seams: those are one shape.
        const dense = step < 4;
        const each = !dense && bins.length <= EACH_MAX;
        const tall = (value: number) => Math.max(0, y(0) - y(Math.max(0, value)));
        const widths = bins.map((bin) => bin.label.length * CHAR);
        const at = marker ? left + Math.min(bins.length, Math.max(0, marker.value)) * step : 0;
        const flip = at > width / 2;
        return (
          <div className="relative text-micro text-muted" style={{ height }}>
            {scale.ticks.map((tick, index) => (
              <div key={tick} aria-hidden className="move absolute inset-x-0" style={{ top: y(tick) }}>
                <span className="absolute -translate-y-1/2 text-right" style={{ width: left - 8 }}>
                  {texts[index]}
                </span>
                <span className={cn("absolute right-0 border-t", tick === 0 && "border-strong")} style={{ left }} />
              </div>
            ))}
            <div className={cn("absolute inset-0", !each && "draw-y")}>
              {bins.map((bin, index) => (
                <Mark
                  key={index}
                  index={index}
                  count={bins.length}
                  content={{ label: bin.label, rows: [{ value: formatAs(format, bin.value), color: "series-1" }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(bin.label))}
                  className={cn("absolute rounded-sm", dense ? "hover:bg-accent-soft" : "hover:bg-subtle")}
                  style={{ left: left + index * step, width: step, top: TOP, bottom: BOTTOM }}
                >
                  {dense ? null : (
                    <span data-ink className={cn("absolute bottom-0 rounded-t-sm bg-series-1", each && "move grow-y")} style={{ left: 1, width: step - 2, height: tall(bin.value), transformOrigin: "bottom", ...(each && drawAt(index, bins.length)) }} />
                  )}
                </Mark>
              ))}
              {dense ? (
                <svg width={width} height={height} aria-hidden className="pointer-events-none absolute inset-0">
                  <path d={stepPath(bins.map((bin) => y(0) - tall(bin.value)), left, step, y(0))} fill="var(--series-1)" />
                </svg>
              ) : null}
            </div>
            {fitLabels(bins.map((_, index) => left + (index + 0.5) * step), widths, 0, width).map(({ index, at: center }) => (
              <span key={index} aria-hidden className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap" style={{ left: center }}>
                {bins[index].label}
              </span>
            ))}
            {marker ? (
              <div className="pointer-events-none absolute border-l border-muted" style={{ left: at, top: 0, bottom: BOTTOM }}>
                <span className="absolute top-0 whitespace-nowrap bg-panel px-1 text-secondary" style={flip ? { right: 0 } : { left: 0 }}>
                  {marker.label}
                </span>
              </div>
            ) : null}
          </div>
        );
      }}
    </Plot>
  );
}

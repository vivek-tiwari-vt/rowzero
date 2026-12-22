"use client";

import type { ChartBase, Reference } from "@/lib/charts";
import { formatAs, formatTicks } from "@/lib/format";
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
export function Histogram({ bins, marker, format, height = 200, onPick }: Props) {
  const scale = niceScale(bins.map((bin) => bin.value), { zero: true, whole: format === "count" || format === "score" });
  const texts = formatTicks(format, scale.ticks);
  const y = linear(scale.domain, [height - BOTTOM, TOP]);
  const left = 8 + CHAR * Math.max(...texts.map((text) => text.length));

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width || !bins.length) return null;
        const step = (width - left) / bins.length;
        const bar = Math.min(24, Math.max(1, step - (step < 4 ? 0 : 2)));
        const widths = bins.map((bin) => bin.label.length * CHAR);
        const at = marker ? left + Math.min(bins.length, Math.max(0, marker.value)) * step : 0;
        const flip = at > width / 2;
        return (
          <div className="relative text-micro text-muted" style={{ height }}>
            {scale.ticks.map((tick, index) => (
              <div key={tick} aria-hidden className="absolute inset-x-0" style={{ top: y(tick) }}>
                <span className="absolute -translate-y-1/2 text-right" style={{ width: left - 8 }}>
                  {texts[index]}
                </span>
                <span className="absolute right-0 border-t border-dotted border-strong" style={{ left }} />
              </div>
            ))}
            <div className="draw-y absolute inset-0">
              {bins.map((bin, index) => (
                <Mark
                  key={index}
                  index={index}
                  count={bins.length}
                  content={{ label: bin.label, rows: [{ value: formatAs(format, bin.value), color: "series-1" }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(bin.label))}
                  className="absolute rounded-sm hover:bg-subtle"
                  style={{ left: left + index * step, width: step, top: TOP, bottom: BOTTOM }}
                >
                  <span
                    className="move absolute bottom-0 rounded-t-sm bg-series-1"
                    style={{ left: (step - bar) / 2, width: bar, height: Math.max(0, y(0) - y(Math.max(0, bin.value))) }}
                  />
                </Mark>
              ))}
            </div>
            {fitLabels(bins.map((_, index) => left + (index + 0.5) * step), widths, 0, width).map(({ index, at: center }) => (
              <span key={index} aria-hidden className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap" style={{ left: center }}>
                {bins[index].label}
              </span>
            ))}
            {marker ? (
              <div className="pointer-events-none absolute border-l border-dashed border-muted" style={{ left: at, top: 0, bottom: BOTTOM }}>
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

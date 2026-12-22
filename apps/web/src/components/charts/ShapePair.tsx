"use client";

import type { Format, ShapeBin } from "@/lib/charts";
import { formatAs, formatTicks } from "@/lib/format";
import { fitLabels, linear, niceScale } from "@/lib/scale";
import { Legend } from "./Legend";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const TOP = 8;
const BOTTOM = 24;
const CHAR = 7;

interface Props {
  bins: readonly ShapeBin[];
  aLabel: string;
  bLabel: string;
  format?: Format;
  height?: number;
}

/** Two step shapes over the same bins on one scale: the first filled, the second outlined. */
export function ShapePair({ bins, aLabel, bLabel, format = "count", height = 180 }: Props) {
  const scale = niceScale(bins.flatMap((bin) => [bin.a, bin.b]), { zero: true, whole: format === "count" });
  const texts = formatTicks(format, scale.ticks);
  const left = 8 + CHAR * Math.max(...texts.map((text) => text.length));
  const y = linear(scale.domain, [height - BOTTOM, TOP]);

  return (
    <div className="flex flex-col gap-2">
      <Legend
        items={[
          { label: `${aLabel}, filled`, color: "series-1", mark: "band" },
          { label: `${bLabel}, outlined`, color: "series-4", mark: "line" },
        ]}
      />
      <Plot height={height}>
        {(width, tips) => {
          if (!width || !bins.length) return null;
          const step = (width - left) / bins.length;
          const steps = (side: "a" | "b") => bins.map((bin, index) => `V${y(bin[side])}H${left + (index + 1) * step}`).join("");
          return (
            <div className="relative text-micro text-muted" style={{ height }}>
              <svg width={width} height={height} aria-hidden className="block">
                {scale.ticks.map((tick, index) => (
                  <g key={tick}>
                    <line x1={left} x2={width} y1={y(tick)} y2={y(tick)} stroke="var(--border-strong)" strokeDasharray="1 4" strokeLinecap="round" />
                    <text x={left - 8} y={y(tick) + 4} textAnchor="end" fill="var(--text-muted)">
                      {texts[index]}
                    </text>
                  </g>
                ))}
                <g className="draw-y">
                  <path d={`M${left} ${y(0)}${steps("a")}V${y(0)}Z`} fill="var(--series-1)" fillOpacity={0.35} />
                  <path d={`M${left} ${y(0)}${steps("b")}V${y(0)}`} fill="none" stroke="var(--series-4)" strokeWidth={2} />
                </g>
              </svg>
              {bins.map((bin, index) => (
                <Mark
                  key={index}
                  index={index}
                  count={bins.length}
                  content={{ label: bin.label, rows: [{ label: aLabel, value: formatAs(format, bin.a), color: "series-1" }, { label: bLabel, value: formatAs(format, bin.b), color: "series-4" }] }}
                  tips={tips}
                  className="absolute rounded-sm hover:bg-accent-soft"
                  style={{ left: left + index * step, width: step, top: TOP, bottom: BOTTOM }}
                />
              ))}
              {fitLabels(bins.map((_, index) => left + (index + 0.5) * step), bins.map((bin) => Math.min(width, bin.label.length * CHAR)), 0, width).map(({ index, at }) => (
                <span key={index} aria-hidden className="absolute bottom-0 w-max -translate-x-1/2 truncate" style={{ left: at, maxWidth: width }}>
                  {bins[index].label}
                </span>
              ))}
            </div>
          );
        }}
      </Plot>
    </div>
  );
}

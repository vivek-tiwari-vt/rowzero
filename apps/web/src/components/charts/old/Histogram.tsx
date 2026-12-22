"use client";

import { motion } from "motion/react";
import { useElementWidth } from "@/hooks/useElementWidth";
import { labelSides, type HistogramBin } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";
import { useHoverTip } from "./useHoverTip";

const GAP = 2;
const LINE_ROW = 16;
/** Width of one character of a micro figure, and the padding either side of a line label. */
const CHAR = 6.6;
const LABEL_PAD = 8;

export interface HistogramLine {
  value: number;
  label: string;
  token: string;
}

interface Props {
  bins: readonly HistogramBin[];
  /** Lines at their true value on the bins' own scale, for example P50 and P95. */
  lines?: readonly HistogramLine[];
  format: (value: number) => string;
  label: string;
  /** Names the figure counted, for the tooltip. */
  unit: string;
  token?: string;
  height?: number;
  live?: boolean;
  empty?: string | null;
}

/** Equal-width bins as bars flat at the baseline and rounded at the top, labelled reference lines, the two ends of the scale under it. */
export function Histogram({ bins, lines = [], format, label, unit, token = "cool-5", height = 96, live = false, empty }: Props) {
  const animate = useDrawIn(live);
  const { ref, state, bind } = useHoverTip();
  const measured = useElementWidth();
  const peak = Math.max(1, ...bins.map((bin) => bin.count));
  const lo = bins[0]?.lo ?? 0;
  const hi = bins[bins.length - 1]?.hi ?? 0;
  const width = bins.length > 0 ? (hi - lo) / bins.length : 0;
  const position = (value: number) => (width > 0 ? (value - lo) / width : bins.length / 2);
  const left = (value: number) => {
    const at = position(value);
    return `calc((100% - ${(bins.length - 1) * GAP}px) * ${at / bins.length} + ${Math.min(bins.length - 1, Math.floor(at)) * GAP}px)`;
  };
  const headroom = lines.length * LINE_ROW;
  const plot = measured.width;
  const sides = labelSides(
    lines.map((line) => (plot * position(line.value)) / Math.max(1, bins.length)),
    lines.map((line) => CHAR * line.label.length + LABEL_PAD),
    plot,
  );

  return (
    <ChartShell
      label={label}
      empty={empty}
      height={height + headroom}
      table={<A11yTable caption={label} head={["Range", unit]} rows={bins.map((bin) => [`${format(bin.lo)} to ${format(bin.hi)}`, bin.count])} />}
    >
      <div ref={ref} className="relative" style={{ paddingTop: headroom }}>
        <div ref={measured.ref} className="absolute inset-x-0 top-0" aria-hidden />
        <div className="flex items-end" style={{ height, gap: GAP }}>
          {bins.map((bin, index) => (
            <div key={index} className="flex h-full min-w-0 flex-1 items-end" {...bind({ title: `${format(bin.lo)} to ${format(bin.hi)}`, rows: [{ label: unit, value: String(bin.count), token }] }, index)}>
              {bin.count === 0 ? null : animate ? (
                <motion.span
                  className="w-full rounded-t-sm"
                  style={{ background: cssVar(token), originY: 1 }}
                  initial={{ height: 0 }}
                  animate={{ height: `${(bin.count / peak) * 100}%` }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                />
              ) : (
                <span className="w-full rounded-t-sm" style={{ background: cssVar(token), height: `${(bin.count / peak) * 100}%` }} />
              )}
            </div>
          ))}
        </div>
        {lines.map((line, index) => (
          <div
            key={line.label}
            aria-hidden
            className="pointer-events-none absolute border-l border-dashed"
            style={{ left: left(line.value), top: index * LINE_ROW, height: headroom + height - index * LINE_ROW, borderColor: cssVar(line.token) }}
          >
            <span className="num absolute whitespace-nowrap px-1 text-micro text-secondary" style={{ top: 0, [sides[index] === "right" ? "left" : "right"]: 0 }}>
              {line.label}
            </span>
          </div>
        ))}
        <div className="num mt-1 flex justify-between text-micro text-muted">
          <span>{format(lo)}</span>
          <span>{format(hi)}</span>
        </div>
        <ChartTooltip state={state} />
      </div>
    </ChartShell>
  );
}

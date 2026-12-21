"use client";

import { motion } from "motion/react";
import type { SeriesPoint } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";
import { useHoverTip } from "./useHoverTip";

const WIDTH = 100;
const PAD = 3;

interface Props {
  points: readonly SeriesPoint[];
  /** What a point's value is, for the tooltip row. */
  caption: string;
  format: (value: number) => string;
  label: string;
  token?: string;
  height?: number;
  live?: boolean;
  empty?: string;
}

/** A 2 px line with no axes. A null point leaves a gap and gets no hover mark. */
export function Sparkline({ points, caption, format, label, token = "accent-text", height = 24, live = false, empty = "Fills as rows are scored" }: Props) {
  const animate = useDrawIn(live);
  const { ref, state, bind } = useHoverTip();
  const known = points.flatMap((point) => (point.value === null ? [] : [point.value]));
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const x = (index: number) => (points.length === 1 ? WIDTH / 2 : (index / (points.length - 1)) * WIDTH);
  const y = (value: number) => (hi > lo ? PAD + (1 - (value - lo) / (hi - lo)) * (height - 2 * PAD) : height / 2);
  const path = points
    .map((point, index) => (point.value === null ? null : `${points[index - 1]?.value == null ? "M" : "L"} ${x(index).toFixed(2)} ${y(point.value).toFixed(2)}`))
    .filter((step) => step !== null)
    .join(" ");
  const stroke = { fill: "none", stroke: cssVar(token), strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round", vectorEffect: "non-scaling-stroke" } as const;
  const active = state?.key;
  const marked = typeof active === "number" ? points[active] : undefined;

  return (
    <ChartShell
      label={label}
      empty={known.length < 2 ? empty : null}
      height={height}
      table={<A11yTable caption={label} head={["Row", caption]} rows={points.map((point) => [point.label, point.value === null ? null : format(point.value)])} />}
    >
      <div ref={ref} className="relative" style={{ height }}>
        <svg viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          {animate ? <motion.path d={path} {...stroke} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, ease: "easeOut" }} /> : <path d={path} {...stroke} />}
        </svg>
        {marked && marked.value !== null && typeof active === "number" ? (
          <span className="absolute size-2 rounded-full" style={{ left: `${x(active)}%`, top: y(marked.value), transform: "translate(-50%, -50%)", background: cssVar(token) }} />
        ) : null}
        <div className="absolute inset-0 flex">
          {points.map((point, index) => (
            <div
              key={point.id}
              className="h-full flex-1"
              {...(point.value === null ? {} : bind({ title: point.label, rows: [{ label: caption, value: format(point.value) }] }, index))}
            />
          ))}
        </div>
        <ChartTooltip state={state} />
      </div>
    </ChartShell>
  );
}

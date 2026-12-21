"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import type { Segment } from "@/lib/chartData";
import { pct } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";
import { useHoverTip } from "./useHoverTip";

interface Props {
  segments: readonly Segment[];
  label: string;
  live?: boolean;
  /** One muted sentence in place of the bar. */
  empty?: string | null;
  className?: string;
}

const NOT_MEASURED = "not measured";

/** One bar of segments with a 2 px gap, and under it one wrapping row naming every segment: its colour, label and figure. A segment with no value reads "not measured" and has no mark. */
export function StackedBar({ segments, label, live = false, empty, className }: Props) {
  const animate = useDrawIn(live);
  const { ref, state, bind } = useHoverTip();
  const shown = segments.filter((segment) => (segment.value ?? 0) > 0);
  const total = shown.reduce((sum, segment) => sum + (segment.value ?? 0), 0);
  const bar = (
    <div className={cn("flex h-4 gap-0.5", shown.length === 0 && "rounded-sm bg-subtle")}>
      {shown.map((segment) => (
        <span
          key={segment.key}
          className="min-w-0 rounded-sm"
          style={{ flexGrow: segment.value ?? 0, flexBasis: 0, background: cssVar(segment.token) }}
          {...bind({ title: segment.label, rows: [{ label: "Value", value: segment.text ?? "", token: segment.token }, { label: "Share", value: pct((segment.value ?? 0) / total, 1) }] }, segment.key)}
        />
      ))}
    </div>
  );

  return (
    <ChartShell
      label={label}
      empty={empty}
      height={48}
      className={className}
      table={<A11yTable caption={label} head={["Segment", "Value"]} rows={segments.map((segment) => [segment.label, segment.text])} />}
    >
      <div ref={ref} className="relative flex flex-col gap-2">
        {animate && shown.length > 0 ? (
          <motion.div style={{ transformOrigin: "left" }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.3, ease: "easeOut" }}>
            {bar}
          </motion.div>
        ) : (
          bar
        )}
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {segments.map((segment) => (
            <li key={segment.key} className="flex min-w-0 items-center gap-2 text-dense">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(segment.token) }} />
              <span className="min-w-0 truncate text-secondary">{segment.label}</span>
              <span className={segment.text === null ? "text-muted" : "num text-primary"}>{segment.text ?? NOT_MEASURED}</span>
            </li>
          ))}
        </ul>
        <ChartTooltip state={state} />
      </div>
    </ChartShell>
  );
}

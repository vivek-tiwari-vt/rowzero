"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import type { BarRow } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";
import { useHoverTip } from "./useHoverTip";

const ROW = 28;
/** The bar track never collapses, so the chart also works in a table cell that sizes to its content. */
const TRACK_MIN = 64;
const NOT_MEASURED = "not measured";

interface Props {
  rows: readonly BarRow[];
  /** The value a full bar stands for; defaults to the largest value present. */
  max?: number;
  label: string;
  live?: boolean;
  empty?: string | null;
  className?: string;
}

/** Horizontal bars, at most 16 px thick, flat at the baseline and rounded at the data end, each with its figure written beside it. */
export function BarRows({ rows, max, label, live = false, empty, className }: Props) {
  const animate = useDrawIn(live);
  const { ref, state, bind } = useHoverTip();
  const top = max ?? Math.max(0, ...rows.flatMap((row) => (row.value === null ? [] : [row.value])));
  const labelWidth = Math.min(144, Math.ceil(6.2 * Math.max(1, ...rows.map((row) => row.label.length))) + 4);
  const said = (row: BarRow) => row.text ?? row.missing ?? NOT_MEASURED;
  const figureWidth = Math.ceil(7.2 * Math.max(1, ...rows.map((row) => said(row).length))) + 4;

  return (
    <ChartShell
      label={label}
      empty={empty}
      height={rows.length * ROW}
      className={className}
      table={<A11yTable caption={label} head={["Item", "Value"]} rows={rows.map((row) => [row.label, said(row)])} />}
    >
      <div ref={ref} className="relative flex flex-col">
        {rows.map((row) => {
          const share = row.value === null || top <= 0 ? 0 : Math.min(1, Math.max(0, row.value / top));
          const tip = row.tip ?? { title: row.label, rows: [{ label: "Value", value: said(row), token: row.token }] };
          return (
            <div key={row.key} className="flex items-center gap-2 rounded-sm px-1 hover:bg-subtle" style={{ height: ROW }} {...bind(tip, row.key)}>
              <span className="shrink-0 truncate text-dense text-secondary" style={{ width: labelWidth }}>
                {row.label}
              </span>
              <span className="flex h-4 flex-1 items-center" style={{ minWidth: TRACK_MIN }}>
                {row.value === null ? null : animate ? (
                  <motion.span
                    className="h-full rounded-r-sm"
                    style={{ background: cssVar(row.token), minWidth: share > 0 ? 2 : 0 }}
                    initial={{ width: 0 }}
                    animate={{ width: `${share * 100}%` }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                  />
                ) : (
                  <span className="h-full rounded-r-sm" style={{ background: cssVar(row.token), width: `${share * 100}%`, minWidth: share > 0 ? 2 : 0 }} />
                )}
              </span>
              <span className={cn("shrink-0 text-right text-dense", row.text === null ? "text-muted" : "num text-primary")} style={{ width: figureWidth }}>
                {said(row)}
              </span>
            </div>
          );
        })}
        <ChartTooltip state={state} />
      </div>
    </ChartShell>
  );
}

"use client";

import type { ChartBase, Datum } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

interface Props extends ChartBase {
  rows: readonly Datum[];
  /** The value a full bar stands for; the largest value when left out. */
  max?: number;
}

/** Ranked bars in the order given: name, thin track, figure. */
export function BarRows({ rows, max, format, height, onPick }: Props) {
  const values = rows.flatMap((row) => (row.value === null ? [] : [row.value]));
  const x = linear([Math.min(0, ...values), Math.max(0, max ?? Math.max(0, ...values))], [0, 100]);
  const zero = Math.min(100, x(0));
  const labelWidth = Math.ceil(7 * Math.max(0, ...rows.map((row) => row.label.length)));
  const figureWidth = Math.ceil(7.5 * Math.max(1, ...rows.map((row) => formatAs(format, row.value).length)));
  const rowHeight = height ? Math.min(48, Math.max(32, Math.floor(height / Math.max(1, rows.length)))) : 32;

  return (
    <Plot>
      {(_, tips) => (
        // Pulled out by the rows' own padding, so their text lines up with the card's edges.
        <div className="-mx-1 flex flex-col">
          {rows.map((row, index) => {
          const figure = formatAs(format, row.value);
          const end = row.value === null ? zero : Math.min(100, Math.max(0, x(row.value)));
          return (
            <Mark
              key={row.id}
              index={index}
              count={rows.length}
              content={{ label: row.label, rows: [{ value: figure, color: row.color ?? "series-1" }, ...(row.note ? [{ value: row.note }] : [])] }}
              tips={tips}
              onPick={onPick && (() => onPick(row.id))}
              className="flex items-center gap-3 rounded-sm px-1 py-1 text-left text-dense hover:bg-subtle"
              style={{ minHeight: rowHeight }}
            >
              <span className="line-clamp-2 shrink-0 break-words text-secondary" style={{ width: `min(40%, ${labelWidth}px)` }}>
                {row.label}
              </span>
              <span className="relative h-2 min-w-0 flex-1 rounded-sm bg-subtle">
                {values.some((value) => value < 0) ? <span className="absolute -inset-y-1 border-l border-strong" style={{ left: `${zero}%` }} /> : null}
                {row.value === null ? null : (
                  <span className="draw-x absolute inset-0">
                    <span
                      className={cn("move absolute inset-y-0", row.value < 0 ? "rounded-l-sm" : "rounded-r-sm")}
                      style={{ left: `${Math.min(zero, end)}%`, width: `${Math.abs(end - zero)}%`, minWidth: row.value === 0 ? 0 : 2, background: cssVar(row.color ?? "series-1") }}
                    />
                  </span>
                )}
              </span>
              <span className={cn("shrink-0 text-right", row.value === null ? "text-muted" : "font-medium text-primary")} style={{ width: figureWidth }}>
                {figure}
              </span>
            </Mark>
          );
          })}
        </div>
      )}
    </Plot>
  );
}

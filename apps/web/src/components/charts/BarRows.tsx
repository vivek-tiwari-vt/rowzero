"use client";

import { motion } from "motion/react";
import { CHAR, tintOf, type ChartBase, type Datum } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { drawAt, REORDER } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

interface Props extends ChartBase {
  rows: readonly Datum[];
  /** The whole the bars are shares of, which gives them a track. Without it the longest bar fills the row. */
  max?: number;
  /** The row the title talks about, drawn in full colour; the largest when left out. Rows with a colour keep it. */
  lead?: string;
  /** When given, the other rows are dimmed. */
  chosen?: ReadonlySet<string>;
  /** The rows share all of `height`, bars and gaps alike, so a few bars do not leave half a card empty. */
  fills?: boolean;
}

/** Ranked bars in the order given: name, bar, figure. */
export function BarRows({ rows, max, lead, chosen, fills, format, height, onPick }: Props) {
  const values = rows.flatMap((row) => (row.value === null ? [] : [row.value]));
  const domain = [Math.min(0, ...values), Math.max(0, max ?? Math.max(0, ...values))] as const;
  const x = linear(domain, [0, 100]);
  // With nothing but zeros the scale has no width: line and bars stand at the start, not mid-row.
  const at = (value: number) => (domain[0] === domain[1] ? 0 : Math.min(100, Math.max(0, x(value))));
  const zero = at(0);
  const largest = Math.max(...values);
  const leader = lead ?? rows.find((row) => row.value === largest)?.id;
  const labelWidth = Math.ceil(CHAR.dense * Math.max(0, ...rows.map((row) => row.label.length)));
  const figureWidth = Math.ceil((CHAR.dense + 1) * Math.max(1, ...rows.map((row) => (row.figure ?? formatAs(format, row.value)).length)));
  const share = height ? Math.floor(height / Math.max(1, rows.length)) : 32;
  const rowHeight = height ? Math.max(32, fills ? share : Math.min(48, share)) : 32;

  const order = rows.map((row) => row.id).join();

  return (
    <Plot>
      {(_, tips) => (
        // Pulled out by the rows' own padding, so their text lines up with the card's edges.
        <div className="-mx-1 flex flex-col">
          {rows.map((row, index) => {
            const figure = row.figure ?? formatAs(format, row.value);
            const end = row.value === null ? zero : at(row.value);
            const fill = row.color ? cssVar(row.color) : chosen || row.id === leader ? cssVar("series-1") : tintOf("series-1", 45);
            return (
              <motion.div key={row.id} layout="position" layoutDependency={order} transition={REORDER}>
                <Mark
                  index={index}
                  count={rows.length}
                  content={{ label: row.label, rows: [{ value: figure, color: row.color ?? "series-1" }, ...(row.note ? [{ value: row.note, isNote: true }] : []), ...(chosen?.has(row.id) ? [{ value: "Chosen", isNote: true }] : [])] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(row.id))}
                  className="flex w-full items-center gap-3 rounded-sm px-1 py-1 text-left text-dense hover:bg-subtle"
                  style={{ minHeight: rowHeight }}
                >
                  <span className="line-clamp-2 shrink-0 break-words text-secondary" style={{ width: `min(40%, ${labelWidth}px)` }}>
                    {row.label}
                  </span>
                  <span className={cn("relative h-3 min-w-0 flex-1 rounded-sm", max !== undefined && "bg-subtle")}>
                    {max === undefined || values.some((value) => value < 0) ? <span className="absolute -inset-y-1 border-l border-strong" style={{ left: `${zero}%` }} /> : null}
                    {row.value === null ? null : (
                      <span
                        className={cn("move grow-x absolute inset-y-0", row.value < 0 ? "rounded-l-sm" : "rounded-r-sm", chosen && !chosen.has(row.id) && "opacity-30")}
                        style={{ left: `${Math.min(zero, end)}%`, width: `${Math.abs(end - zero)}%`, minWidth: row.value === 0 ? 0 : 2, background: fill, transformOrigin: row.value < 0 ? "right" : "left", ...drawAt(index, rows.length) }}
                      />
                    )}
                  </span>
                  <span className={cn("shrink-0 text-right", row.value === null ? "text-muted" : "font-medium text-primary")} style={{ width: figureWidth }}>
                    {figure}
                  </span>
                </Mark>
              </motion.div>
            );
          })}
        </div>
      )}
    </Plot>
  );
}

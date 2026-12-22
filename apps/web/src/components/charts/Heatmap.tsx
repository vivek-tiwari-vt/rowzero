"use client";

import { useState } from "react";
import type { ChartBase, HeatRow } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { drawWave, EACH_MAX } from "@/lib/motion";
import { cssVar, rampInk, rampStep, rampToken, type Ramp } from "@/lib/palette";
import { clampCenter, fitLabels } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const STEPS = [1, 2, 3, 4, 5, 6, 7] as const;
const CHAR = 7;

interface Props extends Omit<ChartBase, "onPick"> {
  columns: readonly string[];
  rows: readonly HeatRow[];
  ramp: Ramp;
  showValues?: boolean;
  /** The column that stays lit; the others dim. */
  chosenColumn?: number;
  onPick?: (row: number, column: number) => void;
}

/** Rows by columns in seven steps of one ramp. An unmeasured cell is an empty outline, never the lowest colour. */
export function Heatmap({ columns, rows, ramp, showValues = true, format, height, chosenColumn, onPick }: Props) {
  const [over, setOver] = useState<{ row: number; column: number } | null>(null);
  const values = rows.flatMap((row) => row.cells.flatMap((cell) => (cell.value === null ? [] : [cell.value])));
  const domain = values.length ? ([values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))] as const) : ([0, 0] as const);
  const figureWidth = CHAR * Math.max(1, ...values.map((value) => formatAs(format, value).length)) + 4;

  const each = rows.length * columns.length <= EACH_MAX;
  /** The wave leans: mostly left to right, a little downwards. */
  const wave = (r: number, c: number) => drawWave(0.8 * (c / Math.max(1, columns.length - 1)) + 0.2 * (r / Math.max(1, rows.length - 1)));

  return (
    <Plot>
      {(width, tips) => {
        const named = 16 + CHAR * Math.max(0, ...rows.map((row) => row.label.length));
        const labelWidth = Math.min(Math.ceil(width * 0.3), named);
        const room = (width - labelWidth) / Math.max(1, columns.length);
        const gap = 2;
        const cellWidth = room - gap;
        const wide = width ? room >= 40 : columns.length <= 8;
        // Square where there is room, between 20 and 32 px; a given height is shared by the rows.
        // Cells stretch to their row, which a wrapped name makes taller, so the gaps stay 2 px.
        const size = height ? { minHeight: Math.round(Math.min(56, Math.max(20, height / Math.max(1, rows.length)))) } : { aspectRatio: "1", minHeight: 20, maxHeight: 32 };
        const template = { gridTemplateColumns: `min(30%, ${named}px) repeat(${columns.length}, minmax(0, 1fr))`, columnGap: gap };
        const centers = columns.map((_, index) => labelWidth + (index + 0.5) * room);
        const widths = columns.map((name) => name.length * CHAR);
        const printed = new Map(fitLabels(centers, widths, 0, width, 4).map(({ index, at }) => [index, at]));
        return (
          <div className="flex flex-col gap-3" onPointerLeave={() => setOver(null)}>
            <div className={cn("flex flex-col", !each && "draw-x")} style={{ rowGap: 2 }}>
              {rows.map((row, r) => (
                    <div key={row.id} className="grid" style={template}>
                      <span className={cn("line-clamp-2 self-center text-balance break-words pr-2 text-right text-micro", over?.row === r ? "font-medium text-primary" : "text-muted")}>{row.label}</span>
                      {columns.map((column, c) => {
                        const cell = row.cells[c] ?? { value: null };
                        const step = rampStep(cell.value, domain);
                        const figure = formatAs(format, cell.value);
                        const dim = over !== null ? over.row !== r && over.column !== c : chosenColumn !== undefined && chosenColumn >= 0 && chosenColumn !== c;
                        return (
                          <div key={c} className="flex" onPointerEnter={() => setOver({ row: r, column: c })} onFocus={() => setOver({ row: r, column: c })} onBlur={() => setOver(null)}>
                            <Mark
                              index={r * columns.length + c}
                              count={rows.length * columns.length}
                              columns={columns.length}
                              content={{ label: `${row.label}, ${column}`, rows: [{ value: figure }, ...(cell.note ? [{ value: cell.note, isNote: true }] : [])] }}
                              tips={tips}
                              onPick={onPick && (() => onPick(r, c))}
                              className={cn(each && "draw-pop cell", "press flex w-full self-stretch items-center justify-center overflow-hidden whitespace-nowrap leading-none", cell.value === null && "border border-dashed border-strong")}
                              // A dimmed cell is a tint of its colour with ordinary ink, so its figure still reads.
                              style={{ ...size, borderRadius: 3, fontSize: 12, background: cell.value === null ? undefined : dim ? `color-mix(in oklab, ${cssVar(rampToken(ramp, step))} 30%, var(--bg-panel))` : cssVar(rampToken(ramp, step)), color: cssVar(dim ? "text-primary" : rampInk(step)), ...(each && wave(r, c)) }}
                            >
                              {showValues && cell.value !== null && cellWidth >= figureWidth ? figure : null}
                            </Mark>
                          </div>
                        );
                      })}
                    </div>
                  ))}
              {/* Names wrap under wide columns; narrow ones are hours or days, where every few is enough. */}
              {wide ? (
                <div aria-hidden className="grid items-start text-center text-micro text-muted" style={template}>
                  <span />
                  {columns.map((column, c) => (
                    <span key={c} className={cn("-mx-0.5 line-clamp-3 hyphens-auto break-words", over?.column === c && "font-medium text-primary")}>
                      {column}
                    </span>
                  ))}
                </div>
              ) : (
                <div aria-hidden className="relative h-4 text-micro text-muted">
                  {columns.map((column, c) =>
                    width && (printed.has(c) || over?.column === c) ? (
                      <span key={c} className={cn("absolute top-0 -translate-x-1/2 whitespace-nowrap", over?.column === c && "z-10 bg-panel px-1 font-medium text-primary")} style={{ left: printed.get(c) ?? clampCenter(centers[c], widths[c], 0, width) }}>
                        {column}
                      </span>
                    ) : null,
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 text-micro text-muted">
              <span>{values.length ? `Low ${formatAs(format, domain[0])}` : "Low"}</span>
              <span aria-hidden className="flex gap-0.5">
                {STEPS.map((step) => (
                  <span key={step} className="h-2 w-4 rounded-sm" style={{ background: cssVar(rampToken(ramp, step)) }} />
                ))}
              </span>
              <span>{values.length ? `High ${formatAs(format, domain[1])}` : "High"}</span>
            </div>
          </div>
        );
      }}
    </Plot>
  );
}

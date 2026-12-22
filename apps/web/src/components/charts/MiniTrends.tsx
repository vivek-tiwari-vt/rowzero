"use client";

import { useState } from "react";
import { CHAR, edgeOf, type ChartBase, type ColorKey } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { linePath, runs } from "@/lib/paths";
import { linear, nearestIndex } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";


interface Props extends ChartBase {
  /** When each value was, oldest first. */
  labels: readonly string[];
  rows: readonly { id: string; label: string; values: readonly (number | null)[]; color: ColorKey; last: number | null }[];
}

/** One small line per thing, all on the same scale, so their heights can be compared. */
export function MiniTrends({ labels, rows, format, height, onPick }: Props) {
  const [over, setOver] = useState<{ id: string; index: number } | null>(null);
  const known = rows.flatMap((row) => row.values.filter((value): value is number => value !== null));
  const low = known.reduce((a, b) => Math.min(a, b), 0);
  const high = known.reduce((a, b) => Math.max(a, b), 0);
  const rowHeight = height ? Math.min(64, Math.max(40, Math.floor(height / Math.max(1, rows.length)))) : 40;
  const plotHeight = rowHeight - 12;
  const y = linear([low, high], [plotHeight - 4, 4]);
  const longest = Math.max(0, ...rows.map((row) => row.label.length));
  const figureWidth = CHAR.dense * Math.max(1, ...rows.map((row) => formatAs(format, row.last).length)) + 4;

  return (
    <Plot>
      {(width, tips) => {
        const labelWidth = Math.min(Math.ceil(width * 0.35), CHAR.dense * longest);
        // The name column is sized by CSS, so it is right before anything is measured.
        // Two 12 px gaps.
        const spark = Math.max(0, width - labelWidth - figureWidth - 24);
        const marks = rows.map((row, index) => {
          const x = linear([0, Math.max(1, row.values.length - 1)], [4, spark - 4]);
          const points = row.values.map((value, i) => (value === null ? null : { x: x(i), y: y(value) }));
          const end = points.findLast((point) => point !== null);
          const at = over?.id === row.id ? over.index : null;
          return (
            <Mark
              key={row.id}
              index={index}
              count={rows.length}
              content={{ label: row.label, rows: [{ label: at === null ? "Latest" : labels[at], value: formatAs(format, at === null ? row.last : (row.values[at] ?? null)), color: row.color }] }}
              tips={tips}
              onPick={onPick && (() => onPick(row.id))}
              className="flex items-center gap-3 rounded-sm border-b px-1 text-left text-dense last:border-b-0 hover:bg-subtle"
              style={{ minHeight: rowHeight }}
            >
              <span className="line-clamp-2 shrink-0 break-words text-secondary" style={{ width: `min(35%, ${CHAR.dense * longest}px)` }}>
                {row.label}
              </span>
              <span
                className="min-w-0 flex-1"
                onPointerMove={(event) => setOver({ id: row.id, index: nearestIndex(event.clientX - event.currentTarget.getBoundingClientRect().left, 4, spark - 4, row.values.length) })}
                onPointerLeave={(event) => event.pointerType !== "touch" && setOver(null)}
              >
              <svg width={spark} height={plotHeight} aria-hidden className="draw-x block">
                {spark ? (
                  <>
                    <path d={linePath(points)} fill="none" stroke={edgeOf(row.color)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                    {/* A lone measured point has no line to show it. */}
                    {(row.values.length <= 12 ? runs(points).flat() : runs(points).flatMap((run) => (run.length > 1 ? [] : run))).map((point) =>
                      point === end ? null : <circle key={point.x} cx={point.x} cy={point.y} r={2} fill={edgeOf(row.color)} />,
                    )}
                    {end ? <circle cx={end.x} cy={end.y} r={3} fill={edgeOf(row.color)} /> : null}
                  </>
                ) : null}
              </svg>
              </span>
              <span className="shrink-0 text-right font-medium" style={{ width: figureWidth }}>
                {formatAs(format, row.last)}
              </span>
            </Mark>
          );
        });
        return <div className="-mx-1 flex flex-col">{marks}</div>;
      }}
    </Plot>
  );
}

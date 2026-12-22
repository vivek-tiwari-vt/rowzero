"use client";

import type { ColorKey } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { drawAt } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

export interface SplitRow {
  id: string;
  label: string;
  parts: readonly { label: string; value: number; color: ColorKey }[];
}

/** Whole rows cut into named parts, all on one scale: before and after, or where the rows came from. */
export function SplitBar({ rows }: { rows: readonly SplitRow[] }) {
  const total = (row: SplitRow) => row.parts.reduce((sum, part) => sum + part.value, 0);
  const most = Math.max(1, ...rows.map(total));
  return (
    <Plot>
      {(_, tips) => (
        <div className="num flex flex-col gap-3">
          {rows.map((row) => (
            <div key={row.id} className="flex flex-col gap-1">
              <p className="flex justify-between gap-4 text-dense">
                <span className="min-w-0 break-words text-secondary">{row.label}</span>
                <span className="font-medium">{formatAs("count", total(row))}</span>
              </p>
              <div className="flex gap-0.5" style={{ width: `${(total(row) / most) * 100}%`, height: 24 }}>
                {row.parts.map((part, index) =>
                  part.value ? (
                    <Mark
                      key={part.label}
                      index={index}
                      count={row.parts.length}
                      content={{ label: `${row.label}, ${part.label.toLowerCase()}`, rows: [{ value: formatAs("count", part.value), color: part.color }] }}
                      tips={tips}
                      tipId={`${row.id} ${part.label}`}
                      className="move grow-x h-full min-w-1 rounded-sm"
                      style={{ flexGrow: part.value, flexBasis: 0, background: cssVar(part.color), transformOrigin: "left", ...drawAt(index, row.parts.length) }}
                    />
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Plot>
  );
}

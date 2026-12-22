"use client";

import type { SquaresData } from "@/lib/charts";
import { drawWave } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** A share as so many squares of 100, filled from the bottom left. */
export function Squares({ data }: { data: SquaresData }) {
  const filled = Math.min(100, Math.max(0, Math.round(data.filled) || 0));
  const rows = [
    { label: data.filledLabel, value: String(filled), color: data.color },
    { label: data.emptyLabel, value: String(100 - filled) },
  ];

  return (
    <Plot>
      {(_, tips) => (
        <Mark index={0} count={1} content={{ label: `${filled} in 100`, rows }} tips={tips} className="flex flex-wrap items-center gap-3 rounded-sm">
          <span aria-hidden className="grid shrink-0 gap-0.5" style={{ width: 158, gridTemplateColumns: "repeat(10, 14px)", gridAutoRows: 14 }}>
            {Array.from({ length: 100 }, (_, index) => (
              <span
                key={index}
                className="draw-pop cell rounded-sm"
                style={{ gridColumn: (index % 10) + 1, gridRow: 10 - Math.floor(index / 10), background: index < filled ? cssVar(data.color) : "var(--bg-subtle)", ...drawWave(index / 99) }}
              />
            ))}
          </span>
          {/* Beside the squares where "91 in 100" fits on one line, else under them. */}
          <span className="flex min-w-0 flex-col" style={{ flex: "1 1 112px" }}>
            <span className="text-figure font-medium">{filled} in 100</span>
            <span className="break-words text-dense text-secondary">{data.filledLabel}</span>
            <span className="break-words pt-2 text-dense text-muted">
              {100 - filled} {data.emptyLabel}
            </span>
          </span>
        </Mark>
      )}
    </Plot>
  );
}

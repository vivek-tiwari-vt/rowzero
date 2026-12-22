"use client";

import { edgeOf, tintOf } from "@/lib/charts";
import { usd } from "@/lib/format";
import { drawAt } from "@/lib/motion";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

export interface SpanRow {
  id: string;
  label: string;
  low: number;
  high: number;
}

/** Money spans from low to high, all on one scale from nothing: the parts of a cost, which have no likely value. */
export function SpanRows({ rows }: { rows: readonly SpanRow[] }) {
  const x = linear([0, Math.max(0.01, ...rows.map((row) => row.high))], [0, 100]);
  return (
    <Plot>
      {(_, tips) => (
        <div className="num -mx-1 flex flex-col">
          {rows.map((row, index) => {
            const span = row.low === row.high ? usd(row.high, 2) : `${usd(row.low, 2)} to ${usd(row.high, 2)}`;
            return (
              <Mark
                key={row.id}
                index={index}
                count={rows.length}
                content={{ label: row.label, rows: [{ label: "Low", value: usd(row.low, 2) }, { label: "High", value: usd(row.high, 2), color: "series-1" }] }}
                tips={tips}
                className="flex w-full flex-col gap-1 rounded-sm px-1 py-1 text-left text-dense hover:bg-subtle"
              >
                <span className="flex flex-wrap justify-between gap-x-4">
                  <span className="text-secondary">{row.label}</span>
                  <span className="font-medium">{span}</span>
                </span>
                <span className="relative block h-3 border-l border-strong">
                  <span
                    className="move grow-x absolute inset-y-0 rounded-sm border-2"
                    style={{ left: `min(${x(row.low)}%, calc(100% - 4px))`, width: `${x(row.high) - x(row.low)}%`, minWidth: 4, background: tintOf("series-1", 24), borderColor: edgeOf("series-1"), transformOrigin: "left", ...drawAt(index, rows.length) }}
                  />
                </span>
              </Mark>
            );
          })}
        </div>
      )}
    </Plot>
  );
}

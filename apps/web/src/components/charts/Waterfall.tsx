"use client";

import { CHAR, type ChartBase, type WaterfallStep } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { waterfall, waterfallFigures } from "@/lib/layout/waterfall";
import { drawAt } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const COLOR = { add: "series-5", take: "series-4", total: "series-1" } as const;

/** Money steps, top to bottom: each starts where the one above ended, and a hairline joins them. */
export function Waterfall({ steps, format, height, onPick }: ChartBase & { steps: readonly WaterfallStep[] }) {
  const { bars, domain } = waterfall(steps);
  const x = linear(domain, [0, 100]);
  const at = (value: number) => (domain[0] === domain[1] ? 0 : x(value));
  const figures = waterfallFigures(bars, format);
  const labelWidth = Math.ceil(CHAR.dense * Math.max(0, ...steps.map((step) => step.label.length)));
  const figureWidth = Math.ceil((CHAR.dense + 1) * Math.max(1, ...figures.map((figure) => figure.length)));
  const rowHeight = height ? Math.min(56, Math.max(32, Math.floor(height / Math.max(1, steps.length)))) : 32;

  return (
    <Plot>
      {(_, tips) => (
        <div className="-mx-1 flex flex-col">
          {bars.map(({ step, from, to }, index) => (
            <Mark
              key={step.id}
              index={index}
              count={bars.length}
              content={{ label: step.label, rows: [{ label: step.kind === "add" ? "Gain" : step.kind === "take" ? "Cost" : "Total", value: figures[index], color: COLOR[step.kind] }, ...(step.note ? [{ value: step.note, isNote: true }] : [])] }}
              tips={tips}
              onPick={onPick && (() => onPick(step.id))}
              className={cn("flex items-stretch gap-3 rounded-sm px-1 text-left text-dense hover:bg-subtle", step.kind === "total" && "font-medium")}
              style={{ minHeight: rowHeight }}
            >
              <span className={cn("line-clamp-2 shrink-0 self-center break-words", step.kind === "total" ? "text-primary" : "text-secondary")} style={{ width: `min(40%, ${labelWidth}px)` }}>
                {step.label}
              </span>
              <span className="relative min-w-0 flex-1">
                <span
                  className="move grow-x absolute rounded-sm"
                  style={{ left: `${at(Math.min(from, to))}%`, width: `${Math.abs(at(to) - at(from))}%`, minWidth: 2, top: "calc(50% - 6px)", height: 12, background: cssVar(COLOR[step.kind]), transformOrigin: to < from ? "right" : "left", ...drawAt(index, bars.length) }}
                />
                {/* The join is drawn in two halves, each tied to its own row: rows of wrapped names are taller. */}
                {index > 0 ? <span className="move draw-pop absolute border-l border-muted" style={{ left: `${at(bars[index - 1].to)}%`, top: 0, height: "calc(50% - 6px)", ...drawAt(index, bars.length) }} /> : null}
                {index < bars.length - 1 ? <span className="move draw-pop absolute bottom-0 border-l border-muted" style={{ left: `${at(to)}%`, top: "calc(50% + 6px)", ...drawAt(index + 1, bars.length) }} /> : null}
              </span>
              <span className="shrink-0 self-center text-right font-medium" style={{ width: figureWidth }}>
                {figures[index]}
              </span>
            </Mark>
          ))}
        </div>
      )}
    </Plot>
  );
}

"use client";

import type { StepBar } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { stepTime, timeline } from "@/lib/layout/timeline";
import { drawAt } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** One row per step, drawn where it really started and for as long as it really took. */
export function StepTimeline({ steps, totalMs, onPick, hideSlowest }: { steps: readonly StepBar[]; totalMs: number; onPick?: (id: string) => void; /** For a card whose title already says it. */ hideSlowest?: boolean }) {
  const { bars, slowest } = timeline(steps, totalMs);

  return (
    <Plot>
      {(_, tips) => (
        <div className="-mx-1 flex flex-col">
          {bars.map(({ step, left, width }, index) => {
            const time = stepTime(step.durationMs, totalMs);
            const color = step.failed ? "status-critical" : step.color;
            return (
              <Mark
                key={step.id}
                index={index}
                count={bars.length}
                content={{
                  label: step.label,
                  rows: [{ label: "Took", value: time, color }, { label: "Started at", value: stepTime(step.startMs, totalMs) }, ...(step.failed ? [{ value: `Failed: ${step.failed}`, isNote: true }] : []), ...(step.note ? [{ value: step.note, isNote: true }] : [])],
                }}
                tips={tips}
                onPick={onPick && (() => onPick(step.id))}
                className="flex min-h-row items-center gap-3 rounded-sm px-1 py-1 text-left text-dense hover:bg-subtle"
              >
                <span className="flex min-w-0 shrink-0 flex-col break-words" style={{ width: "34%", paddingLeft: Math.min(4, step.depth) * 12 }}>
                  <span className="line-clamp-2 text-secondary">{step.label}</span>
                  {step.failed ? <span className="text-micro text-critical">Failed</span> : null}
                </span>
                <span className="relative h-2 min-w-0 flex-1">
                  <span className="move grow-x absolute inset-y-0 rounded-sm" style={{ left: `min(${left}%, calc(100% - 2px))`, width: `${width}%`, minWidth: 2, background: cssVar(color), transformOrigin: "left", ...drawAt(index, bars.length) }} />
                </span>
                <span className={cn("shrink-0 whitespace-nowrap text-right", step.id === slowest?.id ? "font-medium text-primary" : "text-muted")} style={{ width: 80 }}>
                  {time}
                </span>
              </Mark>
            );
          })}
          {slowest && !hideSlowest ? (
            <p className="px-1 pt-2 text-dense text-secondary">
              The slowest step was {slowest.label}: {stepTime(slowest.durationMs, totalMs)} of {stepTime(totalMs, totalMs)}.
            </p>
          ) : null}
        </div>
      )}
    </Plot>
  );
}

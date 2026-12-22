"use client";

import { useId } from "react";
import { CHART_HEIGHT, RING, type ChartBase, type Datum } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import { ringArcs } from "@/lib/paths";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const COLORS = ["series-1", "series-2", "series-3"] as const;

interface Props extends ChartBase {
  /** A share of a whole: at most three parts are drawn. */
  parts: readonly Datum[];
  centre: string;
  centreLabel: string;
}

export function Ring({ parts, centre, centreLabel, format, height = CHART_HEIGHT.low, onPick }: Props) {
  const shown = parts.slice(0, 3);
  const size = Math.min(height, RING.max);
  const radius = (size - RING.thick) / 2;
  const circumference = 2 * Math.PI * radius;
  const color = (index: number) => shown[index].color ?? COLORS[index];
  const id = useId();
  const maskId = useId();
  const arcs = ringArcs(shown.map((part) => part.value), circumference, RING.thick, 2);
  const circle = { cx: size / 2, cy: size / 2, r: radius, fill: "none" };

  return (
    <Plot>
      {(_, tips) => (
        <div className="flex flex-wrap items-center gap-6">
          <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg width={size} height={size} aria-hidden className="-rotate-90">
              <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--bg-subtle)" strokeWidth={RING.thick} />
              {/* Drawn round: one stroke from nothing to full uncovers the arcs, one after the other. */}
              <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={size} height={size}>
                <circle {...circle} className="draw-round" stroke="white" strokeWidth={RING.thick + 2} pathLength={1} strokeDasharray="1 0" />
              </mask>
              <g mask={`url(#${maskId})`}>
                {arcs.map((arc) => (
                  <circle
                    key={shown[arc.index].id}
                    {...circle}
                    data-ink
                    data-on={(tips.at?.id === `${id}${shown[arc.index].id}` && !tips.at.isLeaving) || undefined}
                    className="move"
                    stroke={cssVar(color(arc.index))}
                    strokeWidth={RING.thick}
                    strokeLinecap="round"
                    strokeDasharray={`${arc.length} ${circumference}`}
                    strokeDashoffset={-arc.start}
                  />
                ))}
              </g>
              {/* A wider unseen arc over each, so the mark itself can be pointed at and opened. Rows are the keyboard way. */}
              {arcs.map((arc) => {
                const part = shown[arc.index];
                const { onPointerMove, onPointerLeave } = tips.bind(`${id}${part.id}`);
                return (
                  <circle
                    key={part.id}
                    {...circle}
                    stroke="transparent"
                    strokeLinecap="round"
                    strokeWidth={RING.thick * 2}
                    strokeDasharray={`${arc.length} ${circumference}`}
                    strokeDashoffset={-arc.start}
                    pointerEvents="stroke"
                    className={onPick && "cursor-pointer"}
                    onPointerMove={onPointerMove}
                    onPointerLeave={onPointerLeave}
                    onClick={onPick && (() => onPick(part.id))}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
              <span className="text-figure font-medium">{centre}</span>
              <span className="text-dense text-muted">{centreLabel}</span>
            </div>
          </div>
          <div className="flex min-w-0 flex-col" style={{ minWidth: 160 }}>
            {shown.map((part, index) => (
              <Mark
                key={part.id}
                index={index}
                count={shown.length}
                content={{ label: part.label, rows: [{ value: formatAs(format, part.value), color: color(index) }, ...(part.note ? [{ value: part.note, isNote: true }] : [])] }}
                tips={tips}
                tipId={`${id}${part.id}`}
                onPick={onPick && (() => onPick(part.id))}
                className="flex min-h-control items-center gap-2 rounded-sm px-1 text-left text-dense hover:bg-subtle"
              >
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(color(index)) }} />
                <span className="min-w-0 break-words text-secondary">{part.label}</span>
                <span className="ml-auto pl-4 font-medium">{formatAs(format, part.value)}</span>
              </Mark>
            ))}
          </div>
        </div>
      )}
    </Plot>
  );
}

"use client";

import type { LegendItem, MapDot } from "@/lib/charts";
import { spread } from "@/lib/layout/spread";
import { cssVar } from "@/lib/palette";
import { clampCenter, linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const MOST = 300;
const PAD = 12;
const CHAR = 7;

interface Props {
  dots: readonly MapDot[];
  /** Names the groups by colour, at the middle of each. */
  legend?: readonly LegendItem[];
  height?: number;
  onPick?: (id: string) => void;
}

const middle = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Like things near each other. There are no axes: only closeness means anything. Hollow dots are made up. */
export function DotMap({ dots, legend = [], height = 260, onPick }: Props) {
  // shortcut: the first 300 are drawn; sample them on the server if a map ever gets more.
  const shown = dots.slice(0, MOST);
  const xs = shown.map((dot) => dot.x);
  const ys = shown.map((dot) => dot.y);

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width) return null;
        const x = linear([Math.min(...xs), Math.max(...xs)], [PAD, width - PAD]);
        const y = linear([Math.min(...ys), Math.max(...ys)], [height - PAD, PAD]);
        const groups = legend.flatMap((item) => {
          const own = shown.filter((dot) => dot.color === item.color);
          return own.length ? [{ label: item.label, x: x(middle(own.map((dot) => dot.x))), y: y(middle(own.map((dot) => dot.y))) }] : [];
        });
        const nameY = spread(groups.map((group) => group.y), 20, PAD, height - PAD);
        return (
          <div className="relative text-dense" style={{ height }}>
            <div className="draw-x absolute inset-0">
              {shown.map((dot, index) => (
                <Mark
                  key={dot.id}
                  index={index}
                  count={shown.length}
                  content={{ label: dot.label, rows: [{ value: dot.hollow ? "Made up" : "Real", color: dot.color }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(dot.id))}
                  className="hit-dot move absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: x(dot.x), top: y(dot.y), width: 8, height: 8, ...(dot.hollow ? { border: `1.5px solid ${cssVar(dot.color)}` } : { background: cssVar(dot.color) }) }}
                />
              ))}
            </div>
            {groups.map((group, index) => (
              <span
                key={group.label}
                aria-hidden
                className="pointer-events-none absolute w-max -translate-x-1/2 -translate-y-1/2 truncate rounded-sm bg-elevated px-1 font-medium shadow-float"
                style={{ left: clampCenter(group.x, Math.min(group.label.length * CHAR + 8, width), 0, width), top: nameY[index], maxWidth: width }}
              >
                {group.label}
              </span>
            ))}
          </div>
        );
      }}
    </Plot>
  );
}

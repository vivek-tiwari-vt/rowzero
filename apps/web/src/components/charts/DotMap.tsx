"use client";

import { CHART_HEIGHT, CHAR, type LegendItem, type MapDot } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { namePlace, spread } from "@/lib/layout/spread";
import { drawWave, EACH_MAX } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const MOST = 300;
const PAD = 12;

interface Props {
  dots: readonly MapDot[];
  /** Names the groups by colour: at the middle of a large group, beside a small one. */
  legend?: readonly LegendItem[];
  height?: number;
  onPick?: (id: string) => void;
}

/** Like things near each other. There are no axes: only closeness means anything. Hollow dots are made up. */
export function DotMap({ dots, legend = [], height = CHART_HEIGHT.mid, onPick }: Props) {
  // shortcut: the first 300 are drawn; sample them on the server if a map ever gets more.
  const shown = dots.slice(0, MOST);
  const xs = shown.map((dot) => dot.x);
  const ys = shown.map((dot) => dot.y);

  const each = shown.length <= EACH_MAX;

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width) return null;
        const x = linear([Math.min(...xs), Math.max(...xs)], [PAD, width - PAD]);
        const y = linear([Math.min(...ys), Math.max(...ys)], [height - PAD, PAD]);
        const groups = legend.flatMap((item) => {
          const own = shown.filter((dot) => dot.color === item.color);
          const word = Math.min(item.label.length * CHAR.dense + 8, width);
          return own.length ? [{ label: item.label, ...namePlace(own.map((dot) => ({ x: x(dot.x), y: y(dot.y) })), word, width, height) }] : [];
        });
        const nameY = spread(groups.map((group) => group.y), 20, PAD, height - PAD);
        return (
          <div className="relative text-dense" style={{ height }}>
            <div className={cn("absolute inset-0", !each && "draw-x")}>
              {shown.map((dot, index) => (
                <Mark
                  key={dot.id}
                  index={index}
                  count={shown.length}
                  content={{ label: dot.label, rows: [{ value: dot.hollow ? "Made up" : "Real", color: dot.color, isNote: true }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(dot.id))}
                  isInk
                  className={cn("hit-dot absolute -translate-x-1/2 -translate-y-1/2 rounded-full", each && "draw-pop move")}
                  style={{ left: x(dot.x), top: y(dot.y), width: 8, height: 8, ...(dot.hollow ? { border: `1.5px solid ${cssVar(dot.color)}` } : { background: cssVar(dot.color) }), ...(each && drawWave(x(dot.x) / width)) }}
                />
              ))}
            </div>
            {groups.map((group, index) => (
              <span
                key={group.label}
                aria-hidden
                className="halo pointer-events-none absolute w-max -translate-x-1/2 -translate-y-1/2 truncate px-1 font-medium"
                style={{ left: group.x, top: nameY[index], maxWidth: width }}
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

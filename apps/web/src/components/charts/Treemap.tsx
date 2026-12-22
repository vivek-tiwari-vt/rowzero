"use client";

import { CHART_HEIGHT, edgeOf, tintOf, type ChartBase, type TreeGroup } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { boxWords, squarify } from "@/lib/layout/treemap";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** A box is drawn 6 px thick at least, and 2 px from the next. */
const THINNEST = 8;
/** Tints of a group's hue, so ordinary ink stays readable on all of them; the solid edge is what sets a box off. */
const DEPTH = [30, 26, 22, 19, 16];

/** Areas by size, grouped. Legends name the groups; a name is printed only where it fits, the tooltip has everything. */
export function Treemap({ groups, format, height = CHART_HEIGHT.mid, onPick }: ChartBase & { groups: readonly TreeGroup[] }) {
  return (
    <Plot height={height}>
      {(width, tips) => {
        const sized = groups.map((group) => ({ id: group.id, value: group.children.reduce((sum, child) => sum + Math.max(0, child.value), 0), group }));
        const cells = squarify(sized, { x: 0, y: 0, width, height }, THINNEST).flatMap(({ item, ...box }) =>
          squarify(item.group.children, box, THINNEST).map(({ item: child, ...rect }, depth) => ({ group: item.group, child, rect, depth })),
        );
        return (
          <div className="relative text-micro" style={{ height }}>
            {cells.map(({ group, child, rect, depth }, index) => {
              const figure = formatAs(format, child.value);
              const w = rect.width - 2;
              const h = rect.height - 2;
              // The largest box of a group also says whose it is.
              const words = boxWords(w, h, depth === 0 ? group.label : null, child.label, figure);
              return (
                <Mark
                  key={`${group.id} ${child.id}`}
                  index={index}
                  count={cells.length}
                  content={{ label: child.label, rows: [{ label: group.label, value: figure, color: group.color }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(child.id))}
                  className="draw-x move absolute overflow-hidden rounded-sm text-left hover:border hover:border-strong"
                  style={{ left: rect.x, top: rect.y, width: Math.max(1, w), height: Math.max(1, h), background: tintOf(group.color, DEPTH[Math.min(depth, DEPTH.length - 1)]), boxShadow: `inset 0 0 0 2px ${edgeOf(group.color)}` }}
                >
                  {words.title || words.fix ? (
                    <span className="absolute left-2 top-2 flex flex-col whitespace-nowrap text-primary">
                      {words.title ? <span className="font-medium">{group.label}</span> : null}
                      {words.fix ? <span>{child.label}</span> : null}
                      {words.figure ? <span className="font-medium">{figure}</span> : null}
                    </span>
                  ) : null}
                </Mark>
              );
            })}
          </div>
        );
      }}
    </Plot>
  );
}

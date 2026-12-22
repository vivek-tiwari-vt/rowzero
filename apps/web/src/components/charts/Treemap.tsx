"use client";

import type { ChartBase, TreeGroup } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { squarify } from "@/lib/layout/treemap";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const CHAR = 7;
/** Depth of a group's hue, mixed into the panel so ordinary ink stays readable on all of them. The edge, the hue nudged towards the ink, is what stands 3:1 off the card. */
const DEPTH = [48, 38, 30, 22, 16];

/** Areas by size, grouped. Legends name the groups; a name is printed only where it fits, the tooltip has everything. */
export function Treemap({ groups, format, height = 240, onPick }: ChartBase & { groups: readonly TreeGroup[] }) {
  return (
    <Plot height={height}>
      {(width, tips) => {
        const sized = groups.map((group) => ({ id: group.id, value: group.children.reduce((sum, child) => sum + Math.max(0, child.value), 0), group }));
        const cells = squarify(sized, { x: 0, y: 0, width, height }).flatMap(({ item, ...box }) =>
          squarify(item.group.children, box).map(({ item: child, ...rect }, depth) => ({ group: item.group, child, rect, depth })),
        );
        return (
          <div className="relative text-micro" style={{ height }}>
            {cells.map(({ group, child, rect, depth }, index) => {
              const figure = formatAs(format, child.value);
              const w = rect.width - 2;
              const h = rect.height - 2;
              const fits = (text: string) => w >= text.length * CHAR + 8;
              // The largest box of a group also says whose it is, where there is room for all three lines.
              const titled = depth === 0 && h >= 52 && fits(group.label);
              return (
                <Mark
                  key={`${group.id} ${child.id}`}
                  index={index}
                  count={cells.length}
                  content={{ label: child.label, rows: [{ label: group.label, value: figure, color: group.color }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(child.id))}
                  className="draw-x move absolute overflow-hidden rounded-sm text-left hover:border hover:border-strong"
                  style={{ left: rect.x, top: rect.y, width: Math.max(1, w), height: Math.max(1, h), background: `color-mix(in oklab, ${cssVar(group.color)} ${DEPTH[Math.min(depth, DEPTH.length - 1)]}%, var(--bg-panel))`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${cssVar(group.color)} 80%, var(--text-primary))` }}
                >
                  {h >= 20 && fits(child.label) ? (
                    <span className="absolute left-1 top-0.5 flex flex-col whitespace-nowrap text-primary">
                      {titled ? <span className="font-medium">{group.label}</span> : null}
                      {child.label}
                      {h >= 36 && fits(figure) ? <span className="font-medium">{figure}</span> : null}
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

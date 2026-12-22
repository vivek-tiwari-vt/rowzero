"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { FlowEdge, FlowNode, Format } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { flowColumns, flowLayout, through } from "@/lib/layout/flow";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";
import { Tooltip } from "./Tooltip";

const NODE = 12;
const GAP = 16;
/** Between nodes whose figure sits under a name of up to two lines. */
const TALL_GAP = 48;
const CHAR = 7;

interface Props {
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  format?: Format;
  height?: number;
  onPick?: (id: string) => void;
}

/** Ribbons between stages: how much went from where to where. Pointing at a node lights all that passes through it. */
export function Flow({ nodes, edges, format = "count", height = 260, onPick }: Props) {
  const [over, setOver] = useState<string | null>(null);
  const stages = [...new Set(nodes.map((node) => node.stage))].sort((x, y) => x - y);
  // Room per node of the fullest column, so the height never depends on the width.
  const tall = Math.max(height, ...stages.map((stage) => nodes.filter((node) => node.stage === stage).length * 56));
  const named = new Map(nodes.map((node) => [node.id, node]));
  const lastWords = CHAR * Math.max(0, ...nodes.filter((node) => node.stage === stages.at(-1)).map((node) => node.label.length));

  return (
    <Plot height={tall}>
      {(width, tips) => {
        if (!width) return null;
        const { step, room, lastRoom } = flowColumns(width, stages.length, NODE, lastWords);
        const sizes = flowLayout(nodes, edges, tall, 0).nodes;
        const roomOf = (column: number) => (column === stages.length - 1 ? lastRoom : room);
        const stacked = sizes.some(({ node, column, value }) => CHAR * (node.label.length + formatAs(format, value).length) + 8 > roomOf(column));
        const pad = stacked ? 28 : 8;
        const layout = flowLayout(nodes, edges, tall - 2 * pad, stacked ? TALL_GAP : GAP);
        const lit = over === null ? null : through(over, layout.ribbons.map((ribbon) => ribbon.edge));
        const left = (column: number) => column * step;
        const at = new Map(layout.nodes.map((item) => [item.node.id, item]));
        return (
          <div className="relative text-dense" style={{ height: tall }}>
            <svg width={width} height={tall} aria-hidden className="draw-x absolute inset-0">
              {layout.ribbons.map(({ edge, from, to, thick }) => {
                const x1 = left(at.get(edge.source)!.column) + NODE;
                const x2 = left(at.get(edge.target)!.column);
                const mid = (x1 + x2) / 2;
                const key = `${edge.source} to ${edge.target}`;
                const { onPointerMove, onPointerLeave } = tips.bind(key);
                return (
                  <g key={key} transform={`translate(0 ${pad})`}>
                    <path
                      d={`M${x1} ${from}C${mid} ${from} ${mid} ${to} ${x2} ${to}V${to + thick}C${mid} ${to + thick} ${mid} ${from + thick} ${x1} ${from + thick}Z`}
                      fill={cssVar(named.get(edge.source)!.color)}
                      fillOpacity={lit === null ? 0.3 : lit.edges.has(edge) ? 0.55 : 0.1}
                      onPointerMove={onPointerMove}
                      onPointerLeave={onPointerLeave}
                    />
                    {tips.at?.id === key
                      ? createPortal(<Tooltip tip={{ label: `${named.get(edge.source)!.label} to ${named.get(edge.target)!.label}`, rows: [{ value: formatAs(format, edge.value) }], x: tips.at.x, y: tips.at.y }} />, tips.at.plot)
                      : null}
                  </g>
                );
              })}
            </svg>
            {layout.nodes.map(({ node, column, y, height: h, value }, index) => {
              const figure = formatAs(format, value);
              const dim = lit !== null && !lit.nodes.has(node.id);
              // The pointer target holds the bar and its words, so a sliver of a node is still easy to reach.
              const box = Math.max(h, stacked ? 52 : 24);
              const top = pad + y + h / 2 - box / 2;
              return (
                <div key={node.id} onPointerEnter={() => setOver(node.id)} onPointerLeave={() => setOver(null)} onFocus={() => setOver(node.id)} onBlur={() => setOver(null)}>
                  <Mark
                    index={index}
                    count={layout.nodes.length}
                    content={{ label: node.label, rows: [{ value: figure, color: node.color }] }}
                    tips={tips}
                    onPick={onPick && (() => onPick(node.id))}
                    className="absolute rounded-sm text-left"
                    style={{ left: left(column), top, width: NODE, height: box }}
                  >
                    <span className="absolute left-0 rounded-sm" style={{ top: pad + y - top, width: NODE, height: Math.max(2, h), background: cssVar(node.color) }} />
                    {/* Only as wide as the words, so the ribbons beside them can still be pointed at. */}
                    <span className={cn("absolute top-1/2 flex w-max -translate-y-1/2 overflow-hidden", stacked ? "flex-col" : "gap-2 whitespace-nowrap", dim && "opacity-60")} style={{ left: NODE + 4, maxWidth: roomOf(column) }}>
                      <span className={cn("min-w-0 text-secondary", stacked ? "line-clamp-2 break-words" : "truncate")}>{node.label}</span>
                      <span className="shrink-0 font-medium text-primary">{figure}</span>
                    </span>
                  </Mark>
                </div>
              );
            })}
          </div>
        );
      }}
    </Plot>
  );
}

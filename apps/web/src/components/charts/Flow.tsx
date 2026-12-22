"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useSize } from "@/hooks/useSize";
import { CHAR, CHART_HEIGHT, edgeOf, tintOf, type FlowEdge, type FlowNode, type Format } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { flowColumns, flowLayout, through } from "@/lib/layout/flow";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";
import { Tooltip } from "./Tooltip";

const NODE = 12;
/** One line of a name, which stands above its block, or right of it in the last column. */
const LINE = 19;

interface Props {
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  format?: Format;
  height?: number;
  /** The node whose ways stay lit while nothing is pointed at. */
  chosen?: string;
  onPick?: (id: string) => void;
  /** Takes the height its card has left over; `height` is the least. */
  fills?: boolean;
}

/** Ribbons between stages: how much went from where to where. Pointing at a node lights all that passes through it. */
export function Flow({ nodes, edges, format = "count", height = CHART_HEIGHT.high, chosen, onPick, fills }: Props) {
  const space = useSize();
  const [over, setOver] = useState<string | null>(null);
  const stages = [...new Set(nodes.map((node) => node.stage))].sort((x, y) => x - y);
  // Room per node of the fullest column, so the height never depends on the width.
  const least = Math.max(height, ...stages.map((stage) => nodes.filter((node) => node.stage === stage).length * 56));
  const tall = fills ? Math.max(least, space.height) : least;
  const named = new Map(nodes.map((node) => [node.id, node]));

  const plot = (
    <Plot height={tall}>
      {(width, tips) => {
        if (!width) return null;
        const sizes = flowLayout(nodes, edges, tall, 0).nodes;
        const wordsOf = ({ node, value }: (typeof sizes)[number]) => CHAR.dense * (formatAs(format, value).length + 1 + node.label.length) + 4;
        const last = stages.length - 1;
        const { step, room, lastRoom } = flowColumns(width, stages.length, NODE, Math.max(0, ...sizes.filter((item) => item.column === last).map(wordsOf)));
        const roomOf = (column: number) => (column === last ? lastRoom : room + NODE);
        const words = sizes.some((item) => wordsOf(item) > roomOf(item.column)) ? 2 * LINE : LINE;
        const pad = words + 4;
        const layout = flowLayout(nodes, edges, tall - pad - LINE / 2, words + 6);
        const keyOf = (edge: FlowEdge) => `${edge.source} to ${edge.target}`;
        // A ribbon under the pointer is lit by itself; a node under it lights all that passes through.
        const held = tips.at && !tips.at.isLeaving ? layout.ribbons.find((ribbon) => keyOf(ribbon.edge) === tips.at?.id)?.edge : undefined;
        const way = over ?? (held ? null : (chosen ?? null));
        const lit = way !== null ? through(way, layout.ribbons.map((ribbon) => ribbon.edge)) : held ? { nodes: new Set([held.source, held.target]), edges: new Set([held]) } : null;
        const left = (column: number) => column * step;
        const at = new Map(layout.nodes.map((item) => [item.node.id, item]));
        return (
          <div className="relative text-dense" style={{ height: tall }}>
            <svg width={width} height={tall} aria-hidden className="draw-x absolute inset-0">
              {layout.ribbons.map(({ edge, from, to, thick }) => {
                const x1 = left(at.get(edge.source)!.column) + NODE;
                const x2 = left(at.get(edge.target)!.column);
                const mid = (x1 + x2) / 2;
                const key = keyOf(edge);
                const { onPointerMove, onPointerLeave } = tips.bind(key);
                return (
                  <g key={key} transform={`translate(0 ${pad})`} data-color={named.get(edge.source)!.color} opacity={lit === null || lit.edges.has(edge) ? 1 : 0.35}>
                    <path
                      d={`M${x1} ${from}C${mid} ${from} ${mid} ${to} ${x2} ${to}V${to + thick}C${mid} ${to + thick} ${mid} ${from + thick} ${x1} ${from + thick}Z`}
                      fill={cssVar(named.get(edge.source)!.color)}
                      fillOpacity={lit?.edges.has(edge) ? 0.45 : 0.3}
                      onPointerMove={onPointerMove}
                      onPointerLeave={onPointerLeave}
                    />
                    {/* Only the ribbon pointed at has edges: at rest a line would run through the names. Drawn just inside it; a thin one is all edge. */}
                    {over === null && held === edge
                      ? [from + 1, from + thick - 1].map((top, which) => (
                          <path
                            key={which}
                            d={`M${x1} ${top}C${mid} ${top} ${mid} ${top + to - from} ${x2} ${top + to - from}`}
                            fill="none"
                            stroke={edgeOf(named.get(edge.source)!.color)}
                            strokeWidth={Math.min(2, thick)}
                            pointerEvents="none"
                          />
                        ))
                      : null}
                    {tips.at?.id === key
                      ? createPortal(<Tooltip label={`${named.get(edge.source)!.label} to ${named.get(edge.target)!.label}`} rows={[{ value: formatAs(format, edge.value) }]} tips={tips} isLeaving={tips.at.isLeaving} />, tips.at.plot)
                      : null}
                  </g>
                );
              })}
            </svg>
            {layout.nodes.map(({ node, column, y, height: h, value }, index) => {
              const figure = formatAs(format, value);
              const dim = lit !== null && !lit.nodes.has(node.id);
              const isLast = column === last;
              // The pointer target holds the block and its words, so a sliver of a block is still easy to reach.
              const box = isLast ? Math.max(h, words, 24) : Math.max(2, h) + words;
              const top = isLast ? pad + y + h / 2 - box / 2 : pad + y - words;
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
                    <span className="absolute left-0 rounded-sm" style={{ top: pad + y - top, width: NODE, height: Math.max(2, h), background: dim ? tintOf(node.color, 30) : cssVar(node.color) }} />
                    {/* Only as wide as the words, so the ribbons beside them can still be pointed at. */}
                    <span className={cn("halo absolute line-clamp-2 w-max break-words px-0.5 text-secondary", isLast ? "top-1/2 -translate-y-1/2" : "-left-0.5", dim && "text-muted")} style={isLast ? { left: NODE + 2, maxWidth: lastRoom + 4 } : { bottom: Math.max(2, h) + 1, maxWidth: roomOf(column) }}>
                      <span className={cn("font-medium", !dim && "text-primary")}>{figure}</span> {node.label}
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
  if (!fills) return plot;
  return (
    <div ref={space.ref} className="relative flex-1" style={{ minHeight: least }}>
      <div className="absolute inset-0">{plot}</div>
    </div>
  );
}

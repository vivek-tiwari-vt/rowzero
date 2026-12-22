"use client";

import type { GraphEdge, GraphNode } from "@/lib/charts";
import { graphHeight, graphLayout, graphPath, listGroups, ROOMY, TIGHT, wrapNodes } from "@/lib/layout/graph";
import { cn } from "@/lib/cn";
import { GraphBox } from "./GraphBox";
import { Plot } from "./Plot";

interface Props {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  onPick?: (id: string) => void;
  /** The box whose details are shown elsewhere. */
  chosen?: string;
  /** At most this many columns: a longer path goes on below. The narrow list is not changed. */
  wrap?: number;
  /** Lower boxes, closer together: only for steps with no note. */
  isTight?: boolean;
}

/** A line, with small dots travelling along it while it is busy. */
function Wire({ d, busy }: { d: string; busy?: boolean }) {
  return (
    <g fill="none">
      <path d={d} stroke="var(--border-strong)" strokeWidth={2} />
      {busy ? <path d={d} stroke="var(--accent-text)" strokeWidth={4} strokeLinecap="round" className="travel" /> : null}
    </g>
  );
}

/** Steps joined by lines. Where the columns do not fit, a list, with steps of one column boxed together. */
export function FlowGraph({ nodes, edges, onPick, chosen, wrap, isTight }: Props) {
  const placed = wrap ? wrapNodes(nodes, wrap) : nodes;
  const size = isTight ? TIGHT : ROOMY;
  const height = graphHeight(placed, edges, size);

  return (
    <Plot>
      {(width, tips) => {
        if (!width) return <div style={{ height }} />;
        const layout = graphLayout(placed, width, size);
        const box = (node: GraphNode, index: number) => ({ node, index, count: nodes.length, tips, onPick, isChosen: node.id === chosen });
        if (layout) {
          const boxes = new Map(layout.boxes.map((item) => [item.node.id, item]));
          return (
            <div className="relative" style={{ height }}>
              <svg width={width} height={height} aria-hidden className="absolute inset-0 overflow-visible">
                {edges.map((edge) => {
                  const from = boxes.get(edge.source);
                  const to = boxes.get(edge.target);
                  return from && to ? <Wire key={`${edge.source} ${edge.target}`} d={graphPath(from, to, layout.boxes, size)} busy={edge.isBusy} /> : null;
                })}
              </svg>
              {layout.boxes.map(({ node, x, y, width: w }, index) => (
                <GraphBox key={node.id} {...box(node, index)} style={{ position: "absolute", left: x, top: y, width: w, height: size.box }} />
              ))}
            </div>
          );
        }
        const groups = listGroups(nodes, edges);
        const order = groups.flatMap((group) => group.nodes);
        return (
          <ol className="flex flex-col">
            {groups.map((group, at) => (
              <li key={group.nodes[0].id} className="flex flex-col">
                {group.joined ? (
                  <svg width={2} height={16} aria-hidden className="ml-4 overflow-visible">
                    <Wire d="M1 0V16" busy={group.busy} />
                  </svg>
                ) : null}
                <div className={cn("flex flex-col gap-2", group.nodes.length > 1 && "rounded-lg border border-dashed p-2", at > 0 && !group.joined && "mt-4")}>
                  {group.nodes.map((node) => (
                    <GraphBox key={node.id} {...box(node, order.indexOf(node))} style={{ height: size.box }} />
                  ))}
                </div>
              </li>
            ))}
          </ol>
        );
      }}
    </Plot>
  );
}

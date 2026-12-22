import type { FlowEdge, FlowNode } from "../charts.ts";

export interface PlacedNode {
  node: FlowNode;
  column: number;
  y: number;
  height: number;
  value: number;
}

export interface Ribbon {
  edge: FlowEdge;
  /** Top of the ribbon where it leaves and where it arrives, and its thickness. */
  from: number;
  to: number;
  thick: number;
}

const SWEEPS = 4;

/** Only edges between two known nodes that run left to right, with something in them. */
export function usableEdges(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): FlowEdge[] {
  const stage = new Map(nodes.map((node) => [node.id, node.stage]));
  return edges.filter((edge) => edge.value > 0 && stage.has(edge.source) && stage.has(edge.target) && stage.get(edge.source)! < stage.get(edge.target)!);
}

/**
 * Nodes in fixed columns, one pixel scale for all, so what goes in is as tall as what comes out. Each column is
 * ordered by the weighted average place of its neighbours, a few times back and forth, to cross as little as possible.
 */
export function flowLayout(nodes: readonly FlowNode[], edges: readonly FlowEdge[], height: number, gap: number) {
  const kept = usableEdges(nodes, edges);
  const value = new Map(
    nodes.map((node) => {
      const sum = (end: "source" | "target") => kept.reduce((total, edge) => (edge[end] === node.id ? total + edge.value : total), 0);
      return [node.id, Math.max(sum("source"), sum("target"))];
    }),
  );
  const stages = [...new Set(nodes.map((node) => node.stage))].sort((a, b) => a - b);
  const columns = stages.map((stage) => nodes.filter((node) => node.stage === stage));
  const scales = columns.map((column) => {
    const total = column.reduce((sum, node) => sum + value.get(node.id)!, 0);
    return total ? Math.max(0, height - gap * (column.length - 1)) / total : Infinity;
  });
  const scale = Math.min(...scales);
  const px = Number.isFinite(scale) ? scale : 0;

  const centre = new Map<string, number>();
  const place = (column: readonly FlowNode[]) => {
    const used = column.reduce((sum, node) => sum + value.get(node.id)! * px, 0) + gap * (column.length - 1);
    let y = Math.max(0, (height - used) / 2);
    for (const node of column) {
      centre.set(node.id, y + (value.get(node.id)! * px) / 2);
      y += value.get(node.id)! * px + gap;
    }
  };
  columns.forEach(place);
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    const forward = sweep % 2 === 0;
    for (const column of forward ? columns.slice(1) : columns.slice(0, -1).reverse()) {
      const [near, far] = forward ? (["target", "source"] as const) : (["source", "target"] as const);
      const wanted = new Map(
        column.map((node) => {
          const links = kept.filter((edge) => edge[near] === node.id);
          const weight = links.reduce((sum, edge) => sum + edge.value, 0);
          return [node.id, weight ? links.reduce((sum, edge) => sum + centre.get(edge[far])! * edge.value, 0) / weight : centre.get(node.id)!];
        }),
      );
      column.sort((a, b) => wanted.get(a.id)! - wanted.get(b.id)!);
      place(column);
    }
  }

  const placed: PlacedNode[] = columns.flatMap((column, at) =>
    column.map((node) => {
      const tall = value.get(node.id)! * px;
      return { node, column: at, y: centre.get(node.id)! - tall / 2, height: tall, value: value.get(node.id)! };
    }),
  );
  const ribbons: Ribbon[] = kept.map((edge) => ({ edge, from: 0, to: 0, thick: edge.value * px }));
  for (const { node, y } of placed) {
    for (const [end, other, key] of [["source", "target", "from"], ["target", "source", "to"]] as const) {
      let top = y;
      for (const ribbon of ribbons.filter((r) => r.edge[end] === node.id).sort((a, b) => centre.get(a.edge[other])! - centre.get(b.edge[other])!)) {
        ribbon[key] = top;
        top += ribbon.thick;
      }
    }
  }
  return { nodes: placed, ribbons, columns: columns.length };
}

/** Every node and edge that leads to `id` or follows from it. */
export function through(id: string, edges: readonly FlowEdge[]) {
  const nodes = new Set([id]);
  const lit = new Set<FlowEdge>();
  for (const [near, far] of [["source", "target"], ["target", "source"]] as const) {
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const edge of edges) {
        if (edge[near] !== next || lit.has(edge)) continue;
        lit.add(edge);
        nodes.add(edge[far]);
        queue.push(edge[far]);
      }
    }
  }
  return { nodes, edges: lit };
}

/**
 * Where the columns stand: each writes its names to its right, so the last has a margin of its own and no two share a
 * gap. `room` is a middle column's room for words, `lastRoom` the last one's.
 */
export function flowColumns(width: number, columns: number, node: number, lastWords: number) {
  if (columns < 2) return { step: 0, room: Math.max(0, width - node - 8), lastRoom: Math.max(0, width - node - 8) };
  const margin = Math.min(width * 0.24, lastWords + 4);
  const step = (width - node - margin) / (columns - 1);
  return { step, room: Math.max(0, step - node - 8), lastRoom: Math.max(0, margin - 4) };
}

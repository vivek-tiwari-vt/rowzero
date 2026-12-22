import type { GraphEdge, GraphNode } from "../charts.ts";

export const BOX_HEIGHT = 80;
export const BOX_MIN_WIDTH = 120;
const GAP_X = 32;
const GAP_Y = 16;
/** A box's height and the space under it. */
export const ROOMY = { box: BOX_HEIGHT, gap: GAP_Y };
/** For steps that carry no note. */
export const TIGHT = { box: 64, gap: 12 };

export interface Box {
  node: GraphNode;
  x: number;
  y: number;
  width: number;
}

type Place = Pick<GraphNode, "column" | "row">;

/** A long path goes on in the next row: the same columns below, so they line up and the line stays whole. */
export const wrapNodes = (nodes: readonly GraphNode[], per: number): GraphNode[] => nodes.map((node) => ({ ...node, column: node.column % per, row: node.row + Math.floor(node.column / per) }));

/** A line from the end of one row back to the start of a lower one. */
const wraps = (a: Place, b: Place) => b.row > a.row && b.column < a.column;

/** Whether a straight run from one step to the other would pass behind a third. */
function blocked(a: Place, b: Place, nodes: readonly Place[]) {
  const within = (value: number, p: number, q: number) => value >= Math.min(p, q) && value <= Math.max(p, q);
  const between = (value: number, p: number, q: number) => value > Math.min(p, q) && value < Math.max(p, q);
  if (a.column === b.column) return nodes.some((n) => n.column === a.column && between(n.row, a.row, b.row));
  return nodes.some((n) => between(n.column, a.column, b.column) && within(n.row, a.row, b.row));
}

/** The height of the grid, with room under the last row for a line that has to go round there. No width needed. */
export function graphHeight(nodes: readonly GraphNode[], edges: readonly GraphEdge[], size = ROOMY) {
  const rows = Math.max(0, ...nodes.map((node) => node.row + 1));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const under = edges.some((edge) => {
    const [a, b] = [byId.get(edge.source), byId.get(edge.target)];
    return a && b && a.column !== b.column && !wraps(a, b) && Math.max(a.row, b.row) === rows - 1 && blocked(a, b, nodes);
  });
  return Math.max(0, rows * (size.box + size.gap) - (under ? 0 : size.gap));
}

/** Boxes on the grid the nodes ask for, or null when the width cannot hold the columns: then they are listed. */
export function graphLayout(nodes: readonly GraphNode[], width: number, size = ROOMY) {
  const columns = Math.max(0, ...nodes.map((node) => node.column + 1));
  const box = columns ? Math.min(200, (width - GAP_X * (columns - 1)) / columns) : 0;
  if (box < BOX_MIN_WIDTH) return null;
  const step = columns > 1 ? (width - box) / (columns - 1) : 0;
  const boxes: Box[] = nodes.map((node) => ({ node, x: node.column * step, y: node.row * (size.box + size.gap), width: box }));
  return { boxes };
}

/**
 * A smooth line from the right side of one box to the left side of another; top to bottom within a column. A line that
 * would pass behind a box goes round: along the gap under the lower of the two rows, or out to the side in a column.
 */
export function graphPath(a: Box, b: Box, boxes: readonly Box[], size = ROOMY): string {
  if (wraps(a.node, b.node)) {
    // Down into the gap under the row, along it, and down into the box.
    const lane = a.y + size.box + size.gap / 2;
    return `M${a.x + a.width / 2} ${a.y + size.box}L${a.x + a.width / 2} ${lane}L${b.x + b.width / 2} ${lane}L${b.x + b.width / 2} ${b.y}`;
  }
  const around = blocked(a.node, b.node, boxes.map((box) => box.node));
  const [y1, y2] = [a.y + size.box / 2, b.y + size.box / 2];
  if (a.node.column === b.node.column) {
    if (around) {
      const x = a.x + a.width;
      return `M${x} ${y1}C${x + GAP_X / 2} ${y1} ${x + GAP_X / 2} ${y2} ${x} ${y2}`;
    }
    const down = b.y > a.y;
    const x = a.x + a.width / 2;
    return `M${x} ${a.y + (down ? size.box : 0)}L${x} ${b.y + (down ? 0 : size.box)}`;
  }
  const [x1, x2] = [a.x + a.width, b.x];
  if (around) {
    const lane = Math.max(a.y, b.y) + size.box + size.gap / 2;
    const [out, back] = [x1 + GAP_X, x2 - GAP_X];
    return `M${x1} ${y1}C${x1 + GAP_X / 2} ${y1} ${out - GAP_X / 2} ${lane} ${out} ${lane}L${back} ${lane}C${back + GAP_X / 2} ${lane} ${x2 - GAP_X / 2} ${y2} ${x2} ${y2}`;
  }
  const mid = (x1 + x2) / 2;
  return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
}

/**
 * The list of a narrow screen: one group per column, its steps side by side as alternatives. A group is joined to the
 * one above only when a line really runs between them.
 */
export function listGroups(nodes: readonly GraphNode[], edges: readonly GraphEdge[]) {
  const columns = [...new Set(nodes.map((node) => node.column))].sort((a, b) => a - b);
  const groups = columns.map((column) => nodes.filter((node) => node.column === column).sort((a, b) => a.row - b.row));
  return groups.map((group, index) => {
    const above = new Set((groups[index - 1] ?? []).map((node) => node.id));
    const links = edges.filter((edge) => above.has(edge.source) && group.some((node) => node.id === edge.target));
    return { nodes: group, joined: links.length > 0, busy: links.some((edge) => edge.isBusy) };
  });
}

/** The table's columns in order; "stands out" takes what is left. */
export const COLUMNS = [
  { key: "order", label: "Order", width: 184, min: 140 },
  { key: "standout", label: "What stands out", width: 0, min: 200 },
  { key: "looks", label: "Looks like", width: 144, min: 120 },
  { key: "unusual", label: "How unusual", width: 104, min: 96 },
  { key: "fix", label: "Best fix", width: 152, min: 128 },
  { key: "status", label: "Status", width: 120, min: 120 },
] as const;

export type ColumnKey = (typeof COLUMNS)[number]["key"];
export type Widths = Partial<Record<ColumnKey, number>>;

export const MAX_WIDTH = 360;
const GAP = 8;
/** The rows' padding and the scrollbar. */
const SPARE = 28;
/** Which columns give way, in this order, when the frame is tight. */
const GIVE_WAY: readonly ColumnKey[] = ["standout", "unusual", "fix"];

/** The stored widths, without anything that is not a column width within its bounds. */
export function readWidths(stored: string | null): Widths {
  let found: unknown;
  try {
    found = JSON.parse(stored ?? "{}");
  } catch {
    return {};
  }
  if (typeof found !== "object" || found === null) return {};
  const widths: Widths = {};
  for (const column of COLUMNS) {
    const value = (found as Record<string, unknown>)[column.key];
    if (column.width && typeof value === "number" && Number.isFinite(value)) widths[column.key] = Math.min(MAX_WIDTH, Math.max(column.min, value));
  }
  return widths;
}

export interface Column {
  key: ColumnKey;
  label: string;
  min: number;
  /** 0 takes what is left. */
  width: number;
  /** As wide as it can be dragged in this frame. */
  max: number;
  /** The edge that moves when it is resized: the one that faces the column taking what is left. */
  edge: "left" | "right";
}

/**
 * The columns that stand side by side in `frame` px (0 while unmeasured), stored widths shrunk to fit. Null when not even
 * the order, what it looks like and its status fit; the list of lines takes over then.
 */
export function layoutColumns(frame: number, stored: Widths): Column[] | null {
  for (let dropped = 0; dropped <= GIVE_WAY.length; dropped += 1) {
    const shown = COLUMNS.filter((column) => !GIVE_WAY.slice(0, dropped).includes(column.key));
    const rest = shown.findIndex((column) => column.key === (dropped === 0 ? "standout" : "order"));
    const widths = shown.map((column, index) => (index === rest ? column.min : (stored[column.key] ?? column.width)));
    let over = widths.reduce((sum, width) => sum + width, GAP * (shown.length - 1) + SPARE) - (frame || Infinity);
    for (let index = shown.length - 1; index >= 0 && over > 0; index -= 1) {
      const cut = Math.min(over, widths[index]! - shown[index]!.min);
      widths[index]! -= cut;
      over -= cut;
    }
    if (over > 0) continue;
    return shown.map(({ key, label, min }, index) => ({
      key,
      label,
      min,
      width: index === rest ? 0 : widths[index]!,
      max: Math.min(MAX_WIDTH, widths[index]! - over),
      edge: index < rest ? "right" : "left",
    }));
  }
  return null;
}

/** The width after the pointer moved `moved` px to the right from where the drag began at `start`. */
export const draggedWidth = (column: Pick<Column, "min" | "max" | "edge">, start: number, moved: number): number =>
  Math.min(column.max, Math.max(column.min, Math.round(start + (column.edge === "right" ? moved : -moved))));

export const gridTemplate = (columns: readonly Column[]): string =>
  columns.map((column) => (column.width ? `${column.width}px` : `minmax(${column.min}px, 1fr)`)).join(" ");

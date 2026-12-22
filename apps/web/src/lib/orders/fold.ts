/** How many ordinary orders in a row make one line. */
export const FOLD_AT = 3;

export type Line<T> = { kind: "row"; row: T } | { kind: "fold"; id: string; rows: readonly T[]; open: boolean };

/**
 * Three or more ordinary rows in a row become one line; an open fold is followed by its rows. A fold is named by its
 * last row and is open while any of its rows is in `opened`, so it stays open when rows join it at either end.
 */
export function fold<T extends { id: string }>(rows: readonly T[], isOrdinary: (row: T) => boolean, opened: ReadonlySet<string> = new Set()): Line<T>[] {
  const lines: Line<T>[] = [];
  let run: T[] = [];
  const flush = () => {
    if (run.length >= FOLD_AT) {
      const id = run[run.length - 1]!.id;
      const open = run.some((row) => opened.has(row.id));
      lines.push({ kind: "fold", id, rows: run, open });
      if (open) lines.push(...run.map((row) => ({ kind: "row" as const, row })));
    } else lines.push(...run.map((row) => ({ kind: "row" as const, row })));
    run = [];
  };
  for (const row of rows) {
    if (isOrdinary(row)) run.push(row);
    else {
      flush();
      lines.push({ kind: "row", row });
    }
  }
  flush();
  return lines;
}

/** `opened` after a press on a fold: all of its rows go in or come out. */
export function toggleFold(opened: ReadonlySet<string>, line: { rows: readonly { id: string }[]; open: boolean }): ReadonlySet<string> {
  const next = new Set(opened);
  for (const { id } of line.rows) {
    if (line.open) next.delete(id);
    else next.add(id);
  }
  return next;
}

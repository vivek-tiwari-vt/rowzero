/** How many ordinary orders in a row make one line. */
export const FOLD_AT = 3;

export type Line<T> = { kind: "row"; row: T } | { kind: "fold"; id: string; rows: readonly T[]; open: boolean };

/**
 * Three or more ordinary rows in a row become one line; an open fold is followed by its rows. A fold is named by its
 * last row, so it stays the same fold while new rows arrive on top.
 */
export function fold<T extends { id: string }>(rows: readonly T[], isOrdinary: (row: T) => boolean, opened: ReadonlySet<string> = new Set()): Line<T>[] {
  const lines: Line<T>[] = [];
  let run: T[] = [];
  const flush = () => {
    if (run.length >= FOLD_AT) {
      const id = run[run.length - 1]!.id;
      const open = opened.has(id);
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

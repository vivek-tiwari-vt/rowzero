/** RowZero mark: a 3 by 3 grid whose first row is filled in accent-text; the other rows are outlines. */
export function Mark({ onRail = false }: { onRail?: boolean }) {
  const [filled, outline] = onRail ? ["fill-rail-text stroke-rail-text", "fill-none stroke-rail-quiet"] : ["fill-accent-text stroke-accent-text", "fill-none stroke-muted"];
  const cells = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => ({ row, col })));
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0">
      {cells.map(({ row, col }) => (
        <rect
          key={`${row}${col}`}
          x={1 + col * 5}
          y={1 + row * 5}
          width="4"
          height="4"
          rx="1"
          strokeWidth="1"
          className={row === 0 ? filled : outline}
        />
      ))}
    </svg>
  );
}

/** RowZero mark: a 3 by 3 grid whose first row is filled, in the accent colour. */
export function Mark() {
  const cells = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => ({ row, col })));
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-accent">
      {cells.map(({ row, col }) => (
        <rect
          key={`${row}${col}`}
          x={1 + col * 5}
          y={1 + row * 5}
          width="4"
          height="4"
          rx="1"
          fill={row === 0 ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1"
        />
      ))}
    </svg>
  );
}

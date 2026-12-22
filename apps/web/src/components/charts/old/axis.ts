/** Recharts tick props: micro muted figures with tabular digits. */
export const TICK = { fill: "var(--text-muted)", fontSize: 11, style: { fontVariantNumeric: "tabular-nums" } } as const;

/** Width in px for a y axis whose widest tick is the longest of `texts`. */
export const axisWidth = (texts: readonly string[]): number => 12 + 7 * Math.max(1, ...texts.map((text) => text.length));

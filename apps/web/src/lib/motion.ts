/** `--ease-out` of globals.css as the cubic-bezier motion wants. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Sliding indicators and thumbs: 200 ms, the `--dur-base` of globals.css. */
export const SLIDE = { duration: 0.2, ease: EASE_OUT } as const;

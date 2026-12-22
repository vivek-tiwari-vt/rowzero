/** `--ease-out` of globals.css as the cubic-bezier motion wants. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Sliding indicators and thumbs: 200 ms, the `--dur-base` of globals.css. */
export const SLIDE = { duration: 0.2, ease: EASE_OUT } as const;

const seconds = (ms: number) => ({ duration: ms / 1000, ease: EASE_OUT });

/** docs/03 6. `MotionRoot` drops the movement under reduced motion. */
export const PAGE = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: seconds(180) } as const;
export const MENU = { initial: { opacity: 0, x: -8 }, animate: { opacity: 1, x: 0 }, transition: seconds(220) } as const;
export const PANEL = { initial: { opacity: 0, x: 24 }, animate: { opacity: 1, x: 0 }, transition: seconds(220) } as const;
export const LIST_ITEM = { layout: true, initial: { opacity: 0, y: -8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: seconds(220) } as const;
/** Menus: from their button in 160 ms, back in 120. */
export const POP = { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1, transition: seconds(160) }, exit: { opacity: 0, scale: 0.96, transition: seconds(120) } } as const;

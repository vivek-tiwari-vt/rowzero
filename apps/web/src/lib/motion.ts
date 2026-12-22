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

/** The clock of every chart (docs/03 6), in ms. globals.css repeats these; motion.test.ts compares the two. */
export const EASE_DRAW = [0.4, 0, 0.2, 1] as const;
export const DRAW = 500;
export const DRAW_MARK = 300;
export const DRAW_POP = 200;
export const DRAW_END = 100;
export const MOVE = 250;
/** Above this many marks a chart is wiped as a whole and changes at once. */
export const EACH_MAX = 200;
/** Rows of a ranking changing places. */
export const REORDER = { duration: MOVE / 1000, ease: EASE_OUT } as const;
/** What follows the pointer. */
export const FOLLOW = { stiffness: 500, damping: 45 } as const;
/** The front page's order walks its path: this long at a station, and at the end. */
export const HERO_STEP = 1600;
export const HERO_REST = 2500;
/** The order card sliding onto the first station, and what stands out appearing one by one, in seconds. */
export const ARRIVE = { initial: { opacity: 0, x: -48 }, animate: { opacity: 1, x: 0 }, transition: seconds(280) } as const;
export const reveal = (index: number) => ({ delay: 0.6 + index * 0.5 });
/** How long "Watch it work" shows a step before it moves on by itself. */
export const WATCH_STEP = 2600;
/** One order sliding into the live line. */
export const LIVE_SLIDE = 1500;
const BAR_STEP = 40;
const CARD_STEP = 50;
const CARD_STEPS = 4;

/** When the chart at this place in reading order starts, in ms. */
export const cardDelay = (order: number) => Math.min(order, CARD_STEPS) * CARD_STEP;

/** Bars one after the other: the last one ends with the draw. Spread into `style`. */
export const drawAt = (index: number, count: number) => ({ "--at": `${count > 1 ? index * Math.min(BAR_STEP, (DRAW - DRAW_MARK) / (count - 1)) : 0}ms` });

/** Dots, cells and squares as the wave passes; `share` is how far along they are, 0 to 1. Spread into `style`. */
export const drawWave = (share: number) => ({ "--at": `${Math.min(1, Math.max(0, share)) * (DRAW - DRAW_POP)}ms` });

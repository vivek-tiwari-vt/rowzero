/** Where things that happened stand on a trend chart, and which of their names fit. */

/** Something that happened at one time, in the caller's words. */
export interface Moment {
  id: string;
  /** Milliseconds since 1970. */
  at: number;
  /** Two or three words for the chart: "Limit changed". */
  name: string;
  /** The whole sentence, for the tooltip and the table. */
  text: string;
}

/**
 * Where each moment stands on an axis of points, as a point number with a fraction: by its time, between the times of
 * its two neighbours. After the last point it stands on the last. `times` rise; `from` is when the chart's time
 * begins, and what happened before that is left out.
 */
export function placeMoments(moments: readonly Moment[], times: readonly number[], from = times[0]) {
  return moments
    .filter((moment) => times.length > 0 && moment.at >= from)
    .map((moment) => {
      const last = times.findLastIndex((time) => time <= moment.at);
      const isBetween = last >= 0 && last + 1 < times.length;
      return { moment, index: isBetween ? last + (moment.at - times[last]) / (times[last + 1] - times[last]) : Math.max(0, last) };
    })
    .sort((a, b) => a.moment.at - b.moment.at);
}

export type PlacedMoment = ReturnType<typeof placeMoments>[number];

/** Pins at least `gap` apart: those that would overlap share the first one's. */
export function pins(placed: readonly PlacedMoment[], x: (index: number) => number, gap = 24) {
  const out: { x: number; held: PlacedMoment[] }[] = [];
  for (const one of placed) {
    const at = x(one.index);
    const last = out.at(-1);
    if (last && at - last.x < gap) last.held.push(one);
    else out.push({ x: at, held: [one] });
  }
  return out;
}

/** On which side of its pin each name fits without touching a pin or another name; null when on neither. */
export function nameSides(xs: readonly number[], widths: readonly number[], from: number, to: number, clear = 12): ("right" | "left" | null)[] {
  let taken = from;
  return xs.map((x, index) => {
    const next = index + 1 < xs.length ? xs[index + 1] - clear : to;
    const fitsLeft = x - clear - widths[index] >= taken;
    const side = x + clear + widths[index] <= next ? "right" : fitsLeft ? "left" : null;
    taken = x + clear + (side === "right" ? widths[index] : 0) + 4;
    return side;
  });
}

/** The rows of the table that say what happened: when, and the sentence. Empty cells fill the other columns. */
export const momentRows = (placed: readonly PlacedMoment[], columns: number): string[][] =>
  placed.map(({ moment }) => [moment.text, ...Array<string>(Math.max(0, columns - 1)).fill("")]);

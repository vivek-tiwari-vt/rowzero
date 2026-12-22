import { CHAR } from "../charts.ts";
import { fitLabels } from "../scale.ts";

/** The lane, 0 at the bottom, of each position: marks closer than `size` stack upward. */
export function lanes(positions: readonly number[], size: number): number[] {
  const ends: number[] = [];
  const out = positions.map(() => 0);
  for (const index of positions.map((_, i) => i).sort((a, b) => positions[a] - positions[b])) {
    const free = ends.findIndex((end) => positions[index] - end >= size);
    const lane = free >= 0 ? free : ends.length;
    ends[lane] = positions[index];
    out[index] = lane;
  }
  return out;
}

/**
 * Stacked dots in at most `most` lanes. What would reach the top lane or beyond is gathered, `apart` wide, and where
 * there is more than one it becomes a count, so nothing is drawn on top of anything else.
 */
export function stackDots(positions: readonly number[], size: number, most: number, apart: number) {
  const dots: { index: number; lane: number }[] = [];
  const high: number[] = [];
  lanes(positions, size).forEach((lane, index) => (lane < most - 1 ? dots.push({ index, lane }) : high.push(index)));
  high.sort((a, b) => positions[a] - positions[b]);
  const groups: number[][] = [];
  for (const index of high) {
    const open = groups.at(-1);
    if (open && positions[index] - positions[open[0]] < apart) open.push(index);
    else groups.push([index]);
  }
  for (const [index, ...rest] of groups) if (!rest.length) dots.push({ index, lane: most - 1 });
  return { dots, more: groups.filter((group) => group.length > 1) };
}

/** The stretches that show in the window, cut to it. */
export const clipBands = <T extends { from: number; to: number }>(bands: readonly T[], from: number, to: number): T[] =>
  bands.filter((band) => band.to > from && band.from < to).map((band) => ({ ...band, from: Math.max(from, band.from), to: Math.min(to, band.to) }));

const MINUTE = 60_000;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/** Round UTC times between `from` and `to`, at most `most` of them unless the span is many days. */
export function minuteTicks(from: number, to: number, most: number): number[] {
  const minutes = STEPS.find((step) => (to - from) / (step * MINUTE) < Math.max(1, most)) ?? Math.ceil((to - from) / MINUTE / 1440 / Math.max(1, most)) * 1440;
  const step = minutes * MINUTE;
  const out: number[] = [];
  for (let at = Math.ceil(from / step) * step; at <= to; at += step) out.push(at);
  return out;
}

export const utcTime = (at: number) => new Date(at).toISOString().slice(11, 16);

/**
 * The times written under a strip `width` px wide, `x` placing them: at least three where there is room, " UTC" after
 * the last. Where fewer would fit, rounder steps are tried.
 */
export function timeLabels(from: number, to: number, x: (at: number) => number, width: number) {
  let best: { at: number; left: number; text: string }[] = [];
  // Never fewer than eight asked for at first, so a short stretch still gets three labels.
  // On a phone labels may also stand a little closer, once nothing rounder gives three.
  for (const gap of [12, 8, 4]) for (let most = Math.max(8, Math.floor(width / 64)); most >= 3 && best.length < 3; most -= 1) {
    const ticks = minuteTicks(from, to, most);
    // The room for " UTC" goes to the label that turns out to be the last one shown.
    for (let last = ticks.length - 1; last >= 0; last -= 1) {
      // Later ticks are left out: one with no room for the unit cannot stand after the one that has it.
      const some = ticks.slice(0, last + 1);
      const texts = some.map((tick, index) => (index === last ? `${utcTime(tick)} UTC` : utcTime(tick)));
      const kept = fitLabels(some.map(x), texts.map((text) => text.length * CHAR.micro), 0, width, gap);
      if (kept.at(-1)?.index !== last) continue;
      if (kept.length > best.length) best = kept.map(({ index, at }) => ({ at: ticks[index], left: at, text: texts[index] }));
      break;
    }
  }
  return best;
}

/** Whether a band `width` px wide holds its word whole, in 12 px type with 4 px on each side. */
export const fitsBand = (label: string, width: number) => width >= label.length * CHAR.micro + 8;

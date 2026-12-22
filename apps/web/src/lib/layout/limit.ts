import type { LimitDot } from "../charts.ts";

/** A fix costing exactly the limit still starts by itself: the limit reads "up to". */
export const startsAlone = (cost: number, limit: number) => cost <= limit;

export function splitAtLimit(dots: readonly LimitDot[], limit: number) {
  const side = () => ({ count: 0, worth: 0 });
  const out = { alone: side(), asks: side() };
  for (const dot of dots) {
    const to = startsAlone(dot.cost, limit) ? out.alone : out.asks;
    to.count += 1;
    to.worth += dot.worth;
  }
  return out;
}

/** A whole amount from 0 to `max`. */
export const snapLimit = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value) || 0));

/** Arrows move by one, page keys by a tenth, Home and End go to the ends. Null for any other key. */
export function limitForKey(press: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }, limit: number, max: number): number | null {
  // Cmd or Alt with an arrow is the browser's "go back", not ours.
  if (press.metaKey || press.ctrlKey || press.altKey) return null;
  const { key } = press;
  const page = Math.max(1, Math.round(max / 10));
  const step: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: page, PageDown: -page, Home: -max, End: max };
  return key in step ? snapLimit(limit + step[key], max) : null;
}

/** A press becomes a drag only once it has clearly gone sideways, so scrolling past never moves the limit. */
export const isSideways = (dx: number, dy: number) => Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy);

export function limitSaid(alone: { count: number; worth: string }, asks: { count: number; worth: string }) {
  const starts = alone.count === 1 ? "1 fix starts by itself" : `${alone.count} fixes start by themselves`;
  return `${starts}, worth ${alone.worth}. ${asks.count} ${asks.count === 1 ? "asks" : "ask"} you, worth ${asks.worth}.`;
}

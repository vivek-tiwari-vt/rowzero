import type { components } from "../api/schema";

export type Usual = components["schemas"]["UsualValue"];
export type Share = components["schemas"]["ValueShare"];

/** A name is rare when fewer than this share of fine orders have it. */
const RARE = 0.1;
export const MOST_STANDOUTS = 2;

export interface Standout {
  column: string;
  value: string | number;
  usual: Usual;
  /** Ranges of the usual width outside it; for a name, how far below the rare line. */
  distance: number;
}

/** How often a name occurs among fine orders; null when no fine order is counted. */
export function fineShare(shares: readonly Share[], column: string, value: string): number | null {
  let all = 0;
  let same = 0;
  for (const share of shares) {
    if (share.column !== column) continue;
    const fine = Math.max(0, share.orders - Object.values(share.problems).reduce((sum, count) => sum + count, 0));
    all += fine;
    if (share.value === value) same = fine;
  }
  return all > 0 ? same / all : null;
}

export function distanceOf(value: unknown, usual: Usual, shares: readonly Share[]): number {
  const { low, high, commonest } = usual;
  if (low !== null && high !== null && low !== undefined && high !== undefined) {
    if (typeof value !== "number" || !Number.isFinite(value) || (value >= low && value <= high)) return 0;
    const width = high - low || Math.abs(high) || 1;
    return (value > high ? value - high : low - value) / width;
  }
  if (value === null || value === undefined || value === "" || String(value) === commonest) return 0;
  const share = fineShare(shares, usual.column, String(value));
  return share === null || share >= RARE ? 0 : 1 - share / RARE;
}

/** The values outside what is usual, the farthest first. Ties keep the order of `usual`. */
export function standOut(row: Readonly<Record<string, unknown>>, usual: readonly Usual[], shares: readonly Share[], most = MOST_STANDOUTS): Standout[] {
  return usual
    .map((shape) => {
      const raw = row[shape.column];
      const value = typeof raw === "number" ? raw : String(raw);
      return { column: shape.column, value, usual: shape, distance: distanceOf(raw, shape, shares) };
    })
    .filter((found) => found.distance > 0)
    .sort((a, b) => b.distance - a.distance)
    .slice(0, most);
}

/** Where the usual band and the dot stand on a line, as shares of its length. */
export function stripPlaces(value: number, low: number, high: number): { from: number; to: number; at: number } {
  const start = Math.min(0, value, low);
  const end = Math.max(value, high);
  const at = (point: number) => (end > start ? (point - start) / (end - start) : 0);
  return { from: at(low), to: at(high), at: at(value) };
}

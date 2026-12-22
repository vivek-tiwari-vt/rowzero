/** What the stored runs of the comparison show, and nothing they do not. */
import type { ArenaLane, ArenaResult } from "../arena.ts";
import { LANES } from "../arena.ts";
import type { LaneMetrics } from "../api/types.ts";
import type { Format } from "../charts.ts";
import { formatAs } from "../format.ts";

export interface Measure {
  id: string;
  name: string;
  better: "high" | "low";
  format: Format;
  of: (metrics: LaneMetrics) => number | null;
}

const times = (value: number | null, by: number) => (value === null ? null : value * by);

export const MEASURES: readonly Measure[] = [
  { id: "score", name: "Score out of 100", better: "high", format: "score", of: (m) => times(m.macro_f1, 100) },
  { id: "missed", name: "Money at stake it missed", better: "low", format: "usd", of: (m) => m.exposure_missed_usd },
  { id: "alarms", name: "False alarms", better: "low", format: "count", of: (m) => m.false_alarms },
  { id: "time", name: "Time per check, 25 at a time", better: "low", format: "ms", of: (m) => m.p95_latency_ms },
  { id: "worth", name: "Expected value kept", better: "high", format: "usd", of: (m) => m.net_saved_usd },
  { id: "cost", name: "Cost per 10,000 checks", better: "low", format: "usd", of: (m) => m.cost_per_10k_usd },
  { id: "honesty", name: "Honesty gap, in points", better: "low", format: "decimal", of: (m) => times(m.ece, 100) },
];

export const measure = (id: string): Measure => MEASURES.find((one) => one.id === id)!;

/** Each of the three on one measure; null where it did not run or nothing was measured. */
export const valuesOf = (result: ArenaResult | null, { of }: Measure): { lane: (typeof LANES)[number]; value: number | null }[] =>
  LANES.map((lane) => {
    const metrics = result?.lanes.find((entry) => entry.lane === lane.id);
    return { lane, value: metrics?.status === "completed" ? of(metrics) : null };
  });

/** Those with the best printed figure: two that read alike are a tie. */
function leaders(result: ArenaResult, one: Measure): ArenaLane[] {
  const known = valuesOf(result, one).flatMap(({ lane, value }) => (value === null ? [] : [{ id: lane.id, value }]));
  if (known.length < 2) return [];
  const best = (one.better === "high" ? Math.max : Math.min)(...known.map((entry) => entry.value));
  return known.filter((entry) => formatAs(one.format, entry.value) === formatAs(one.format, best)).map((entry) => entry.id);
}

export function measureFinding(result: ArenaResult | null, one: Measure): string {
  if (!result) return one.name;
  const first = leaders(result, one);
  if (!first.length) return `${one.name}: not enough to compare`;
  if (first.length > 1) return `${one.name}: ${first.length === LANES.length ? "all three are" : "two are"} level`;
  const lane = LANES.find((entry) => entry.id === first[0])!;
  const value = valuesOf(result, one).find((entry) => entry.lane.id === lane.id)!.value;
  return `${one.name}: ${lane.name} does best, ${formatAs(one.format, value)}`;
}

/** One sentence per measure on which another does strictly better than RowZero. */
export function losses(result: ArenaResult): string[] {
  return MEASURES.flatMap((one) => {
    const first = leaders(result, one);
    const values = valuesOf(result, one);
    const ours = values.find((entry) => entry.lane.id === "rowzero_gpu")!.value;
    if (ours === null || !first.length || first.includes("rowzero_gpu")) return [];
    const winner = values.find((entry) => entry.lane.id === first[0])!;
    return [`${one.name}: ${winner.lane.name} ${formatAs(one.format, winner.value)}, RowZero ${formatAs(one.format, ours)}.`];
  });
}

/** The measures that could be compared at all, so "not beaten" is never said over nothing. */
export const compared = (result: ArenaResult): number => MEASURES.filter((one) => leaders(result, one).length > 0).length;

/** Rows of a mix-up grid: of the orders that really had a problem, what share was called each. */
export function mixUps(confusion: LaneMetrics["confusion"]) {
  if (!confusion) return null;
  return {
    columns: confusion.labels,
    rows: confusion.counts.flatMap((counts, index) => {
      const total = counts.reduce((sum, value) => sum + value, 0);
      return total ? [{ truth: confusion.labels[index]!, total, cells: counts.map((count) => ({ count, share: count / total })) }] : [];
    }),
  };
}

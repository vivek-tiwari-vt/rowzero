/** Fields the server adds later (docs/09 9): read as optional, and nothing is shown while one is missing. */
import type { LadderRow, Reference } from "../charts.ts";

const field = (from: object | null | undefined, name: string): unknown => (from as Record<string, unknown> | null | undefined)?.[name];

/** The line of what guessing alone would score, drawn only when everything on the chart has the same one. */
export function guessLines(all: readonly (object | null | undefined)[]): Reference[] {
  const found = new Set(all.map((one) => field(one, "guess_score")));
  const [only] = found;
  return found.size === 1 && typeof only === "number" && Number.isFinite(only) ? [{ value: only, label: "guessing" }] : [];
}

/** One attempt's own story, a row for each score that exists: guessing, before training, after it. Only the exam
 * after training has a measured range; guessing is a figure, not a measurement, so it has none to miss. */
export function storyRows(exam: { after: number; low: number; high: number; before: number | null }, model: object, isLive: boolean): LadderRow[] {
  const guess = guessLines([model])[0]?.value;
  const rows: LadderRow[] = [];
  if (guess !== undefined) rows.push({ id: "guessing", label: "Guessing", value: guess, low: guess, high: guess, color: "series-none" });
  if (exam.before !== null) rows.push({ id: "before", label: "Before training", value: exam.before, low: NaN, high: NaN, color: "series-none" });
  rows.push({ id: "after", label: exam.before === null ? "Its score" : "After training", value: exam.after, low: exam.low, high: exam.high, isLive });
  return rows;
}

/** The height of each row that makes them stand as high as `bars` ranked bars of 32 px, within reason. */
export const storyHeight = (rows: number, bars: number): number | undefined => (bars ? Math.min(96, Math.max(40, Math.floor((bars * 32) / rows))) : undefined);

/** Up to three messages to try on an open AI. */
export function samplesOf(card: object | null | undefined): string[] {
  const samples = field(card, "samples");
  return Array.isArray(samples) ? samples.filter((one): one is string => typeof one === "string" && one.trim() !== "").slice(0, 3) : [];
}

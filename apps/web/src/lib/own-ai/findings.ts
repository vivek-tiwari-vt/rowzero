/** The titles of this feature's charts, computed from what is drawn (docs/03 5.1). */
import type { LadderRow, Reference } from "../charts.ts";
import { integer } from "../format.ts";
import { money } from "./cost.ts";

export const count = (n: number, one: string, many = `${one}s`) => `${integer(n)} ${n === 1 ? one : many}`;

export function splitFinding(parts: { learn?: number; tune?: number; exam?: number }): string {
  const exam = parts.exam ?? 0;
  return `It learns from ${count(parts.learn ?? 0, "example")} and is examined on ${count(exam, "other")}`;
}

/** The folded line of "What does it learn from?": the count, and its groups or, when there are several, its sources. */
export function examplesLine(total: number, split: boolean, parts: readonly { label: string; value: number }[]): string {
  if (split) {
    // Examples added since the last training are in no group, so the groups would not add up.
    if (parts.reduce((sum, part) => sum + part.value, 0) !== total) return `${count(total, "example")}.`;
    const [learn, tune, exam] = parts.map((part) => integer(part.value));
    return `${count(total, "example")}: ${learn} to learn from, ${tune} to try out on, and ${exam} for the final exam.`;
  }
  const sources = parts.length > 1 ? ` ${parts.map((part) => `${part.label}: ${integer(part.value)}`).join(", ")}.` : "";
  return `${count(total, "example")}.${sources}`;
}

export function sourceFinding(total: number, sources: number): string {
  return `${count(total, "example")} from ${count(sources, "source")}`;
}

export function problemsFinding(rows: readonly { label: string; value: number }[]): string {
  const top = rows.reduce<{ label: string; value: number } | null>((best, row) => (!best || row.value > best.value ? row : best), null);
  return top ? `The clean-up found “${top.label.toLowerCase()}” most often, ${count(top.value, "time")}` : "The clean-up found nothing wrong";
}

export function costFinding(rows: readonly { label: string; high: number }[]): string {
  const top = rows.reduce<{ label: string; high: number } | null>((best, row) => (!best || row.high > best.high ? row : best), null);
  return top && top.high > 0 ? `${top.label} is the largest part, up to ${money(top.high)}` : "Nothing costs money";
}

/** A writing job's score is itself the comparison with the untrained model, so there is no "before" figure. */
export function examFinding(kind: "sort" | "write", before: number | null, after: number, outcome: "better" | "same" | "worse" | "nothing_live" | "no_exam"): string {
  if (kind === "write") {
    const than = outcome === "better" ? ", better than before training" : outcome === "worse" ? ", worse than before training" : outcome === "same" ? ", too close to tell from before training" : "";
    return `Its answer was preferred in ${Math.round(after)} of 100${than}`;
  }
  const scored = `It scored ${Math.round(after)} out of 100`;
  if (before === null) return scored;
  const [from, to] = [Math.round(before), Math.round(after)];
  if (from === to) return `${scored}, the same as before training`;
  return `${scored}, ${to > from ? "up" : "down"} from ${from} before training${outcome === "same" ? " (too close to tell)" : ""}`;
}

/** What the size of the model to start from does to the price, from the middle of each range. Says nothing about
 * "the largest" or "the smallest" unless every size is known and those two have a price. */
export function sizeCostFinding(rows: readonly { weights: number | null; low: number | null; high: number | null }[]): string {
  const neutral = "What training would cost from each model";
  if (rows.length < 2 || rows.some((row) => row.weights === null)) return neutral;
  const sized = [...rows].sort((a, b) => a.weights! - b.weights!);
  const middle = ({ low, high }: (typeof rows)[number]) => (low === null || high === null ? null : (low + high) / 2);
  const [small, large] = [middle(sized[0]), middle(sized.at(-1)!)];
  if (small === null || large === null) return neutral;
  const more = large - small;
  if (Math.abs(more) < 0.005) return "The largest and the smallest cost about the same to train";
  return `The largest costs about ${money(Math.abs(more))} ${more > 0 ? "more" : "less"} to train than the smallest`;
}

export function lossFinding(loss: readonly (readonly [number, number, number | null])[]): string {
  const from = loss[0][1].toFixed(2);
  const [steps, last] = loss.at(-1)!;
  const to = last.toFixed(2);
  const moved = from === to ? `stayed at ${to}` : `${Number(to) < Number(from) ? "fell" : "rose"} from ${from} to ${to}`;
  return `The error ${moved} over ${integer(steps)} steps`;
}

export function scoresFinding(rows: readonly { label: string; value: number }[]): string {
  const top = rows.reduce<{ label: string; value: number } | null>((best, row) => (!best || row.value > best.value ? row : best), null);
  return top ? `“${top.label}” scored highest, ${Math.round(top.value)} out of 100` : "No AI has sat an exam yet";
}

export function byAnswerFinding(rows: readonly { label: string; value: number }[]): string {
  const low = rows.reduce<{ label: string; value: number } | null>((worst, row) => (!worst || row.value < worst.value ? row : worst), null);
  if (!low) return "No answer has a score of its own";
  const score = Math.round(low.value);
  const tied = rows.filter((row) => Math.round(row.value) === score).length;
  if (tied === rows.length) return `${count(tied, "answer")} scored ${score} out of 100`;
  if (tied > 1) return `${tied} answers share the lowest score, ${score} out of 100`;
  return `It does worst on “${low.label}”, ${score} out of 100`;
}

type Guessed = { guess_score: number | null };

/** How many answers the by-answer chart draws; full size shows the rest. */
export const BARS_SHOWN = 8;

/** The line of what guessing alone would score, drawn only when everything on the chart has the same one. */
export function guessLines(all: readonly Guessed[]): Reference[] {
  const found = new Set(all.map((one) => one.guess_score));
  const [only] = found;
  return found.size === 1 && typeof only === "number" ? [{ value: only, label: "guessing" }] : [];
}

/** One attempt's own story, a row for each score that exists: guessing, before training, after it. Only the exam
 * after training has a measured range; guessing is a figure, not a measurement, so it has none to miss. */
export function storyRows(exam: { after: number; low: number; high: number; before: number | null }, model: Guessed, isLive: boolean): LadderRow[] {
  const guess = guessLines([model])[0]?.value;
  const rows: LadderRow[] = [];
  if (guess !== undefined) rows.push({ id: "guessing", label: "Guessing", value: guess, low: guess, high: guess, color: "series-none" });
  if (exam.before !== null) rows.push({ id: "before", label: "Before training", value: exam.before, low: NaN, high: NaN, color: "series-none" });
  rows.push({ id: "after", label: exam.before === null ? "Its score" : "After training", value: exam.after, low: exam.low, high: exam.high, isLive });
  return rows;
}

/** The height of each row that makes them stand as high as the bars beside them: at most `BARS_SHOWN` of 32 px. */
export const storyHeight = (rows: number, bars: number): number | undefined => (bars ? Math.min(128, Math.max(40, Math.floor((Math.min(bars, BARS_SHOWN) * 32) / rows))) : undefined);

/** The counts are of today's learning part. They are the model's only when it learned from all of it: not when it
 * was shown a few (instructions), nor when the examples were split again since. */
export function learnedBy(learned: Readonly<Record<string, number>> | undefined, model: { learned_from: number }): Readonly<Record<string, number>> {
  // A server from before this field sends none, and must not take the page down.
  const all = learned ?? {};
  return Object.values(all).reduce((sum, n) => sum + n, 0) === model.learned_from ? all : {};
}

/** "It learned each answer from 150 to 210 examples.", or "" where nothing is known. */
export function learnedLine(learned: Readonly<Record<string, number>>): string {
  const all = Object.values(learned);
  if (!all.length) return "";
  const [low, high] = [Math.min(...all), Math.max(...all)];
  return `It learned each answer from ${low === high ? count(low, "example") : `${integer(low)} to ${count(high, "example")}`}.`;
}
